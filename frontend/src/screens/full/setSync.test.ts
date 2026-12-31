import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { isApiError, isUnsure } from '../../api/errors.ts'
import { emptyRow } from './sessionPlan.ts'
import type { SetRow } from './sessionPlan.ts'
import { afterCreate, changeFor, createBody, isRirMissed, patchBody, readAnswer, uncheckedRow, valuesOf } from './setSync.ts'
import type { SetCard, SetValues } from './setSync.ts'

const BENCH: SetCard = { exerciseId: 5, round: 1, measureType: 'WEIGHT_REPS' }
const GTG: SetCard = { ...BENCH, round: 0 }
const PLANK: SetCard = { exerciseId: 9, round: 1, measureType: 'TIME' }
const row = (patch: Partial<SetRow> = {}): SetRow => ({ ...emptyRow(), clientSetId: 'a', weightKg: 80, reps: 10, ...patch })

describe('완료 체크의 본문', () => {
  const rirOf = (card: SetCard, patch: Partial<SetRow>) => {
    const { manualRir, toFailure } = createBody(card, row(patch), null)
    return JSON.parse(JSON.stringify({ manualRir, toFailure })) as object
  }

  test('적지 않았으면 보내지 않고, 0은 보낸다', () => {
    assert.deepEqual(rirOf(BENCH, {}), {})
    assert.deepEqual(rirOf(BENCH, { manualRir: 0 }), { manualRir: 0 })
    assert.deepEqual(rirOf(BENCH, { manualRir: 4 }), { manualRir: 4 })
  })

  test('실패 · 워밍업에 담아 둔 값도 보낸다. 다시 체크해도 잃지 않게', () => {
    assert.deepEqual(rirOf(BENCH, { manualRir: 3, targetReps: 12, toFailure: true }), { manualRir: 3, toFailure: true })
    assert.deepEqual(rirOf(BENCH, { manualRir: 3, isWarmup: true }), { manualRir: 3 })
  })

  test('실패 표시는 실패 세트에만 보낸다. 예전 실패 세트에는 새로 만들지 않는다', () => {
    assert.deepEqual(rirOf(BENCH, { targetReps: 12 }), {})
    assert.deepEqual(rirOf(BENCH, { toFailure: true }), {})
    assert.deepEqual(rirOf(BENCH, { targetReps: 12, toFailure: true, isWarmup: true }), {})
  })

  test('GTG와 시간 종목에는 줄에 무엇이 남아 있어도 보내지 않는다', () => {
    for (const card of [GTG, PLANK]) assert.deepEqual(rirOf(card, { manualRir: 2, targetReps: 12, toFailure: true }), {})
  })
})

describe('고치는 요청의 본문', () => {
  test('RIR의 null은 지우는 신호라 보내고, 다른 칸의 null은 전처럼 보내지 않는다. 목표를 지우는 신호는 0이다', () => {
    assert.deepEqual(patchBody({ manualRir: null }), { manualRir: null })
    assert.deepEqual(patchBody({ manualRir: 0 }), { manualRir: 0 })
    assert.deepEqual(patchBody({ weightKg: null, reps: 8, bodyWeightKg: null }), { reps: 8 })
    assert.deepEqual(patchBody({ isWarmup: false, targetReps: null }), { isWarmup: false, targetReps: 0 })
    assert.equal('manualRir' in patchBody({ weightKg: 80 }), false)
  })

  test('실패 표시는 켤 때만 보낸다', () => {
    assert.deepEqual(patchBody({ targetReps: 10, reps: 9, toFailure: true }), { targetReps: 10, reps: 9, toFailure: true })
    assert.deepEqual(patchBody({ targetReps: null, toFailure: false }), { targetReps: 0 })
  })

  test('GTG와 시간 종목은 RIR 칸을 뺀다. 나머지는 그대로다', () => {
    const change = { targetReps: 10, reps: 9, toFailure: true, manualRir: 1 }
    assert.deepEqual(changeFor(GTG, change), { targetReps: 10, reps: 9 })
    assert.deepEqual(changeFor(PLANK, change), { targetReps: 10, reps: 9 })
    assert.deepEqual(changeFor(BENCH, change), change)
  })
})

const RAW = {
  id: 100, sessionId: 1, clientSetId: 'a', exerciseId: 5, exerciseName: '벤치프레스', round: 1, setNo: 1, weightKg: 80, reps: 10, durationSec: null,
  isWarmup: false, targetReps: null, bodyWeightKg: null, manualRir: 2, toFailure: false, effectiveRir: 2, recordedAt: '2026-12-31T19:00:00+09:00',
}
const read = (raw: unknown, savedId?: number) => readAnswer(raw, BENCH, 1, 'a', savedId)
const without = (...keys: string[]) => Object.fromEntries(Object.entries(RAW).filter(([key]) => !keys.includes(key)))

