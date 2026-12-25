import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { groupByRound, loneRoundLabel, roundLabel } from './rounds.ts'
import { setLabels, workingCount } from './setFormat.ts'

interface Row {
  round?: number
  isWarmup: boolean
  reps: number
  targetReps?: number | null
}

/** 세트 하나. {@code round}를 빼면 회차가 없는 예전 서버의 응답 */
const set = (round: number | undefined, reps: number, extra: Partial<Row> = {}): Row => ({
  ...(round === undefined ? {} : { round }),
  isWarmup: false,
  reps,
  ...extra,
})

/** 하루 카드에 보이는 것 — 날짜 옆 글자, 총 세트 수, 구역마다 [머리, "1세트 10회" …] */
function card(sets: Row[]) {
  const rounds = groupByRound(sets)
  return {
    beside: loneRoundLabel(rounds),
    total: workingCount(sets),
    sections: rounds.map((group) => {
      const labels = setLabels(group.sets)
      return [
        rounds.length > 1 ? roundLabel(group.round) : null,
        ...group.sets.map((it, index) => `${labels[index]} ${it.reps}회`),
      ]
    }),
  }
}

describe('회차가 하나인 날', () => {
  test('1회차만 — 회차를 적지 않는다', () => {
    assert.deepEqual(card([set(1, 10), set(1, 9), set(1, 8)]), {
      beside: null,
      total: 3,
      sections: [[null, '1세트 10회', '2세트 9회', '3세트 8회']],
    })
  })

  test('2회차만 — 날짜 옆에 2회차, 구역 머리는 없다', () => {
    assert.deepEqual(card([set(2, 10), set(2, 9)]), {
      beside: '2회차',
      total: 2,
      sections: [[null, '1세트 10회', '2세트 9회']],
    })
  })

  test('GTG만(회차 0) — 날짜 옆에 GTG. 0을 빈 값으로 보아 1회차로 바꾸지 않는다', () => {
    assert.deepEqual(card([set(0, 5), set(0, 5)]), {
      beside: 'GTG',
      total: 2,
      sections: [[null, '1세트 5회', '2세트 5회']],
    })
  })
})

describe('회차가 여럿인 날', () => {
  test('1·2회차 — 회차마다 나누고 번호는 1부터, 날짜 옆에는 적지 않는다', () => {
    assert.deepEqual(card([set(1, 10), set(1, 10), set(2, 5), set(2, 5)]), {
      beside: null,
      total: 4,
      sections: [
        ['1회차', '1세트 10회', '2세트 10회'],
        ['2회차', '1세트 5회', '2세트 5회'],
      ],
    })
  })

  test('가운데 회차를 지운 1·3회차 — 번호를 다시 매기지 않는다', () => {
    assert.deepEqual(
      card([set(1, 10), set(3, 3)]).sections.map(([head]) => head),
      ['1회차', '3회차'],
    )
  })

  test('1회차와 GTG — 일반 회차가 하나여도 나눈다', () => {
    assert.deepEqual(card([set(1, 10), set(0, 5)]), {
      beside: null,
      total: 2,
      sections: [
        ['1회차', '1세트 10회'],
        ['GTG', '1세트 5회'],
      ],
    })
  })

  test('섞여 와도 일반 회차는 번호 순(10회차는 2회차 뒤), GTG는 맨 뒤. 회차 안은 받은 순서 그대로', () => {
    assert.deepEqual(card([set(0, 5), set(10, 1), set(2, 8), set(1, 10), set(0, 4), set(2, 9), set(1, 12)]).sections, [
      ['1회차', '1세트 10회', '2세트 12회'],
      ['2회차', '1세트 8회', '2세트 9회'],
      ['10회차', '1세트 1회'],
      ['GTG', '1세트 5회', '2세트 4회'],
    ])
  })
})

describe('세트 번호와 총 세트 수', () => {
  test('워밍업은 번호 없이, 실패 세트는 번호를 매긴다 — 회차마다', () => {
    const day = [
      set(1, 12, { isWarmup: true }),
      set(1, 8),
      set(1, 6, { targetReps: 8 }),
      set(2, 10, { isWarmup: true }),
      set(2, 10),
    ]
    assert.deepEqual(card(day), {
      beside: null,
      total: 3,
      sections: [
        ['1회차', '워밍업 12회', '1세트 8회', '2세트 6회'],
        ['2회차', '워밍업 10회', '1세트 10회'],
      ],
    })
  })

  test('총 세트 수는 구역마다 번호를 매긴 세트를 더한 것과 같다 — GTG도 센다', () => {
    const day = [set(1, 12, { isWarmup: true }), set(1, 10), set(1, 10), set(2, 8), set(0, 5), set(0, 5), set(0, 5)]
    const numbered = groupByRound(day).map((group) => setLabels(group.sets).filter((label) => label !== '워밍업').length)
    assert.deepEqual(numbered, [2, 1, 3])
    assert.equal(workingCount(day), 6)
  })
})

describe('회차가 없는 응답·빈 기록', () => {
  test('예전 서버의 응답 — 지금까지처럼 한 구역에 이어서, 날짜 옆에 아무것도 적지 않는다', () => {
    assert.deepEqual(card([set(undefined, 5), set(undefined, 10), set(undefined, 8)]), {
      beside: null,
      total: 3,
      sections: [[null, '1세트 5회', '2세트 10회', '3세트 8회']],
    })
  })

  test('빈 기록 — 구역이 없다', () => {
    assert.deepEqual(card([]), { beside: null, total: 0, sections: [] })
  })

  test('받은 배열을 바꾸지 않는다', () => {
    const day = [set(0, 5), set(1, 10)]
    groupByRound(day)
    assert.deepEqual(day, [set(0, 5), set(1, 10)])
  })
})
