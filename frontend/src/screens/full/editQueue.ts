/**
 * 저장된 세트의 수정을 세트마다 한 줄로 세워 보낸다(결정 기록 D-33). 화면·API를 모른다 — `npm test`가 Node로 바로 읽는다.
 *
 * <p>화면은 답을 기다리지 않고 먼저 바뀐다. 그래서 화면의 값은 저장된 값이 아닐 수 있다 — 되돌릴 때는 "고치기 전 화면 값"이 아니라
 * 서버가 마지막으로 확인해 준 값으로 돌린다. 70 → 71 → 72를 잇달아 적고 둘 다 실패했는데 71로 돌아가면 저장된 적 없는 값이
 * 저장된 것처럼 보인다.
 *
 * <p>저장한 답에는 고치지 않은 칸도 들어 있다. 그 사이 다른 기기에서 고쳤으면 화면과 다르므로 그것까지 화면에 옮긴다. 뒤에 다시 고친
 * 칸만 그대로 둔다 — 그 답은 아직 오지 않았다.
 */
export interface Refresh<Values extends object> {
  /** 고치기 전 화면 값. 밀린 수정이 없으면 곧 서버 값이다 */
  before: Values
  /** {@code before}에서 서버 값인지 모르는 칸 — 앞서 고친 것이 저장됐는지 끝내 확인하지 못했다 */
  unsure?: (keyof Values)[]
  /** 서버 값을 다시 읽는다. 지워졌으면 null */
  reload: () => Promise<Values | null>
  /** 화면을 이 값으로 바꾼다 */
  show: (values: Partial<Values>) => void
  fail: (err: unknown) => void
  /** 고친 적 없는 칸이 서버에서 달라져 있다. 다른 기기에서 고친 것이고, 화면은 이미 맞췄다 */
  moved?: (values: Partial<Values>) => void
  /** 서버 값을 알게 됐다 — 저장한 답이나 다시 읽은 것. 뒤에 다시 고친 칸은 빠져 있다 */
  known?: (values: Partial<Values>) => void
}

export interface Edit<Values extends object> extends Refresh<Values> {
  change: Partial<Values>
  /** 보내고, 서버에 저장된 값을 돌려받는다. 답에 없는 칸은 모르는 것이라 {@code undefined}로도 넣지 않는다 */
  save: () => Promise<Values>
  /** 서버가 받았는지 알 수 없는 실패인지(응답을 못 받았거나 서버 오류) */
  isUnsure: (err: unknown) => boolean
  /** 답은 왔지만 고치려던 대로 저장되지 않았는지 */
  isMissed?: (saved: Values) => boolean
  /** 고친 것이 저장되지 않았거나, 저장됐는지 모른다({@code isUnknown}). 뒤에 다시 고친 칸은 빠져 있다 */
  lost?: (change: Partial<Values>, isUnknown: boolean) => void
}

interface Line<Values extends object> {
  /** 서버가 마지막으로 확인해 준 값 */
  saved: Values
  /** 칸마다 마지막으로 고친 수정의 번호. 앞 수정이 실패해도 뒤에 다시 고친 칸은 건드리지 않는다 */
  last: Map<keyof Values, number>
  newest: number
  /** 저장됐는지 모르는 수정이 있었던 칸. 그 칸의 {@code saved}는 믿을 수 없다 */
  unsure: Set<keyof Values>
  tail: Promise<void>
}

export class EditQueue<Values extends object> {
  private readonly lines = new Map<string, Line<Values>>()
  private readonly others = new Set<Promise<unknown>>()
  private count = 0

  push(key: string, edit: Edit<Values>): Promise<void> {
    return this.enqueue(key, edit, fieldsIn(edit.change), (line, id) => this.send(line, id, edit))
  }

  /**
   * 고치지 않고 서버 값만 읽어 화면을 맞춘다. 앞 수정이 끝난 뒤에 읽고, 부른 뒤에 고친 칸은 건드리지 않는다. 읽지 못했으면
   * {@code fail}로 알린다.
   */
  refresh(key: string, edit: Refresh<Values>): Promise<void> {
    return this.enqueue(key, edit, [], async (line, id) => {
      try {
        await reread(line, id, edit, {})
      } catch (err) {
        edit.fail(err)
      }
    })
  }

  private enqueue(
    key: string,
    { before, unsure }: Refresh<Values>,
    fields: (keyof Values)[],
    work: (line: Line<Values>, id: number) => Promise<void>,
  ): Promise<void> {
    const line: Line<Values> = this.lines.get(key) ?? {
      saved: before,
      last: new Map(),
      newest: 0,
      unsure: new Set(unsure),
      tail: Promise.resolve(),
    }
    this.lines.set(key, line)
    const id = ++this.count
    line.newest = id
    for (const field of fields) line.last.set(field, id)
    // 줄이 끊기지 않게 뜻밖의 오류도 여기서 받는다
    const tail = line.tail
      .then(() => work(line, id))
      .catch((err: unknown) => console.error('세트 수정 실패', err))
      .then(() => {
        if (line.tail === tail) this.lines.delete(key)
      })
    line.tail = tail
    return tail
  }