describe('답 읽기', () => {
  test('그 세트의 답이면 값과 RIR을 준다', () => {
    const { values, rir, id, recordedAt } = read(RAW, 100)
    assert.deepEqual([id, recordedAt, rir], [100, RAW.recordedAt, 'known'])
    assert.deepEqual(values, { weightKg: 80, reps: 10, durationSec: null, isWarmup: false, targetReps: null, bodyWeightKg: null, manualRir: 2, toFailure: false })
  })

  test('RIR 세 칸이 모두 없으면 이전 서버다. 모르는 칸을 null로 채우지 않는다', () => {
    const { values, rir } = read(without('manualRir', 'toFailure', 'effectiveRir'))
    assert.equal(rir, 'absent')
    assert.equal('manualRir' in values || 'toFailure' in values, false)
  })

  test('RIR만 이상하면 무게 · 횟수는 살리고 RIR은 모른다고 한다', () => {
    for (const raw of [without('effectiveRir'), { ...RAW, manualRir: '2' }, { ...RAW, effectiveRir: 3 }]) {
      const { values, rir } = read(raw)
      assert.deepEqual([values.weightKg, rir, 'manualRir' in values], [80, 'unreadable', false])
    }
  })

  test('빈 답 · 모양이 틀린 답 · 다른 세트의 답은 저장됐는지 모르는 실패다. 이전 서버로 보지 않는다', () => {
    const bad: [string, unknown][] = [
      ['빈 본문', undefined], ['null', null], ['{}', {}], ['[]', []], ['글자', 'ok'], ['숫자', 1],
      ...['id', 'clientSetId', 'sessionId', 'exerciseId', 'round', 'weightKg', 'reps', 'isWarmup', 'targetReps', 'recordedAt'].map(
        (key): [string, unknown] => [`${key} 없음`, without(key)],
      ),
      ['다른 세트', { ...RAW, clientSetId: 'b' }], ['다른 기록', { ...RAW, sessionId: 2 }], ['다른 종목', { ...RAW, exerciseId: 6 }],
      ['다른 회차', { ...RAW, round: 2 }], ['무게가 글자', { ...RAW, weightKg: '80' }], ['시각이 아님', { ...RAW, recordedAt: '어제' }], ['번호가 0', { ...RAW, id: 0 }],
    ]
    for (const [name, raw] of bad) assert.throws(() => read(raw), (err) => isApiError(err) && isUnsure(err), name)
    assert.throws(() => read(RAW, 101), '고친 세트의 번호가 다르다')
  })
})

describe('고친 RIR이 들어갔는지', () => {
  test('답의 값이 보낸 값과 같을 때만이다. 지우기와 0도', () => {
    assert.equal(isRirMissed({ manualRir: 1 }, { manualRir: 1 }), false)
    assert.equal(isRirMissed({ manualRir: null }, { manualRir: null }), false)
    assert.equal(isRirMissed({ manualRir: null }, { manualRir: 0 }), true)
    assert.equal(isRirMissed({ manualRir: 0 }, { manualRir: null }), true)
    assert.equal(isRirMissed({ manualRir: 1 }, {}), true)
    assert.equal(isRirMissed({ toFailure: true }, { toFailure: false }), true)
    assert.equal(isRirMissed({ toFailure: true }, {}), true)
  })

  test('RIR을 고치지 않았으면 볼 것이 없다. 이전 서버에서 실패를 푸는 것도', () => {
    assert.equal(isRirMissed({ weightKg: 85 }, { manualRir: 3, toFailure: true }), false)
    assert.equal(isRirMissed({ targetReps: null, toFailure: false }, {}), false)
  })
})

