import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { MeasureType } from '../../api/types.ts'
import { acceptsRir, canWriteRir, isAutoZero, isRir, readRir, RIR_CHOICES, rirLabel, rirOf, unsavedLabel, unsavedMessage } from './rir.ts'
import type { RirRow } from './rir.ts'
import { emptyRow } from './sessionPlan.ts'
import type { SetRow } from './sessionPlan.ts'
import { kindChange, kindOf } from './setKind.ts'
import type { SetKind } from './setKind.ts'

const BENCH = { measureType: 'WEIGHT_REPS', round: 1 } as const
const PLANK = { measureType: 'TIME', round: 1 } as const
const GTG = { measureType: 'WEIGHT_REPS', round: 0 } as const
const row = (patch: Partial<RirRow> = {}): RirRow => ({ isWarmup: false, targetReps: null, manualRir: null, toFailure: false, ...patch })

describe('RIR을 두는 세트', () => {
  test('횟수로 재는 종목은 모두 둔다. 시간 종목과 GTG에는 두지 않는다', () => {
    const types: MeasureType[] = ['WEIGHT_REPS', 'BODYWEIGHT_REPS', 'WEIGHTED_BODYWEIGHT', 'ASSISTED_BODYWEIGHT', 'TIME']
    assert.deepEqual(types.map((measureType) => acceptsRir({ measureType, round: 1 })), [true, true, true, true, false])
    assert.deepEqual([0, 1, 2, 20].map((round) => acceptsRir({ measureType: 'BODYWEIGHT_REPS', round })), [false, true, true, true])
  })

  test('직접 적는 것은 일반 세트만이다. 실패 세트는 자동 0이든 예전 것이든 고치지 못하고, 워밍업에는 없다', () => {
    assert.equal(canWriteRir(BENCH, row()), true)
    assert.equal(canWriteRir(BENCH, row({ targetReps: 10, toFailure: true })), false)
    assert.equal(canWriteRir(BENCH, row({ targetReps: 10 })), false)
    assert.equal(canWriteRir(BENCH, row({ isWarmup: true })), false)
    assert.equal(canWriteRir(PLANK, row()), false)
    assert.equal(canWriteRir(GTG, row()), false)
  })
})

describe('적용되는 값', () => {
  test('일반 세트는 적은 값 그대로다. 적지 않은 것(null)과 0은 다르다', () => {
    for (const manualRir of [null, 0, 1, 2, 3, 4]) assert.equal(rirOf(BENCH, row({ manualRir })), manualRir)
    assert.equal(isAutoZero(BENCH, row({ manualRir: 0 })), false)
  })

  test('실패로 표시한 세트만 0이다. 예전 · 가져온 실패 세트는 모른다. 적어 둔 값은 적용하지 않는다', () => {
    assert.equal(rirOf(BENCH, row({ targetReps: 10, toFailure: true, manualRir: 3 })), 0)
    assert.equal(isAutoZero(BENCH, row({ targetReps: 10, toFailure: true })), true)
    assert.equal(rirOf(BENCH, row({ targetReps: 10, manualRir: 3 })), null)
    assert.equal(isAutoZero(BENCH, row({ targetReps: 10, manualRir: 0 })), false)
    // 실패 표시만 남고 목표가 없으면 실패 세트가 아니다
    assert.equal(rirOf(BENCH, row({ toFailure: true, manualRir: 2 })), 2)
  })

  test('워밍업 · 시간 종목 · GTG에는 무엇이 적혀 있어도 없다', () => {
    assert.equal(rirOf(BENCH, row({ isWarmup: true, manualRir: 2 })), null)
    assert.equal(rirOf(PLANK, row({ manualRir: 2 })), null)
    assert.equal(rirOf(GTG, row({ manualRir: 2 })), null)
    assert.equal(isAutoZero(GTG, row({ targetReps: 10, toFailure: true })), false)
  })

  test('0~4만 값이다', () => {
    assert.deepEqual([0, 1, 2, 3, 4].map(isRir), [true, true, true, true, true])
    assert.deepEqual([-1, 5, 1.5, '2', null, undefined, NaN, true, {}].map(isRir), Array(9).fill(false))
    assert.deepEqual(RIR_CHOICES.map(rirLabel), ['0', '1', '2', '3', '4+'])
  })
})

