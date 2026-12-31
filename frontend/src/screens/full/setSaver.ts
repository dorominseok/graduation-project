import { isApiError, isUnsure, unreadableAnswer } from '../../api/errors.ts'
import type { CreateSetRequest, UpdateSetRequest, WorkoutSession } from '../../api/types'
import { EditQueue } from './editQueue.ts'
import type { UnsavedRir } from './rir.ts'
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

/** 결과를 보일 화면. 떠난 뒤에도 불린다 */
export interface SetView {
  /** 지금 화면에 있는 그 줄. 없으면 null */
  current: (clientSetId: string) => SetRow | null
  /** 그 줄을 바꾼다. 화면에 없으면 아무 일도 없고, 바꿀 것이 없으면 null을 돌려준다 */
  update: (clientSetId: string, change: (row: SetRow) => Partial<SetRow> | null) => void
  /** 통계에 들어가는 값을 고친 것이 저장됐다 */
  statsChanged: () => void
  /** RIR이 어떻게 됐는지 */
  told: (result: RirResult) => void
  fail: (err: unknown) => void
}

/**
 * RIR을 고친 결과 — 저장됨 · 이전 서버라 저장하지 못함 · 다른 기기에서 바뀐 세트라 적용되지 않음 · 저장하지 못함 · 저장됐는지 모름.
 * RIR을 고치지 않았거나, 뒤에 다시 고쳐서 이 결과가 뜻이 없으면 null
 */
export type RirResult = 'saved' | 'unsupported' | 'replaced' | 'failed' | 'unknown' | null

/**
 * 완료한 세트를 서버에 저장하고 고친다. 같은 세트를 고치는 곳이 여럿이어도 이 하나를 거친다 — 줄({@link EditQueue})이 나뉘면 앞
 * 요청이 뒤 요청을 덮는다. 화면을 떠나도 보낸 것은 이어진다.
 */
