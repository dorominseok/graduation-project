import { ErrorCodes, isApiError, isUnsure, unreadableAnswer } from '../api/errors.ts'
import type { EditOptions } from '../api/routines.ts'
import type { Routine, RoutineItem, UpdateRoutineItemRequest } from '../api/types'

/**
 * 루틴을 고치는 요청을 루틴마다 한 줄로 세워 보낸다(결정 기록 D-41). 화면을 모른다 — `npm test`가 Node로 바로 읽는다.
 *
 * <p>고친 답은 언제나 루틴 전체다. 겹쳐 보내면 먼저 처리된 요청의 답에는 뒤의 변경이 없고, 닿는 순서가 뒤집히면 옛값이 저장된다. 그래서 앞의
 * 것이 끝나야 다음 것을 보낸다. 세트 수는 저장되기 전에도 화면에 바로 보인다.
 *
 * <p>실패는 "저장되지 않았다"가 아니다 — 저장되고 답만 잃었을 수 있다. 서버의 루틴을 그다음에 알게 될 때(뒤에 보낸 것의 답, 없으면 다시 읽은
 * 것) 저장됐는지 보고 알린다. 실패한 것을 스스로 다시 보내지는 않는다.
 *
 * <p>고칠 때 보던 값을 함께 보내, 그사이 다른 창·기기에서 바꾼 항목이나 늦게 닿은 옛 요청은 서버가 거절한다(D-43).
 */

/** 답을 기다리는 시간. 루틴을 고치는 줄에만 둔다 — 답 하나가 오지 않으면 뒤의 것이 모두 서 있게 된다 */
const LIMIT_MS = 10_000
/** 답을 못 받은 요청이 서버에 늦게 닿았는지 한 번 더 읽어 보는 때. 막혔던 연결이 다시 보내는 간격(길면 십몇 초)을 넘긴다 */
const RECHECK_MS = 20_000
/** 같은 말을 이 안에 또 알리지 않는다. 앞의 알림이 아직 떠 있다 */
const SAME_NOTICE_MS = 4_000
/** 함께 보내는 값의 수. 서버가 받는 한도와 같다 */
const MAX_EXPECTED = 10

const NOT_SAVED = '바꾼 루틴을 저장하지 못했어요'
const NOT_SURE = '바꾼 루틴이 저장됐는지 확인하지 못했어요'
const LANDED_LATE = '늦게 저장된 변경이 있어 루틴을 다시 맞췄어요'
const NOT_THAT_ONE = '그사이 종목이 바뀌어 루틴에서 빼지 않았어요'
const CHANGED = '그사이 루틴이 바뀌어 저장하지 않았어요'
const CHANGED_AND_READ = '그사이 루틴이 바뀌어 최신 내용으로 다시 불러왔어요'

export interface RoutineCalls {
  get(routineId: number, signal: AbortSignal): Promise<Routine>
  updateItem(routineId: number, itemId: number, body: UpdateRoutineItemRequest, options: EditOptions): Promise<Routine>
  removeItem(routineId: number, itemId: number, expectedExerciseId: number, options: EditOptions): Promise<Routine>
}

export interface RoutineView {
  show: (routine: Routine) => void
  /** 화면을 떠난 뒤에도 불린다 */
  tell: (message: string, tone?: 'danger') => void
}

/** 항목이 지금 이럴 수 있다고 아는 값 — 서버가 확인해 준 값과, 저장됐는지 모르는 내 값. 확인해 준 값이 앞이다 */
interface Seen {
  exerciseIds: number[]
  plannedSets: number[]
}