describe('종류를 바꿨다 돌아올 때', () => {
  /** 화면처럼 바꾼다. 적용되는 값을 차례로 돌려준다 */
  const walk = (start: Partial<SetRow>, ...kinds: SetKind[]) => {
    let now: SetRow = { ...emptyRow(), weightKg: 80, reps: 10, ...start }
    return kinds.map((kind) => {
      now = { ...now, ...kindChange(now, kind) }
      assert.equal(kindOf(now), kind)
      return rirOf(BENCH, now)
    })
  }

  test('실패로 표시하면 0, 돌아오면 적었던 값이다 — 0도, 적지 않은 것도', () => {
    assert.deepEqual(walk({ manualRir: 2 }, 'FAIL', 'MAIN'), [0, 2])
    assert.deepEqual(walk({ manualRir: 0 }, 'FAIL', 'MAIN'), [0, 0])
    assert.deepEqual(walk({ manualRir: null }, 'FAIL', 'MAIN'), [0, null])
    assert.deepEqual(walk({ manualRir: 4 }, 'FAIL', 'MAIN'), [0, 4])
  })

  test('워밍업을 거쳐도 돌아온다', () => {
    assert.deepEqual(walk({ manualRir: 3 }, 'WARMUP', 'MAIN'), [null, 3])
    assert.deepEqual(walk({ manualRir: 2 }, 'FAIL', 'WARMUP', 'MAIN'), [0, null, 2])
    assert.deepEqual(walk({ manualRir: 2 }, 'WARMUP', 'FAIL', 'MAIN'), [null, 0, 2])
  })

  test('예전 실패 세트는 풀었다가 다시 실패로 표시해야 0이 된다. 같은 종류를 다시 고르는 것은 아무 일도 아니다', () => {
    const old = { ...emptyRow(), reps: 8, targetReps: 10 }
    assert.equal(kindChange(old, 'FAIL'), null)
    assert.equal(rirOf(BENCH, old), null)
    assert.deepEqual(walk({ reps: 8, targetReps: 10 }, 'MAIN', 'FAIL'), [null, 0])
  })

  test('RIR 말고는 전과 같다 — 실패로 바꾸면 지금 횟수가 목표, 해낸 횟수는 하나 적게', () => {
    assert.deepEqual(kindChange({ ...emptyRow(), reps: 10 }, 'FAIL'), { isWarmup: false, targetReps: 10, reps: 9, toFailure: true })
    assert.deepEqual(kindChange({ ...emptyRow(), reps: null }, 'FAIL'), { isWarmup: false, targetReps: 2, reps: 1, toFailure: true })
  })
})

describe('서버가 준 RIR 읽기', () => {
  const set = (rir: object, patch: object = {}) => ({ isWarmup: false, targetReps: null, ...patch, ...rir })
  const state = (rir: object, patch: object = {}, card: { measureType: MeasureType; round: number } = BENCH) => readRir(card, set(rir, patch)).state

  test('세 값이 있고 서로 맞으면 그 값이다. 0과 null을 그대로 가른다', () => {
    for (const manualRir of [null, 0, 1, 2, 3, 4]) {
      assert.deepEqual(readRir(BENCH, set({ manualRir, toFailure: false, effectiveRir: manualRir })), { state: 'known', manualRir, toFailure: false })
    }
    const fail = { targetReps: 10 }
    assert.deepEqual(readRir(BENCH, set({ manualRir: 2, toFailure: true, effectiveRir: 0 }, fail)), { state: 'known', manualRir: 2, toFailure: true })
    assert.equal(state({ manualRir: 2, toFailure: false, effectiveRir: null }, fail), 'known')
    assert.equal(state({ manualRir: 3, toFailure: false, effectiveRir: null }, { isWarmup: true }), 'known')
    assert.equal(state({ manualRir: null, toFailure: false, effectiveRir: null }, {}, PLANK), 'known')
  })

  test('세 값이 모두 없을 때만 이전 서버다', () => {
    assert.equal(state({}), 'absent')
    const full = { manualRir: 2, toFailure: false, effectiveRir: 2 }
    for (const missing of ['manualRir', 'toFailure', 'effectiveRir'] as const) {
      assert.equal(state({ ...full, [missing]: undefined }), 'unreadable', `${missing}만 없다`)
      assert.equal(state({ [missing]: full[missing] }), 'unreadable', `${missing}만 있다`)
    }
  })

  test('자료형 · 범위가 틀리거나 서로 모순되면 믿지 않는다', () => {
    for (const manualRir of ['2', 5, -1, 1.5, true, {}]) assert.equal(state({ manualRir, toFailure: false, effectiveRir: manualRir }), 'unreadable')
    for (const toFailure of ['false', 0, null]) assert.equal(state({ manualRir: 2, toFailure, effectiveRir: 2 }), 'unreadable')
    assert.equal(state({ manualRir: 2, toFailure: false, effectiveRir: 3 }), 'unreadable')
    assert.equal(state({ manualRir: 0, toFailure: false, effectiveRir: null }), 'unreadable')
    assert.equal(state({ manualRir: null, toFailure: false, effectiveRir: 0 }), 'unreadable')
    assert.equal(state({ manualRir: 2, toFailure: true, effectiveRir: 2 }, { targetReps: 10 }), 'unreadable')
    assert.equal(state({ manualRir: 2, toFailure: false, effectiveRir: 2 }, { isWarmup: true }), 'unreadable')
    assert.equal(state({ manualRir: null, toFailure: true, effectiveRir: 0 }, { targetReps: 10 }, GTG), 'unreadable')
  })
})

test('저장하지 못한 값은 저장된 것처럼 적지 않는다', () => {
  assert.equal(unsavedLabel({ value: 1, isUnknown: false }, 2), 'RIR 1 저장 안 됨')
  assert.equal(unsavedLabel({ value: 0, isUnknown: true }, null), 'RIR 0 확인 안 됨')
  assert.equal(unsavedLabel({ value: null, isUnknown: false }, 4), 'RIR 4+ 못 지움')
  assert.equal(unsavedMessage({ value: 4, isUnknown: false }), 'RIR 4+ · 저장하지 못했어요')
  assert.equal(unsavedMessage({ value: null, isUnknown: true }), 'RIR을 지웠는지 확인하지 못했어요')
})