export class SetSaver {
  readonly edits = new EditQueue<SetValues>()
  private readonly api: SetApi
  /** 완료 체크를 보냈는데 저장됐는지 모르는 세트에 처음 보낸 값. 다시 체크할 때 그 뒤에 고친 것만 가려낸다 */
  private readonly unsure = new Map<string, SetValues>()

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
      const canBeGone = isUnsure(err) || (isApiError(err) && err.status === 404)
      const left = canBeGone ? await this.read(sessionId, card, row.clientSetId).catch(() => undefined) : undefined
      if (left !== null) throw err
    }
  }

  /**
   * 완료 체크. 저장된 값으로 줄을 바꾸고, 기다리는 사이 고친 것이 있으면 이어서 보낸다. 전에 저장되고 응답만 잃은 세트를 고쳐서 다시
   * 체크해도 그렇다 — 서버는 처음 저장한 값을 그대로 돌려준다({@link afterCreate}). 저장하지 못했으면 던진다.
   *
   * @param bodyWeightKg 그 세트에 저장할 체중
   */
  async complete({ sessionId, card, row, userId }: SetTarget, bodyWeightKg: number | null, view: SetView): Promise<void> {
    const { clientSetId } = row
    const sent = { ...valuesOf(row), targetReps: row.isWarmup ? null : row.targetReps, bodyWeightKg }
    const first = this.unsure.get(clientSetId) ?? sent
    const answer = await this.create(sessionId, card, row, bodyWeightKg).catch((err: unknown) => {
      if (isUnsure(err)) this.unsure.set(clientSetId, first)
      throw err
    })
    this.unsure.delete(clientSetId)
    const current = view.current(clientSetId) ?? row
    const now = {
      ...valuesOf(current),
      targetReps: current.isWarmup ? null : current.targetReps,
      bodyWeightKg: current.bodyWeightKg !== row.bodyWeightKg ? current.bodyWeightKg : bodyWeightKg,
    }
    const { values, change, unsavedRir, notice } = afterCreate(card, { first, sent, now, answer })
    const saved = { savedId: answer.id, recordedAt: answer.recordedAt, wasSaved: false }
    view.update(clientSetId, () => ({ ...values, ...saved, unsavedRir }))
    if (unsavedRir && userId !== null) keepRir(userId, clientSetId, unsavedRir.value)
    view.told(notice ?? (answer.rir === 'known' ? 'saved' : null))
    if (Object.keys(change).length === 0) return
    const confirmed = { ...row, manualRir: null, toFailure: false, ...answer.values, ...saved }
    void this.edit({ sessionId, card, row: confirmed, userId }, change, view)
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
   * 저장된 세트의 값을 서버에 맞춘다. 화면은 이미 바뀌어 있고, 실패하면 서버가 마지막으로 확인해 준 값으로 되돌린다({@link EditQueue}).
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
    await this.edits.push(clientSetId, {
      before: valuesOf(row),
      change,
      save: async () => {
        const answer = readAnswer(await this.api.updateSet(sessionId, savedId, patchBody(change)), card, sessionId, clientSetId, savedId)
        if (Object.keys(change).some((key) => key !== 'manualRir' && key !== 'bodyWeightKg')) view.statsChanged()
        // RIR을 고쳤는데 답의 RIR을 읽을 수 없으면 저장됐는지 모른다. 고치지 않았으면 나머지는 저장된 것이다
        if (hasRir && answer.rir === 'unreadable') throw unreadableAnswer()
        isOldServer = answer.rir === 'absent'
        if (hasRir && !isOldServer) result = 'saved'
        return answer.values
      },
      reload: async () => (await this.read(sessionId, card, clientSetId))?.values ?? null,
      show: (values) => view.update(clientSetId, () => values),
      isUnsure,
      // RIR만 고쳤으면 다시 읽어 본 뒤에 알린다. 저장돼 있으면 알릴 것이 없다
      fail: (err) => {
        failure = err
        if (!isRirOnly) view.fail(err)
        else if (!isApiError(err)) console.error('RIR 저장 실패', err)
      },
      isMissed: (saved) => {
        const isMissed = isRirMissed(change, saved)
        if (isMissed) result = isOldServer ? 'unsupported' : 'replaced'
        return isMissed
      },
      lost: ({ manualRir: value }, isUnknown) => {
        if (value === undefined) return
        if (result === null) result = isUnknown ? 'unknown' : 'failed'
        view.update(clientSetId, () => ({ unsavedRir: { value, isUnknown } }))
      },
      known: ({ manualRir }) => {
        if (manualRir === undefined) return
        if (result === 'unknown') result = manualRir === change.manualRir ? 'saved' : 'failed'
        view.update(clientSetId, ({ unsavedRir }) => (unsavedRir ? confirmed(unsavedRir, manualRir) : null))
        if (userId !== null && keptRirs(userId).get(clientSetId) === manualRir) dropRirs(userId, [clientSetId])
      },
    })
    if (failure === null) {
      view.told(result)
      // 다른 기기에서 종류가 바뀐 세트다. 워밍업이 됐으면 볼륨도 달라진다
      if (result === 'replaced') view.statsChanged()
      return
    }
    // 다른 칸과 함께 고친 것이면 이미 알렸다
    if (!isRirOnly || result === null) return
    // 로그인이 풀렸거나 세트가 없어졌으면 서버가 말한 까닭을 그대로 보인다
    if (isUnsure(failure)) view.told(result)
    else view.fail(failure)
  }
}

/** 서버의 RIR을 알게 됐다. 남겨 둔 값이면 저장된 것이고, 아니면 아직 저장되지 않은 것이다 */
function confirmed(unsavedRir: UnsavedRir, manualRir: number | null): Partial<SetRow> {
  return unsavedRir.value === manualRir ? { manualRir, unsavedRir: undefined } : { unsavedRir: { ...unsavedRir, isUnknown: false } }
}