interface Edit {
  itemId: number
  change: { exerciseId: number; plannedSets?: undefined } | { plannedSets: number; exerciseId?: undefined } | 'remove'
  /** 고칠 때 보던 값. 서버의 항목이 이 밖의 값이면 다른 창·기기에서 바꾼 것이라 고치지 않는다 */
  seen: Seen
  /** 이 항목을 나도 뺀다. 뺀 것이 보여도 남이 뺀 것이 아니다 */
  removing: boolean
  /** 보냈으면 그 답과, 함께 보낸 값 */
  answer?: Promise<Routine>
  expected?: Seen
  /** 서버가 거절했다. 늦게 저장될 일이 없다 */
  refused?: boolean
  /** 끝났다. 저장된 것을 확인했으면 true */
  finish: (saved: boolean) => void
}

export class RoutineEdits {
  private readonly api: RoutineCalls
  private readonly routineId: number
  private view: RoutineView | null = null
  private tell: RoutineView['tell'] = () => undefined
  private told = { message: '', at: 0 }

  /** 서버가 마지막으로 확인해 준 루틴 */
  private saved: Routine | undefined
  /** {@code saved}가 서버의 지금인지. 저장됐는지 모르는 것이 있으면 아니다 */
  private sure = false
  /** 교체가 저장됐는지 몰라, 지금 어느 종목인지 모르는 항목 */
  private swapUnsure = new Set<number>()
  /** 차례를 기다리는 것. 맨 앞이 답을 기다리는 중이다 */
  private line: Edit[] = []
  /** 실패했는데 저장됐는지는 아직 모르는 것 */
  private failed: { edit: Edit; err: unknown }[] = []
  /** 저장되지 않은 것으로 보았지만 서버에 늦게 닿을 수 있는 것 */
  private late: Edit[] = []
  private recheckTimer: ReturnType<typeof setTimeout> | undefined
  private rechecking = false
  /** 화면을 닫으며 차례를 기다리지 않고 보냈다. 무엇이 남았는지는 읽어 봐야 안다 */
  private rushed = false

  private running = false
  private wantsRead = false
  private reading: AbortController | null = null
  private dropped = false
  private readers: { resolve: () => void; reject: (err: unknown) => void }[] = []
  private idlers: (() => void)[] = []

  constructor(api: RoutineCalls, routineId: number) {
    this.api = api
    this.routineId = routineId
  }

  /** 화면에 보일 루틴 — 서버가 확인해 준 것에 저장을 기다리는 세트 수를 얹는다. 교체·빼기는 저장된 뒤에 보인다 */
  get now(): Routine | undefined {
    return this.saved && [...this.failed.map(({ edit }) => edit), ...this.line].reduce(withSets, this.saved)
  }

  get idle(): boolean {
    return this.line.length === 0 && this.failed.length === 0
  }

  /** 차례를 기다리느라 아직 보내지 않은 것이 있는지 */
  get hasUnsent(): boolean {
    return this.line.some((edit) => !edit.answer)
  }

  /** 보는 화면도, 저장을 기다리는 것도 없다 */
  get unused(): boolean {
    return this.view === null && this.idle
  }

  /** 화면이 본다. 돌려준 함수를 부르면 그만 본다 — 고친 것은 끝까지 보낸다 */
  watch(view: RoutineView): () => void {
    this.view = view
    this.tell = view.tell
    this.draw()
    return () => {
      if (this.view !== view) return
      this.view = null
      this.late = []
      clearTimeout(this.recheckTimer)
    }
  }

  /** 서버의 루틴을 읽는다. 고치는 중이면 끝난 뒤에 읽고, 그 답으로 이미 알았으면 읽지 않는다 */
  refresh(): Promise<void> {
    const done = new Promise<void>((resolve, reject) => this.readers.push({ resolve, reject }))
    this.wantsRead = true
    void this.run()
    return done
  }

  /** 아직 보내지 않은 같은 종목의 세트 수는 새 값이 대신한다. 교체·빼기의 차례는 그대로다 */
  changeSets(itemId: number, plannedSets: number): Promise<boolean> {
    this.line = this.line.filter((edit) => {
      const replaced = !edit.answer && edit.itemId === itemId && isSets(edit)
      if (replaced) edit.finish(false)
      return !replaced
    })
    return this.push(itemId, { plannedSets }, this.seen(itemId))
  }