describe('완료 체크의 답이 온 뒤', () => {
  const BASE = valuesOf(row())
  type Rir = number | null
  /** 무게는 [처음 보낸, 이번에 보낸, 지금, 서버] */
  const after = (
    first: Partial<SetValues>,
    sent: Partial<SetValues>,
    now: Partial<SetValues>,
    saved: Partial<SetValues> | null,
    rir: 'known' | 'absent' | 'unreadable' = 'known',
    isCleared = false,
  ) => {
    const { manualRir, toFailure, ...base } = { ...BASE, ...saved }
    return afterCreate(BENCH, {
      first: { ...BASE, ...first },
      sent: { ...BASE, ...sent },
      now: { ...BASE, ...now },
      answer: { id: 100, recordedAt: RAW.recordedAt, rir, values: { ...base, ...(rir === 'known' ? { manualRir, toFailure } : {}) } },
      isCleared,
    })
  }
  const rir = (first: Rir, sent: Rir, now: Rir, saved: Rir) => {
    const { change, values, unsavedRir, notice } = after({ manualRir: first }, { manualRir: sent }, { manualRir: now }, { manualRir: saved })
    return [change.manualRir, values.manualRir, unsavedRir?.value, notice]
  }

  test('보낸 대로 저장됐고 그 뒤에 고치지 않았으면 아무것도 더 보내지 않는다', () => {
    for (const value of [null, 0, 2, 4]) assert.deepEqual(rir(value, value, value, value), [undefined, value, undefined, null])
  })

  test('보낸 뒤에 고친 것은 이어서 보낸다 — 지운 것(null)과 0도', () => {
    assert.deepEqual(rir(2, 2, 1, 2), [1, 1, undefined, null])
    assert.deepEqual(rir(2, 2, null, 2), [null, null, undefined, null])
    assert.deepEqual(rir(null, null, 0, null), [0, 0, undefined, null])
    assert.deepEqual(rir(0, 0, null, 0), [null, null, undefined, null])
  })

  test('답을 잃은 뒤 고쳐서 다시 체크했고 서버에 처음 값이 그대로면 이어서 보낸다', () => {
    assert.deepEqual(rir(2, 1, 1, 2), [1, 1, undefined, null])
    assert.deepEqual(rir(2, null, null, 2), [null, null, undefined, null])
    assert.deepEqual(rir(null, 0, 0, null), [0, 0, undefined, null])
  })

  test('고친 적 없이 다르기만 하면 보내지 않고 서버 값으로 맞춘다. 적은 값은 저장하지 못한 것으로 남긴다', () => {
    assert.deepEqual(rir(2, 2, 2, 3), [undefined, 3, 2, 'replaced'])
    assert.deepEqual(rir(0, 0, 0, null), [undefined, null, 0, 'replaced'])
    // 답을 잃은 뒤 고쳤지만 서버 값도 그때 보낸 값이 아니다 — 다른 기기에서 고쳤다
    assert.deepEqual(rir(2, 1, 1, 3), [undefined, 3, 1, 'replaced'])
    assert.deepEqual(rir(2, null, null, 3), [undefined, 3, null, 'replaced'])
    // 적은 적이 없으면 남길 것도 없다
    assert.deepEqual(rir(null, null, null, 3), [undefined, 3, undefined, 'replaced'])
  })

  test('무게 · 횟수도 같은 규칙이다', () => {
    const weight = (first: number, sent: number, now: number, saved: number) => {
      const { change, values } = after({ weightKg: first }, { weightKg: sent }, { weightKg: now }, { weightKg: saved })
      return [change.weightKg, values.weightKg]
    }
    assert.deepEqual(weight(80, 80, 85, 80), [85, 85])
    assert.deepEqual(weight(80, 85, 85, 80), [85, 85])
    assert.deepEqual(weight(80, 80, 80, 90), [undefined, 90])
    assert.deepEqual(weight(80, 85, 85, 90), [undefined, 90])
  })

  test('이전 서버면 RIR을 다시 보내지 않는다. 세트는 저장된 것이고 RIR만 저장하지 못한 것이다', () => {
    const { change, values, unsavedRir, notice } = after({ manualRir: 2 }, { manualRir: 2 }, { manualRir: 1, weightKg: 85 }, {}, 'absent')
    assert.deepEqual([change, values.manualRir, unsavedRir, notice], [{ weightKg: 85 }, null, { value: 1, isUnknown: false }, 'unsupported'])
    // RIR을 쓰지 않는 사용자에게는 아무 말도 하지 않는다
    assert.equal(after({}, {}, {}, {}, 'absent').notice, null)
  })

  test('RIR만 읽을 수 없으면 저장됐는지 모르는 값으로 남긴다', () => {
    const { change, values, unsavedRir, notice } = after({ manualRir: 0 }, { manualRir: 0 }, { manualRir: 0 }, {}, 'unreadable')
    assert.deepEqual([change, values.manualRir, unsavedRir, notice], [{}, null, { value: 0, isUnknown: true }, 'unknown'])
  })

  test('보낸 뒤에 지웠는데 서버의 RIR을 읽을 수 없으면 지우려던 것이 남는다. 지워진 것으로 보지도, 저절로 보내지도 않는다', () => {
    for (const sent of [3, 0]) {
      const { change, unsavedRir, notice } = after({ manualRir: sent }, { manualRir: sent }, { manualRir: null }, {}, 'unreadable')
      assert.deepEqual([change, unsavedRir, notice], [{}, { value: null, isUnknown: true }, 'unknown'])
    }
    // 기다리는 사이 다른 숫자를 적었어도 같다
    const { change, unsavedRir } = after({ manualRir: 3 }, { manualRir: 3 }, { manualRir: 0 }, {}, 'unreadable')
    assert.deepEqual([change, unsavedRir], [{}, { value: 0, isUnknown: true }])
  })

  test('지운 것과 처음부터 적지 않은 것을 가른다', () => {
    const clear = (rir: 'known' | 'absent' | 'unreadable', isCleared: boolean, saved: Rir = null) => {
      const { unsavedRir, notice } = after({}, {}, {}, { manualRir: saved }, rir, isCleared)
      return [unsavedRir?.value, unsavedRir?.isUnknown, notice]
    }
    // 적은 적이 없으면 서버의 RIR을 몰라도 남길 것이 없다
    assert.deepEqual(clear('unreadable', false), [undefined, undefined, null])
    assert.deepEqual(clear('unreadable', true), [null, true, 'unknown'])
    // 서버가 null이라고 하면 지워진 것이고, 이전 서버에는 지울 것이 없다
    assert.deepEqual(clear('known', true), [undefined, undefined, null])
    assert.deepEqual(clear('absent', true), [undefined, undefined, null])
    // 다른 값이 남아 있으면 저장하지 못한 것이다. 내가 보낸 값이 아니라 저절로 지우지 않는다
    assert.deepEqual(clear('known', true, 3), [null, false, 'replaced'])
  })

  test('보낸 뒤에 고쳤어도 서버의 RIR이 내가 보낸 값이 아니면 저절로 덮지 않는다', () => {
    assert.deepEqual(rir(3, 3, null, 1), [undefined, 1, null, 'replaced'])
    assert.deepEqual(rir(3, 3, 2, 0), [undefined, 0, 2, 'replaced'])
  })

  test('서버의 RIR을 몰라도 기다리는 사이 실패로 표시한 것은 목표와 함께 보낸다', () => {
    const mark = { targetReps: 10, reps: 9, toFailure: true }
    const { change, unsavedRir } = after({ manualRir: 2 }, { manualRir: 2 }, { manualRir: 2, ...mark }, {}, 'unreadable')
    assert.deepEqual([change, unsavedRir], [mark, { value: 2, isUnknown: true }])
  })

  test('기다리는 사이 실패로 표시하면 실패 표시까지 보내고, 숨은 RIR은 그대로다', () => {
    const mark = { targetReps: 10, reps: 9, toFailure: true }
    const { change, values } = after({ manualRir: 2 }, { manualRir: 2 }, { manualRir: 2, ...mark }, { manualRir: 2 })
    assert.deepEqual(change, mark)
    assert.deepEqual([values.manualRir, values.toFailure], [2, true])
  })
})