  /** 그 세트의 밀린 수정이 끝날 때까지 */
  settled(key: string): Promise<void> {
    return this.lines.get(key)?.tail ?? Promise.resolve()
  }

  /** 줄 세우지 않는 요청(세트 저장·삭제)도 {@link idle}이 기다리게 한다 */
  track<T>(request: Promise<T>): Promise<T> {
    this.others.add(request)
    const done = () => this.others.delete(request)
    request.then(done, done)
    return request
  }

  /** 보낸 것이 모두 끝날 때까지. 신호가 나빠도 화면이 멈추지 않게 {@code limitMs}까지만 기다린다. 없으면 끝까지 */
  async idle(limitMs?: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined
    let over = false
    const limit = new Promise<void>((resolve) => {
      if (limitMs === undefined) return
      timer = setTimeout(() => {
        over = true
        resolve()
      }, limitMs)
    })
    while (!over && this.lines.size + this.others.size > 0) {
      await Promise.race([Promise.allSettled([...[...this.lines.values()].map((line) => line.tail), ...this.others]), limit])
      // 세트를 저장하는 사이 고친 값은 저장이 끝난 바로 뒤에 이어서 나간다. 그것까지 보고 끝낸다
      await new Promise((resolve) => setTimeout(resolve))
    }
    clearTimeout(timer)
  }

  private async send(line: Line<Values>, id: number, edit: Edit<Values>): Promise<void> {
    try {
      const answer = await edit.save()
      const isMissed = edit.isMissed?.(answer) ?? false
      const moved = learn(line, answer, edit.change)
      // 답에 없는 칸은 마지막으로 확인한 값이다. 고친 대로 저장되지 않은 칸도 그리로 돌아간다
      edit.show(untouched(line, id, line.saved))
      if (isMissed) edit.lost?.(untouched(line, id, edit.change), false)
      tell(line, id, edit, answer, moved)
      return
    } catch (err) {
      const back = fieldsIn(edit.change).map((field) => [field, line.saved[field]])
      edit.show(untouched(line, id, Object.fromEntries(back) as Partial<Values>))
      if (edit.isUnsure(err)) for (const field of fieldsIn(edit.change)) line.unsure.add(field)
      // 이 요청은 거절당했어도, 앞에 저장됐는지 모르던 수정이 있었으면 서버 값은 아직 모른다
      const lost = untouched(line, id, edit.change)
      edit.lost?.(lost, fieldsIn(lost).some((field) => line.unsure.has(field)))
      edit.fail(err)
    }
    // 뒤에 수정이 더 있으면 그 답이 서버 값을 알려 준다. 마지막이면 직접 읽어 맞춘다
    if (line.unsure.size === 0 || line.newest !== id) return
    // 다시 읽지도 못하면 마지막으로 확인한 값을 보이고, 다음에 열 때 서버 값을 읽는다
    await reread(line, id, edit, edit.change).catch(() => undefined)
  }
}

/** 서버 값을 다시 읽어 화면을 맞춘다. 세트가 지워졌으면 그대로 둔다 */
async function reread<Values extends object>(line: Line<Values>, id: number, edit: Refresh<Values>, sent: Partial<Values>) {
  const server = await edit.reload()
  if (server === null) return
  const moved = learn(line, server, sent)
  edit.show(untouched(line, id, server))
  tell(line, id, edit, server, moved)
}

/** 서버 값을 새로 알았다. 보낸 적 없는데({@code sent}에 없는데) 달라져 있는 칸을 돌려준다. 저장됐는지 모르던 칸은 내가 고친 것일 수 있어 뺀다 */
function learn<Values extends object>(line: Line<Values>, server: Values, sent: Partial<Values>): (keyof Values)[] {
  const moved = fieldsIn<Values>(server).filter(
    (field) => !(field in sent) && !line.unsure.has(field) && server[field] !== line.saved[field],
  )
  line.saved = { ...line.saved, ...server }
  for (const field of fieldsIn<Values>(server)) line.unsure.delete(field)
  return moved
}

function tell<Values extends object>(line: Line<Values>, id: number, edit: Refresh<Values>, server: Values, moved: (keyof Values)[]) {
  const seen = untouched(line, id, Object.fromEntries(moved.map((field) => [field, server[field]])) as Partial<Values>)
  if (fieldsIn(seen).length > 0) edit.moved?.(seen)
  edit.known?.(untouched(line, id, server))
}

/** 이 수정 뒤로 다시 고치지 않은 칸만 */
function untouched<Values extends object>(line: Line<Values>, id: number, values: Partial<Values>): Partial<Values> {
  return Object.fromEntries(
    fieldsIn(values)
      .filter((field) => (line.last.get(field) ?? 0) <= id)
      .map((field) => [field, values[field]]),
  ) as Partial<Values>
}

function fieldsIn<Values extends object>(values: Partial<Values>): (keyof Values)[] {
  return Object.keys(values) as (keyof Values)[]
}