  swap(itemId: number, exerciseId: number): Promise<boolean> {
    return this.push(itemId, { exerciseId }, this.seen(itemId))
  }

  /** {@code exerciseId}는 빼겠다고 확인한 종목이다. 차례가 됐을 때 앞의 교체로 다른 종목이 되어 있으면 빼지 않고 알린다 */
  remove(itemId: number, exerciseId: number): Promise<boolean> {
    return this.push(itemId, 'remove', { exerciseIds: [exerciseId], plannedSets: [] })
  }

  /** 항목이 지금 어느 종목일 수 있는지 — 보이는 종목과, 앞서 바꿨는데 저장됐는지 모르는 종목 */
  exercisesOf(itemId: number): number[] {
    return this.seen(itemId).exerciseIds
  }

  /** 고친 것이 모두 끝날 때까지. 읽기만 하는 중이면 기다리지 않는다 */
  settled(): Promise<void> {
    return this.idle ? Promise.resolve() : new Promise((resolve) => this.idlers.push(resolve))
  }

  /**
   * 화면이 닫힌다. 기다리던 것을 지금 보낸다 — 차례를 지키려다 닫히면 아예 사라진다. 앞서 보낸 것보다 먼저 닿으면 앞의 것이 거절된다. 살아서
   * 돌아오면 다시 읽어 맞춘다. 보던 것이 아닌 항목은 보내지 않고, 어느 종목인지 모르는 빼기도 보내지 않는다 — 못 뺀 것은 다시 뺄 수 있지만,
   * 바뀐 종목을 뺀 것은 되돌릴 수 없다.
   *
   * <p>`keepalive`는 이때만 쓴다. 그렇게 보낸 것은 시간이 다 되어 그만둬도 브라우저가 끝까지 보내서, 막혔던 연결이 풀릴 때 뒤에 고친 것을
   * 덮는다(D-41의 실험).
   */
  sendNow(): void {
    this.line.forEach((edit) => {
      if (edit.answer || !this.isAsSeen(edit)) return
      this.rushed = true
      // 답은 차례가 됐을 때 본다
      this.send(edit, true).catch(() => undefined)
    })
  }

  /** 다른 계정이 됐다. 보내지 않은 것은 버리고, 보낸 것의 답도 쓰지 않는다 */
  drop(): void {
    this.dropped = true
    this.view = null
    this.tell = () => undefined
    this.line = []
    this.failed = []
    this.reading?.abort()
    clearTimeout(this.recheckTimer)
    this.wake()
  }

  /** 실패를 알린다. {@code read}가 아니면 서버의 루틴을 못 읽어, 저장됐는지도 모른다 */
  report(err: unknown, read = true): void {
    if (!isApiError(err) && err !== null) console.error('루틴 수정 실패', err)
    // 떠난 화면의 일이면 무엇을 못 했는지 말한다
    const message = isApiError(err) && (this.view || !isUnsure(err)) ? err.message : read ? NOT_SAVED : NOT_SURE
    this.notify(message, 'danger')
  }

  /** 항목이 바뀌어 고치지 않았다고 알린다. 뒤에 같은 항목을 빼는 것이 있으면 그쪽이 말한다 */
  private reportChanged({ itemId, change }: Edit, newer: Edit[], read: boolean): void {
    if (newer.some((later) => later.itemId === itemId && later.change === 'remove')) return
    this.notify(change === 'remove' ? NOT_THAT_ONE : read && this.view ? CHANGED_AND_READ : CHANGED)
  }

  /** 같은 까닭으로 잇달아 실패하면 한 번만 */
  private notify(message: string, tone?: 'danger'): void {
    if (message === this.told.message && Date.now() - this.told.at < SAME_NOTICE_MS) return
    this.told = { message, at: Date.now() }
    this.tell(message, tone)
  }