describe('체크를 풀 때', () => {
  test('적어 둔 것은 그대로다 — 0 · 4+ · 적지 않음 · 실패 표시 · 숨은 값', () => {
    for (const patch of [{ manualRir: 0 }, { manualRir: 4 }, {}, { targetReps: 12, toFailure: true, manualRir: 3 }, { targetReps: 12 }, { isWarmup: true, manualRir: 3 }]) {
      const saved = row({ ...patch, savedId: 100, recordedAt: RAW.recordedAt })
      const left = { ...saved, ...uncheckedRow(saved) }
      assert.deepEqual(createBody(BENCH, left, null), createBody(BENCH, saved, null))
      assert.deepEqual([left.savedId, left.recordedAt, left.wasSaved], [null, null, true])
    }
  })

  test('그만둔 뒤 저장된 값을 모르는 것이면 마지막으로 확인한 값이 남는다', () => {
    assert.equal(uncheckedRow(row({ manualRir: 3, unsavedRir: { isUnknown: true } })).manualRir, 3)
  })

  test('저장하지 못한 값이 있으면 마지막으로 적은 그것이 남는다. 지우려던 것도', () => {
    const left = (value: number | null) => uncheckedRow(row({ savedId: 100, manualRir: 2, unsavedRir: { value, isUnknown: false } }))
    assert.deepEqual([left(1).manualRir, left(1).unsavedRir], [1, undefined])
    assert.equal(left(null).manualRir, null)
  })
})
