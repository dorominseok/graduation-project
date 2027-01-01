import { isApiError, isUnsure, unreadableAnswer } from '../../api/errors.ts'
import type { CreateSetRequest, UpdateSetRequest, WorkoutSession } from '../../api/types'
import { EditQueue } from './editQueue.ts'
import { leftUnsaved } from './rir.ts'
import type { SetRow } from './sessionPlan.ts'
import { afterCreate, changeFor, createBody, isRirMissed, patchBody, readAnswer, valuesOf } from './setSync.ts'
import type { SetAnswer, SetCard, SetValues } from './setSync.ts'
import { dropRirs, keepRir, keptRirs } from './unsavedRir.ts'

/** 세트를 읽고 쓰는 요청. 답은 모양을 믿지 않고 읽는다({@link readAnswer}) */
interface SetApi {
  getSession: (sessionId: number) => Promise<WorkoutSession>
  addSet: (sessionId: number, body: CreateSetRequest) => Promise<unknown>
  updateSet: (sessionId: number, setId: number, body: UpdateSetRequest) => Promise<unknown>
  deleteSet: (sessionId: number, setId: number) => Promise<void>
}

/** 저장하거나 고칠 세트 */
export interface SetTarget {
  sessionId: number
  card: SetCard
  /** 누를 때의 줄. 고치는 것이면 고치기 전의 줄이다 */
  row: SetRow
  /** 저장하지 못한 RIR을 남길 사용자. 로그인이 풀렸으면 null */
  userId: number | null
}

/** RIR을 적을 세트. 체크하기 전이면 그날 기록이 아직 없을 수 있다 */
type RirTarget = Omit<SetTarget, 'sessionId'> & { sessionId: number | null }

/** 결과를 보일 화면. 떠난 뒤에도 불린다 */
export interface SetView {
  /** 지금 화면에 있는 그 줄. 없으면 null */
  current: (clientSetId: string) => SetRow | null
  /** 그 줄을 바꾼다. 화면에 없으면 아무 일도 없고, 바꿀 것이 없으면 null을 돌려준다 */
  update: (clientSetId: string, change: (row: SetRow) => Partial<SetRow> | null) => void
  /** 통계에 들어가는 값을 고친 것이 저장됐다 */
  statsChanged: () => void
  /** RIR이 어떻게 됐는지. {@code value}는 적으려던 값이고, null이면 지우려던 것이다 */
  told: (result: RirResult, value?: number | null) => void
  fail: (err: unknown) => void
}

/**
 * 저장된 세트가 어떻게 됐는지 — RIR이 저장됨 · 이전 서버라 저장하지 못함 · 다른 기기에서 바뀐 세트라 화면을 맞춤 · 저장하지 못함 ·
 * 저장됐는지 모름 · 그만둔 뒤 저장된 값을 읽지 못함. 알릴 것이 없으면 null이다(RIR을 고치지 않았거나, 뒤에 다시 고쳤다)
 */
export type RirResult = 'saved' | 'unsupported' | 'replaced' | 'failed' | 'unknown' | 'unread' | null

/** 통계에 들어가는 칸인지 */
const isInStats = (field: string) => field !== 'manualRir' && field !== 'bodyWeightKg'

const isGone = (err: unknown) => isApiError(err) && err.status === 404

/**
 * 완료한 세트를 서버에 저장하고 고친다. 같은 세트를 고치는 곳이 여럿이어도 이 하나를 거친다 — 줄({@link EditQueue})이 나뉘면 앞
 * 요청이 뒤 요청을 덮는다. 화면을 떠나도 보낸 것은 이어진다.
 */
export class SetSaver {
  readonly edits = new EditQueue<SetValues>()
  private readonly api: SetApi
  /** 완료 체크를 보냈는데 저장됐는지 모르는 세트에 처음 보낸 값. 다시 체크할 때 그 뒤에 고친 것만 가려낸다 */
  private readonly unsure = new Map<string, SetValues>()
  /** 완료 체크의 답을 기다리는 세트 */
  private readonly creating = new Set<string>()