  private push(itemId: number, change: Edit['change'], seen: Seen): Promise<boolean> {
    const mine = this.mine(itemId)
    mine.forEach((edit) => {
      // 앞의 것이 저장됐는지는 이것까지 저장된 뒤에 볼 수도 있다
      if (change === 'remove') edit.removing = true
      else if (isSets(edit) && change.exerciseId !== undefined) edit.seen.exerciseIds.push(change.exerciseId)
    })
    const removing = change === 'remove' || mine.some((edit) => edit.change === 'remove')
    const done = new Promise<boolean>((finish) => this.line.push({ itemId, change, seen, removing, finish }))
    // 읽던 것은 그만둔다. 이것의 답이 서버의 지금이다. 앞에 선 빼기가 기다리는 것이면 둔다
    if (this.line.length === 1) this.reading?.abort()
    this.draw()
    void this.run()
    return done
  }

  private draw(): void {
    if (this.view && this.now) this.view.show(this.now)
  }

  private async run(): Promise<void> {
    if (this.running) return
    this.running = true
    while (!this.dropped && (this.line.length > 0 || this.wantsRead)) {
      await (this.line.length > 0 ? this.sendFirst() : this.read())
      if (this.dropped) return
      this.draw()
      if (this.idle) this.wake()
    }
    this.running = false
  }

  private wake(): void {
    this.idlers.splice(0).forEach((resolve) => resolve())
  }

  private async sendFirst(): Promise<void> {
    const [edit] = this.line
    if (!edit.answer) {
      if (edit.change === 'remove' && this.swapUnsure.has(edit.itemId)) {
        // 앞의 교체가 저장됐는지부터 본다. 알게 되면 다시 온다
        await this.read(edit)
        return
      }
      // 뺀 종목은 돌아오지 않아, 그것만은 옛 루틴을 보고도 안다
      const known = this.sure || itemIn(this.saved, edit.itemId)?.removed === true
      const done = known && this.saved !== undefined && isIn(this.saved, edit)
      if (done || !this.isAsSeen(edit)) {
        this.line.shift()
        edit.finish(done)
        if (!done) this.reportChanged(edit, this.line, true)
        return
      }
    }
    let routine: Routine
    try {
      routine = this.whole(await (edit.answer ?? this.send(edit)))
    } catch (err) {
      if (this.dropped) return
      this.line.shift()
      this.doubt(edit, err)
      if (isSignedOut(err)) this.signOut(err)
      return
    }
    if (this.dropped) return
    this.line.shift()
    // 고친 것이 답에 없으면 저장됐다고 하지 않는다. 읽어 보고 정한다
    if (this.rushed || !isIn(routine, edit)) this.doubt(edit, null)
    else {
      edit.finish(true)
      this.arrive(routine, edit)
    }
  }

  private send(edit: Edit, keepalive = false): Promise<Routine> {
    const { itemId, change } = edit
    // 고칠 때 보던 값 가운데 아직 가능한 것만 보낸다
    const now = this.seen(itemId, edit)
    const exerciseIds = now.exerciseIds.filter((id) => edit.seen.exerciseIds.includes(id)).slice(0, MAX_EXPECTED)
    const plannedSets = now.plannedSets.filter((sets) => edit.seen.plannedSets.includes(sets)).slice(0, MAX_EXPECTED)
    edit.expected = { exerciseIds, plannedSets }
    edit.answer = limited(new AbortController(), (signal) => {
      const options = { signal, keepalive }
      if (change === 'remove') return this.api.removeItem(this.routineId, itemId, exerciseIds[0], options)
      const body =
        change.plannedSets === undefined
          ? { ...change, expectedExerciseIds: exerciseIds }
          : { ...change, expectedExerciseIds: exerciseIds, expectedPlannedSets: plannedSets }
      return this.api.updateItem(this.routineId, itemId, body, options)
    })
    return edit.answer
  }

