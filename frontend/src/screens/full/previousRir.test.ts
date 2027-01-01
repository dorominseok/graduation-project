import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { LastPerformance, MeasureType } from '../../api/types.ts'
import { previousRirOf } from './previousRir.ts'
import { previousLabel } from './rir.ts'
import { GTG_ROUND } from './rounds.ts'
import { emptyRow } from './sessionPlan.ts'
import type { ExerciseCard } from './sessionPlan.ts'

const TODAY = { performedOn: '2026-12-31' }
const W = 'W' as const

/** 세트마다 적용되는 RIR. {@code 'W'}는 워밍업이고, 워밍업에 값이 실려 와도 쓰지 않아야 해서 4를 넣는다 */
function lastWith(rirs: (number | null | undefined | typeof W)[], performedOn = '2026-12-28'): LastPerformance {
  return {
    exerciseId: 5,
    exerciseName: '바벨 벤치프레스',
    measureType: 'WEIGHT_REPS',
    sessionId: 1,
    performedOn,
    sets: rirs.map((rir, index) => ({
      setNo: index + 1,
      weightKg: 80,
      reps: 10,
      durationSec: null,
      isWarmup: rir === W,
      targetReps: null,
      bodyWeightKg: null,
      effectiveRir: rir === W ? 4 : rir,
    })),
  }
}

function cardWith(kinds: string, { round = 1, measureType = 'WEIGHT_REPS' }: { round?: number; measureType?: MeasureType } = {}): ExerciseCard {
  const rows = [...kinds].map((kind) => ({ ...emptyRow(), isWarmup: kind === W, targetReps: kind === 'F' ? 12 : null }))
  return { exerciseId: 5, round, name: '바벨 벤치프레스', measureType, rows, routineTarget: null }
}

/** 카드의 줄마다 보일 값 */
const shown = (last: LastPerformance | null | undefined, card: ExerciseCard, record = TODAY) =>
  card.rows.map((row) => previousRirOf(last, record, card, row))

describe('직전 RIR 맞추기', () => {
  test('워밍업을 빼고 본세트의 순서로 맞춘다. 오늘 워밍업이 늘어도 밀리지 않는다', () => {
    assert.deepEqual(shown(lastWith([W, 3, 2, 1, 0]), cardWith('WWMMM')), [null, null, 3, 2, 1])
    assert.deepEqual(shown(lastWith([3, 2, 1]), cardWith('WMMM')), [null, 3, 2, 1])
  })

  test('짝이 없으면 없는 것이다. 마지막 세트를 되풀이하지 않는다', () => {
    assert.deepEqual(shown(lastWith([2, 1]), cardWith('MMMM')), [2, 1, null, null])
  })

  test('그 세트에 적지 않았으면 비운다. 앞뒤 세트의 값으로 메우지 않는다', () => {
    assert.deepEqual(shown(lastWith([3, null, 0]), cardWith('MMM')), [3, null, 0])
  })

  test('0은 없는 것과 다르다. 직접 적은 0과 실패로 적용된 0은 같은 0으로 온다', () => {
    assert.deepEqual(shown(lastWith([0, 0]), cardWith('MM')), [0, 0])
  })

  test('사이에 세트를 더하거나 지우면 지금의 순서로 다시 맞춘다. 실패 세트도 한 자리다', () => {
    const last = lastWith([3, 2, 1])
    const card = cardWith('MFM')
    assert.deepEqual(shown(last, card), [3, 2, 1])
    assert.deepEqual(shown(last, { ...card, rows: card.rows.slice(1) }), [3, 2])
  })

  test('지난 날의 기록을 열었을 때, 그 기록 자신이거나 더 뒤의 것이면 직전이 아니다', () => {
    const last = lastWith([3, 2], '2026-12-28')
    for (const performedOn of ['2026-12-28', '2026-12-20']) {
      assert.deepEqual(shown(last, cardWith('MM'), { performedOn }), [null, null], performedOn)
    }
    assert.deepEqual(shown(last, cardWith('MM'), { performedOn: '2026-12-29' }), [3, 2])
  })

  test('RIR을 두지 않는 카드에는 없다', () => {
    const last = lastWith([3, 2])
    assert.deepEqual(shown(last, cardWith('MM', { round: GTG_ROUND })), [null, null])
    assert.deepEqual(shown(last, cardWith('MM', { measureType: 'TIME' })), [null, null])
    assert.deepEqual(shown(last, cardWith('MM', { round: 2 })), [3, 2])
  })

  test('처음 하는 종목, 읽지 못한 것, 아직 읽지 않은 것, 이전 서버의 응답은 모두 없는 것이다', () => {
    for (const last of [null, undefined, lastWith([]), lastWith([undefined, undefined])]) {
      assert.deepEqual(shown(last, cardWith('MM')), [null, null])
    }
  })

  test('범위를 벗어난 값은 보이지 않는다', () => {
    assert.deepEqual(shown(lastWith([5, -1, 1.5, 4]), cardWith('MMMM')), [null, null, null, 4])
  })
})

test('이번 값과 헷갈리지 않게 지난번이라고 적는다', () => {
  assert.deepEqual([0, 3, 4].map(previousLabel), ['지난번 0', '지난번 3', '지난번 4+'])
})