  constructor(api: SetApi) {
    this.api = api
  }

  /** 서버에 있는 그 세트. 없으면 null */
  async read(sessionId: number, card: SetCard, clientSetId: string): Promise<SetAnswer | null> {
    const record = await this.api.getSession(sessionId)
    if (record?.id !== sessionId || !Array.isArray(record.exercises)) throw unreadableAnswer()
    const sets = record.exercises.flatMap(({ exerciseId, round, sets }) => sets.map((set) => ({ ...set, sessionId, exerciseId, round })))
    const found = sets.find((set) => set.clientSetId === clientSetId)
    return found ? readAnswer(found, card, sessionId, clientSetId) : null
  }

  /** 서버에서 세트를 지운다. 응답을 못 받았으면 다시 읽어 지워졌는지 본다. 남아 있으면 던진다 */
  async remove(sessionId: number, card: SetCard, row: SetRow & { savedId: number }): Promise<void> {
    // 줄 세워 둔 수정이 있으면 먼저 닿게 한 뒤 지운다
    await this.edits.settled(row.clientSetId)
    try {
      await this.edits.track(this.api.deleteSet(sessionId, row.savedId))
    } catch (err) {
      // 앞서 지웠는데 응답만 잃었으면 다시 지울 때 404가 온다
      const canBeGone = isUnsure(err) || isGone(err)
      const left = canBeGone ? await this.read(sessionId, card, row.clientSetId).catch(() => undefined) : undefined
      if (left !== null) throw err
    }
  }

  /**
   * 완료 체크. 저장된 값으로 줄을 바꾸고, 기다리는 사이 고친 것이 있으면 이어서 보낸다. 전에 저장되고 응답만 잃은 세트를 고쳐서 다시
   * 체크해도 그렇다 — 서버는 처음 저장한 값을 그대로 돌려준다({@link afterCreate}). 저장하지 못했으면 던진다.
   *
   * @param bodyWeightKg 그 세트에 저장할 체중
   * @returns 저장된 세트의 서버 번호
   */
  async complete({ sessionId, card, row, userId }: SetTarget, bodyWeightKg: number | null, view: SetView): Promise<number> {
    const { clientSetId } = row
    const sent = { ...valuesOf(row), targetReps: row.isWarmup ? null : row.targetReps, bodyWeightKg }
    const first = this.unsure.get(clientSetId) ?? sent
    const keptRir = () => (userId === null ? undefined : keptRirs(userId).get(clientSetId))
    // 전에 따로 남긴 것이 지금 줄의 값과 다르면 지난 것이다. 이제부터 남아 있는 것은 줄에 마지막으로 적거나 지운 값이다
    const left = keptRir()
    if (userId !== null && left !== undefined && left !== row.manualRir) dropRirs(userId, [clientSetId])
    this.creating.add(clientSetId)
    const answer = await this.create(sessionId, card, row, bodyWeightKg)
      .catch((err: unknown) => {
        if (isUnsure(err)) this.unsure.set(clientSetId, first)
        throw err
      })
      .finally(() => this.creating.delete(clientSetId))
    this.unsure.delete(clientSetId)
    const current = view.current(clientSetId) ?? row
    const kept = keptRir()
    const now = {
      ...valuesOf(current),
      // 기다리는 사이 다른 날로 옮겼으면 줄이 없고, 다녀왔으면 서버에서 새로 읽은 줄이다. 그래도 그 전에 고친 RIR은 남아 있다
      manualRir: kept !== undefined ? kept : current.manualRir,
      targetReps: current.isWarmup ? null : current.targetReps,
      bodyWeightKg: current.bodyWeightKg !== row.bodyWeightKg ? current.bodyWeightKg : bodyWeightKg,
    }
    const { values, change, unsavedRir, notice } = afterCreate(card, { first, sent, now, answer, isCleared: kept === null })
    const saved = { savedId: answer.id, recordedAt: answer.recordedAt, wasSaved: false }
    view.update(clientSetId, () => ({ ...values, ...saved, unsavedRir }))
    if (userId !== null) {
      if (unsavedRir) keepRir(userId, clientSetId, now.manualRir)
      else if (kept !== undefined && answer.rir === 'known') dropRirs(userId, [clientSetId])
    }
    view.told(notice ?? (answer.rir === 'known' ? 'saved' : null), unsavedRir?.value)
    if (Object.keys(change).length > 0) {
      const confirmed = { ...row, manualRir: null, toFailure: false, ...answer.values, ...saved, unsavedRir }
      void this.edit({ sessionId, card, row: confirmed, userId }, change, view)
    }
    return answer.id
  }