  /** 항목이 고칠 때 보던 그대로인지. 빼기는 되돌릴 수 없어, 앞에 섰거나 먼저 나간 교체의 결과를 몰라도 아니다 */
  private isAsSeen(edit: Edit): boolean {
    const { itemId } = edit
    const item = itemIn(this.saved, itemId)
    if (!item || !fits(edit, edit.seen, item)) return false
    if (edit.change !== 'remove') return true
    const at = this.line.indexOf(edit)
    const swapping = this.line.some((it, i) => it.itemId === itemId && isSwap(it) && (i < at || it.answer))
    return !swapping && !this.swapUnsure.has(itemId)
  }

  /** 이 항목을 고친 것 가운데 아직 잊지 않은 것. 뒤가 새것이다 */
  private mine(itemId: number): Edit[] {
    return [...this.late, ...this.failed.map(({ edit }) => edit), ...this.line].filter((edit) => edit.itemId === itemId)
  }

  /** 거절된 것과, 함께 보낸 값이 이제 맞지 않는 것은 저장될 수 없어 뺀다. 그래서 끝난 요청의 값이 쌓이지 않는다 */
  private seen(itemId: number, except?: Edit): Seen {
    const item = itemIn(this.saved, itemId)
    const mine = this.mine(itemId)
      .filter((edit) => edit !== except && !edit.refused)
      .filter((edit) => !item || !edit.expected || fits(edit, edit.expected, item))
      .reverse()
    const changes = mine.flatMap(({ change }) => (change === 'remove' ? [] : [change]))
    return {
      exerciseIds: distinct([item?.exerciseId, ...changes.map(({ exerciseId }) => exerciseId)]),
      plannedSets: distinct([item?.plannedSets, ...changes.map(({ plannedSets }) => plannedSets)]),
    }
  }

  /** 서버는 뺀 종목도 `removed`로 남겨 늘 모든 항목을 준다. 알던 항목이 없는 답은 믿지 않는다 — 그대로 보이면 종목이 사라진다 */
  private whole(routine: Routine): Routine {
    if (this.saved?.items.every(({ id }) => itemIn(routine, id)) ?? true) return routine
    throw unreadableAnswer()
  }

  /** @param waiting 이 답을 보고 정할 빼기 */
  private async read(waiting?: Edit): Promise<void> {
    const stop = new AbortController()
    this.reading = stop
    const ask = (signal: AbortSignal) => this.api.get(this.routineId, signal)
    try {
      // 처음 여는 것은 뒤에 선 것이 없어 다른 화면처럼 끝까지 기다린다
      const routine = await (this.saved ? limited(stop, ask) : ask(stop.signal))
      if (!this.dropped) this.arrive(this.whole(routine))
    } catch (err) {
      // 읽는 사이 새로 고쳤다. 그 답을 본다
      if (this.dropped || (!waiting && this.line.length > 0)) return
      if (isSignedOut(err)) this.signOut(err)
      else {
        this.giveUp(err)
        if (waiting) {
          // 무엇을 빼게 될지 모른다. 보내지 않는다
          this.line.shift()
          waiting.finish(false)
          this.report(err)
        }
      }
    } finally {
      this.reading = null
    }
  }

  private doubt(edit: Edit, err: unknown): void {
    this.failed.push({ edit, err })
    edit.refused = err !== null && !isUnsure(err)
    if (isSwap(edit) && !edit.refused) this.swapUnsure.add(edit.itemId)
    this.sure = false
    this.wantsRead = true
  }