  /**
   * 완료 체크를 보낸다. 답을 잃었거나 읽을 수 없으면 다시 보내지 않고 다시 읽어 저장됐는지 본다. 세트는 저장됐는데 함께 보낸 RIR만 읽을
   * 수 없을 때도 한 번 더 읽는다
   */
  private create(sessionId: number, card: SetCard, row: SetRow, bodyWeightKg: number | null): Promise<SetAnswer> {
    const body = createBody(card, row, bodyWeightKg)
    const found = () => this.read(sessionId, card, row.clientSetId).catch(() => null)
    const send = async (): Promise<SetAnswer> => {
      let answer: SetAnswer
      try {
        answer = readAnswer(await this.api.addSet(sessionId, body), card, sessionId, row.clientSetId)
      } catch (err) {
        // 응답만 잃었을 수 있다. 서버에 있으면 저장된 것이다
        const left = isUnsure(err) ? await found() : null
        if (left === null) throw err
        return left
      }
      const hasRir = body.manualRir !== undefined || body.toFailure !== undefined
      return hasRir && answer.rir === 'unreadable' ? ((await found()) ?? answer) : answer
    }
    return this.edits.track(send())
  }

  /**
   * 한 줄의 RIR을 적거나 지운다(null). 화면부터 바꾼다. 이미 그 값이면 보내지 않는다 — 저장하지 못한 값이 있을 때 저장된 값을 고르면
   * 그 값으로 두겠다는 것이다. 저장됐는지 모를 때는 화면의 값이 서버의 값이 아닐 수 있어 고른 대로 보낸다.
   */
  async changeRir({ sessionId, ...target }: RirTarget, value: number | null, view: SetView): Promise<void> {
    const { clientSetId, savedId, manualRir, unsavedRir } = target.row
    if (value === manualRir && !unsavedRir?.isUnknown) {
      if (unsavedRir) this.dropUnsaved(target, view)
      return
    }
    view.update(clientSetId, () => ({ manualRir: value, unsavedRir: undefined, edited: true }))
    if (sessionId !== null && savedId !== null) return this.edit({ sessionId, ...target }, { manualRir: value }, view)
    // 완료 체크를 보냈는데 답을 모른다. 서버에 이미 저장돼 있으면 다시 열 때 줄이 서버의 것으로 바뀌고, 지운 것은 적은 적 없는 것과
    // 같아 보인다(leftRirs). 그래서 줄과 따로 남긴다
    if (target.userId !== null && (this.creating.has(clientSetId) || this.unsure.has(clientSetId))) keepRir(target.userId, clientSetId, value)
  }

  /**
   * 저장하지 못한 RIR을 그만둔다. **서버에는 아무것도 쓰지 않는다** — 화면에 남은 값은 전에 확인한 것이라, 그것으로 되돌려 보내면 실은
   * 저장된 값이나 다른 기기에서 고친 값을 덮는다. 저장됐는지 모르던 것이면 서버의 값을 읽어 보이고, 읽지 못하면 모른다고 둔다.
   *
   * <p>그만둔 것은 바로 지워서 다시 열어도 돌아오지 않는다. 읽는 사이 새로 고친 것은 건드리지 않는다.
   */
  async giveUpRir({ sessionId, card, row, userId }: SetTarget, view: SetView): Promise<void> {
    const { clientSetId } = row
    this.dropUnsaved({ row, userId }, view)
    if (!row.unsavedRir?.isUnknown) return
    view.update(clientSetId, () => ({ unsavedRir: { isUnknown: true, isReading: true } }))
    const isWaiting = () => view.current(clientSetId)?.unsavedRir?.isReading === true
    let isMoved = false
    await this.edits.refresh(clientSetId, {
      before: valuesOf(row),
      unsure: ['manualRir'],
      reload: async () => {
        const answer = await this.read(sessionId, card, clientSetId)
        // 이전 서버의 답에는 RIR이 없다. 저장된 것이 없으니 읽은 것이다
        if (answer === null || answer.rir === 'unreadable') throw unreadableAnswer()
        return answer.values
      },
      show: (values) => sync(view, clientSetId, values),
      moved: (values) => {
        isMoved = true
        if (Object.keys(values).some(isInStats)) view.statsChanged()
      },
      known: () => view.update(clientSetId, ({ unsavedRir }) => (unsavedRir?.isReading ? { unsavedRir: undefined } : null)),
      fail: (err) => {
        if (!isApiError(err)) console.error('RIR 읽기 실패', err)
        if (isWaiting()) view.told('unread')
        view.update(clientSetId, ({ unsavedRir }) => (unsavedRir?.isReading ? { unsavedRir: { isUnknown: true } } : null))
      },
    })
    if (isMoved) view.told('replaced')
  }

  /** 저장하지 못했다는 표시와 남겨 둔 값을 치운다 */
  private dropUnsaved({ row: { clientSetId }, userId }: Pick<SetTarget, 'row' | 'userId'>, view: SetView) {
    view.update(clientSetId, () => ({ unsavedRir: undefined }))
    if (userId !== null) dropRirs(userId, [clientSetId])
  }