  /** 서버의 루틴을 알았다. 실패했던 것이 저장됐는지도 이것으로 안다 */
  private arrive(routine: Routine, by?: Edit): void {
    const before = this.saved
    this.saved = routine
    this.sure = true
    this.swapUnsure.clear()
    this.wantsRead = false
    // 닫히며 한꺼번에 보낸 것이 남았으면 그 답은 이 루틴보다 옛것일 수 있다
    this.rushed = this.line.some((edit) => edit.answer)

    const landed = this.late.some((edit) => before && hasLanded(edit, before, routine) && !(by && isSame(edit, by)))
    if (this.rechecking) this.late = []
    this.rechecking = false
    const changed = this.failed.some(({ err }) => isChanged(err))
    this.judge(routine, by)
    // 답을 못 받은 것을 다시 고쳤다. 막혔던 둘이 함께 닿으면 옛것이 뒤에 저장될 수 있어 바로 읽어 본다
    if (by && this.late.some((edit) => isSame(edit, by))) this.wantsRead = true
    // 다시 불러왔다고 이미 알렸으면 또 알리지 않는다
    if (landed && !changed) this.tell(LANDED_LATE)
    this.readers.splice(0).forEach(({ resolve }) => resolve())
  }

  /** 읽지도 못했다. 저장됐다고 하지 않고, 마지막으로 확인한 것을 보인다. 더 묻지 않는다 */
  private giveUp(err: unknown): void {
    this.wantsRead = false
    if (this.rechecking) this.late = []
    this.rechecking = false
    this.judge(undefined)
    this.readers.splice(0).forEach(({ reject }) => reject(err))
  }

  /** @param routine 서버의 루틴. 못 읽었으면 없다 */
  private judge(routine: Routine | undefined, by?: Edit): void {
    const judged = this.failed
    this.failed = []
    judged.forEach(({ edit, err }, i) => {
      const saved = routine !== undefined && isIn(routine, edit)
      edit.finish(saved)
      if (saved) return
      if (isApiError(err) && err.status === 0) this.checkLater(edit)
      // 뒤에 다시 고친 것은 뒤의 것으로 말한다
      const newer = [...judged.slice(i + 1).map((later) => later.edit), ...(by ? [by] : []), ...this.line]
      if (newer.some((later) => isSame(later, edit))) return
      if (isChanged(err)) this.reportChanged(edit, newer, routine !== undefined)
      else this.report(err, routine !== undefined)
    })
  }

  /** 답을 못 받은 요청은 서버에 늦게 닿을 수 있다. 화면을 보는 동안 한 번만 더 읽어 본다 */
  private checkLater(edit: Edit): void {
    if (!this.view) return
    this.late.push(edit)
    clearTimeout(this.recheckTimer)
    this.recheckTimer = setTimeout(() => {
      this.rechecking = true
      this.wantsRead = true
      void this.run()
    }, RECHECK_MS)
  }

  /** 로그인이 풀렸다. 곧 로그인 화면으로 가므로 남은 것도 보내지 않고 한 번만 알린다 */
  private signOut(err: unknown): void {
    const edits = [...this.failed.map(({ edit }) => edit), ...this.line]
    this.failed = []
    this.line = []
    edits.forEach((edit) => edit.finish(false))
    this.report(err)
    this.giveUp(err)
  }
}

/** 루틴마다 줄이 따로다. 화면을 떠나도 보내던 것이 이어지게 화면 밖에 둔다 */
export class AllRoutineEdits {
  private readonly api: RoutineCalls
  private readonly routines = new Map<number, RoutineEdits>()

  constructor(api: RoutineCalls) {
    this.api = api
  }

  of(routineId: number): RoutineEdits {
    for (const [id, edits] of this.routines) if (edits.unused) this.routines.delete(id)
    const edits = this.routines.get(routineId) ?? new RoutineEdits(this.api, routineId)
    this.routines.set(routineId, edits)
    return edits
  }