  /**
   * 저장된 세트의 값을 서버에 맞춘다. 화면은 이미 바뀌어 있다. 저장되면 답의 값으로 화면을 맞추고 — 고치지 않은 칸도 다른 기기에서
   * 바뀌었을 수 있다 — 실패하면 서버가 마지막으로 확인해 준 값으로 되돌린다. 뒤에 다시 고친 칸은 건드리지 않는다({@link EditQueue}).
   *
   * <p>RIR은 되돌리면서 적으려던 값을 줄에 남긴다({@link SetRow.unsavedRir}, 결정 기록 D-45). 다시 보내는 것은 사용자가 누를 때다 —
   * 그 사이 다른 기기에서 고친 값을 저절로 덮지 않는다.
   */
  async edit({ sessionId, card, row, userId }: SetTarget, wanted: Partial<SetValues>, view: SetView): Promise<void> {
    const { savedId, clientSetId } = row
    if (savedId === null) return
    const change = changeFor(card, wanted)
    const hasRir = change.manualRir !== undefined || change.toFailure !== undefined
    const isRirOnly = Object.keys(change).every((key) => key === 'manualRir')
    // 답이 오기 전에 화면이 닫혀도 적은 값이 남는다. 서버가 확인해 주면 지운다
    if (change.manualRir !== undefined && userId !== null) keepRir(userId, clientSetId, change.manualRir)

    let result: RirResult = null
    let failure: unknown = null
    let isOldServer = false
    let isMoved = false
    let isStatsTold = false
    const tellStats = () => {
      if (!isStatsTold) view.statsChanged()
      isStatsTold = true
    }
    // RIR을 모르는 서버에서, 저장된 적 없는 RIR을 지우는 것은 할 일이 없다
    const isNothing = () => isOldServer && change.manualRir === null && row.manualRir === null
    await this.edits.push(clientSetId, {
      before: valuesOf(row),
      unsure: row.unsavedRir?.isUnknown ? ['manualRir'] : [],
      change,
      save: async () => {
        const answer = readAnswer(await this.api.updateSet(sessionId, savedId, patchBody(change)), card, sessionId, clientSetId, savedId)
        if (Object.keys(change).some(isInStats)) tellStats()
        // RIR을 고쳤는데 답의 RIR을 읽을 수 없으면 저장됐는지 모른다. 고치지 않았으면 나머지는 저장된 것이다
        if (hasRir && answer.rir === 'unreadable') throw unreadableAnswer()
        isOldServer = answer.rir === 'absent'
        if (hasRir && !isOldServer) result = 'saved'
        return answer.values
      },
      reload: async () => {
        const answer = await this.read(sessionId, card, clientSetId)
        isOldServer = answer?.rir === 'absent'
        return answer?.values ?? null
      },
      show: (values) => sync(view, clientSetId, values),
      moved: (values) => {
        isMoved = true
        if (Object.keys(values).some(isInStats)) tellStats()
      },
      // 세트가 없어졌으면 전에 확인한 RIR도 저장된 값이 아니다
      isUnsure: (err) => isUnsure(err) || (change.manualRir !== undefined && isGone(err)),
      // RIR만 고쳤으면 다시 읽어 본 뒤에 알린다. 저장돼 있으면 알릴 것이 없다
      fail: (err) => {
        failure = err
        if (!isRirOnly) view.fail(err)
        else if (!isApiError(err)) console.error('RIR 저장 실패', err)
      },
      isMissed: (saved) => {
        const isMissed = !isNothing() && isRirMissed(change, saved)
        if (isMissed) result = isOldServer ? 'unsupported' : 'replaced'
        return isMissed
      },
      lost: ({ manualRir: value }, isUnknown) => {
        if (value === undefined) return
        if (result === null) result = isUnknown ? 'unknown' : 'failed'
        view.update(clientSetId, () => ({ unsavedRir: { value, isUnknown } }))
      },
      known: ({ manualRir }) => {
        // 이전 서버의 답에는 RIR이 없다. 저장되지 않은 것은 확실하고, 서버의 값은 전에 확인한 그대로다
        if (manualRir === undefined && !isOldServer) return
        if (result === 'unknown') {
          if (isOldServer) result = isNothing() ? null : 'unsupported'
          else result = manualRir === change.manualRir ? 'saved' : 'failed'
        }
        view.update(clientSetId, (now) =>
          now.unsavedRir ? { unsavedRir: leftUnsaved(now.unsavedRir, manualRir === undefined ? now.manualRir : manualRir) } : null,
        )
        if (userId !== null && manualRir !== undefined && keptRirs(userId).get(clientSetId) === manualRir) dropRirs(userId, [clientSetId])
      },
    })
    // 다른 칸과 함께 고친 것이면 이미 알렸다. 로그인이 풀렸거나 세트가 없어졌으면 서버가 말한 까닭을 그대로 보인다
    if (failure === null || (isRirOnly && result !== null && isUnsure(failure))) view.told(result, change.manualRir)
    else if (isRirOnly && result !== null) view.fail(failure)
    // 다른 기기에서 종류가 바뀐 세트다. 워밍업이 됐으면 볼륨도 달라진다
    if (result === 'replaced') tellStats()
    // 고치지 않은 칸이 달라져 있었다. 저장하지 못했다고 알린 것은 덮지 않는다
    else if (isMoved && (result === 'saved' || (result === null && failure === null))) view.told('replaced')
  }
}

/** 서버 값으로 줄을 맞춘다. 이미 같으면 다시 그리지 않는다 */
function sync(view: SetView, clientSetId: string, values: Partial<SetValues>) {
  view.update(clientSetId, (row) => {
    const isDifferent = (Object.keys(values) as (keyof SetValues)[]).some((key) => row[key] !== values[key])
    return isDifferent ? values : null
  })
}