  /** 고친 것이 모두 끝날 때까지. {@code limitMs}를 넘으면 기다리기를 그만두고 false */
  async settled(limitMs?: number): Promise<boolean> {
    const all = Promise.all([...this.routines.values()].map((edits) => edits.settled())).then(() => true)
    if (limitMs === undefined) return all
    let timer: ReturnType<typeof setTimeout> | undefined
    const limit = new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(false), limitMs)))
    return Promise.race([all, limit]).finally(() => clearTimeout(timer))
  }

  sendNow(): void {
    this.routines.forEach((edits) => edits.sendNow())
  }

  get hasUnsent(): boolean {
    return [...this.routines.values()].some((edits) => edits.hasUnsent)
  }

  drop(): void {
    this.routines.forEach((edits) => edits.drop())
    this.routines.clear()
  }
}

function limited<T>(stop: AbortController, ask: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const timer = setTimeout(() => stop.abort(new DOMException('시간 초과', 'TimeoutError')), LIMIT_MS)
  return ask(stop.signal).finally(() => clearTimeout(timer))
}

function isSignedOut(err: unknown): boolean {
  return isApiError(err) && err.status === 401
}

function isChanged(err: unknown): boolean {
  return isApiError(err) && err.code === ErrorCodes.ROUTINE_ITEM_CHANGED
}

function distinct(values: (number | undefined)[]): number[] {
  return [...new Set(values)].filter((value) => value !== undefined)
}

function isSets({ change }: Edit): boolean {
  return change !== 'remove' && change.plannedSets !== undefined
}

function isSwap({ change }: Edit): boolean {
  return change !== 'remove' && change.exerciseId !== undefined
}

function itemIn(routine: Routine | undefined, itemId: number): RoutineItem | undefined {
  return routine?.items.find((item) => item.id === itemId)
}

/** 같은 종목의 같은 것을 고치는가 */
function isSame(a: Edit, b: Edit): boolean {
  return a.itemId === b.itemId && (a.change === 'remove') === (b.change === 'remove') && isSets(a) === isSets(b)
}

/** 서버가 견주는 것과 같다. 세트 수는 그 종목의 세트 수라 종목도 보고, 교체·빼기는 세트 수를 가리지 않는다 */
function fits(edit: Edit, { exerciseIds, plannedSets }: Seen, item: RoutineItem): boolean {
  return !item.removed && exerciseIds.includes(item.exerciseId) && (!isSets(edit) || plannedSets.includes(item.plannedSets))
}

/** 루틴이 고친 대로인가. 나도 뺀 종목이면 더 고칠 것이 없다. 항목이 없는 것은 뺀 것이 아니다 */
function isIn(routine: Routine, { itemId, change, seen, removing }: Edit): boolean {
  const item = itemIn(routine, itemId)
  if (!item) return false
  if (item.removed) return removing
  if (change === 'remove') return false
  // 보던 종목이 아니면 세트 수가 우연히 같은 것이다
  if (change.exerciseId === undefined) return item.plannedSets === change.plannedSets && seen.exerciseIds.includes(item.exerciseId)
  return item.exerciseId === change.exerciseId
}

/** 저장되지 않은 줄 알았던 것이 그사이 저장됐는가. 뺀 종목이면 교체·세트가 저장됐는지는 알 수 없다 */
function hasLanded(edit: Edit, before: Routine, after: Routine): boolean {
  if (edit.change !== 'remove' && itemIn(after, edit.itemId)?.removed) return false
  return !isIn(before, edit) && isIn(after, edit)
}

function withSets(routine: Routine, { itemId, change, seen }: Edit): Routine {
  if (change === 'remove' || change.plannedSets === undefined) return routine
  const { plannedSets } = change
  const isIts = (item: RoutineItem) => item.id === itemId && seen.exerciseIds.includes(item.exerciseId)
  const items = routine.items.map((item) => (isIts(item) ? { ...item, plannedSets, adjusted: true } : item))
  const totalSets = items.reduce((sum, item) => sum + (item.removed ? 0 : item.plannedSets), 0)
  return { ...routine, items, totalSets }
}
