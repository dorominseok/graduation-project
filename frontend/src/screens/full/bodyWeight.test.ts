import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { bodyWeightField, bodyWeightOf, cardStats, inProgressUntil, isInProgress, loadOf, newSetBodyWeight, takesTyped } from './bodyWeight.ts'
import type { WeightCard, WeightRow } from './bodyWeight.ts'
import type { MeasureType } from '../../api/types'

const BODY = 'BODYWEIGHT_REPS'
const ADDED = 'WEIGHTED_BODYWEIGHT'
const ASSIST = 'ASSISTED_BODYWEIGHT'

/** 저장된 10회 세트 하나 */
function set(weightKg: number | null, bodyWeightKg: number | null, more: Partial<WeightRow> = {}): WeightRow {
  return { savedId: 1, wasSaved: false, weightKg, reps: 10, isWarmup: false, bodyWeightKg, ...more }
}
const warmup = (weightKg: number | null, bodyWeightKg: number | null) => set(weightKg, bodyWeightKg, { isWarmup: true })
const stats = (measureType: MeasureType, ...rows: WeightRow[]) => cardStats({ measureType, round: 1, rows })
const known = (value: number) => ({ value, missing: null })
const unknown = (missing: 'bodyWeight' | 'assist') => ({ value: null, missing })

describe('세트 하나의 부하', () => {
  test('종목마다 — 맨몸은 체중, 중량 맨몸은 더하고, 어시스트는 뺀다', () => {
    assert.equal(loadOf('WEIGHT_REPS', 60, null), 60)
    assert.equal(loadOf(BODY, null, 70), 70)
    assert.equal(loadOf(ADDED, 20, 70), 90)
    assert.equal(loadOf(ASSIST, 20, 70), 50)
    assert.equal(loadOf('TIME', null, 70), null)
  })

  test('보조 무게를 모르는 것과 0kg은 다르다', () => {
    assert.equal(loadOf(ASSIST, null, 70), null)
    assert.equal(loadOf(ASSIST, 0, 70), 70)
  })

  test('보조가 체중보다 커도 음수가 되지 않는다', () => {
    assert.equal(loadOf(ASSIST, 80, 70), 0)
  })
})

describe('카드 위 지표', () => {
  test('체중을 모두 알면 체중 포함으로', () => {
    assert.deepEqual(stats(BODY, set(null, 70), set(null, 70)), { max: known(70), volume: known(1400), addedOnly: false })
    assert.deepEqual(stats(ADDED, set(20, 70)), { max: known(90), volume: known(900), addedOnly: false })
    assert.deepEqual(stats(ASSIST, set(20, 70)), { max: known(50), volume: known(500), addedOnly: false })
  })

  test('체중이 없는 세트는 0으로도, 옆 세트의 체중으로도 세지 않는다', () => {
    for (const rows of [[set(20, null)], [set(20, 70), set(20, null)], [set(20, null), set(20, 70)]]) {
      const result = stats(ASSIST, ...rows)
      assert.deepEqual(result.max, unknown('bodyWeight'))
      assert.deepEqual(result.volume, unknown('bodyWeight'))
    }
    assert.deepEqual(stats(BODY, set(null, 70), set(null, null)).volume, unknown('bodyWeight'))
  })

  test('체중이 서로 다르면 세트마다 제 체중으로 — 순서가 바뀌어도 같다', () => {
    assert.deepEqual(stats(ASSIST, set(20, 70), set(20, 72)), { max: known(52), volume: known(1020), addedOnly: false })
    assert.deepEqual(stats(ASSIST, set(20, 72), set(20, 70)), { max: known(52), volume: known(1020), addedOnly: false })
  })

  test('중량 맨몸은 체중 없는 본세트가 하나라도 있으면 모두 추가 중량으로', () => {
    assert.deepEqual(stats(ADDED, set(20, null)), { max: known(20), volume: known(200), addedOnly: true })
    assert.deepEqual(stats(ADDED, set(20, 70), set(25, null)), { max: known(25), volume: known(450), addedOnly: true })
  })

  test('워밍업의 체중이 없어도 본세트 볼륨은 그대로 — 최대 무게만 모른다', () => {
    assert.deepEqual(stats(ADDED, warmup(10, null), set(20, 70)), { max: unknown('bodyWeight'), volume: known(900), addedOnly: false })
    assert.deepEqual(stats(ASSIST, warmup(30, null), set(20, 70)), { max: unknown('bodyWeight'), volume: known(500), addedOnly: false })
    assert.deepEqual(stats(BODY, warmup(null, null), set(null, 70)), { max: unknown('bodyWeight'), volume: known(700), addedOnly: false })
  })

  test('워밍업에만 체중이 있어도 본세트에 번지지 않는다', () => {
    assert.deepEqual(stats(ASSIST, warmup(20, 70), set(20, null)).volume, unknown('bodyWeight'))
    assert.deepEqual(stats(ADDED, warmup(10, 70), set(20, null)), { max: known(20), volume: known(200), addedOnly: true })
  })

  test('보조 무게를 모르는 어시스트는 부하도 모른다', () => {
    assert.deepEqual(stats(ASSIST, set(null, 70), set(20, 70)), { max: unknown('assist'), volume: unknown('assist'), addedOnly: false })
    assert.deepEqual(stats(ASSIST, warmup(null, 70), set(20, 70)), { max: unknown('assist'), volume: known(500), addedOnly: false })
    // 둘 다 없으면 먼저 채울 수 있는 체중을 말한다
    assert.deepEqual(stats(ASSIST, set(null, null)).volume, unknown('bodyWeight'))
  })

  test('아직 체크하지 않은 줄은 세지 않는다', () => {
    assert.deepEqual(stats(ASSIST, set(20, 70), set(10, null, { savedId: null })).volume, known(500))
    assert.deepEqual(stats(BODY, set(null, null, { savedId: null })), { max: { value: null, missing: null }, volume: { value: null, missing: null }, addedOnly: false })
  })

  test('워밍업만 있으면 볼륨은 비고, 체중과 상관없는 종목은 지금과 같다', () => {
    assert.deepEqual(stats(BODY, warmup(null, 70)), { max: known(70), volume: { value: null, missing: null }, addedOnly: false })
    assert.deepEqual(stats('WEIGHT_REPS', warmup(20, null), set(60, null)), { max: known(60), volume: known(600), addedOnly: false })
  })
})

const card = (rows: WeightRow[], round = 1): WeightCard => ({ measureType: ASSIST, round, rows })
const saved = (bodyWeightKg: number | null) => set(20, bodyWeightKg)
/** 체크를 푼 세트 */
const unchecked = (bodyWeightKg: number | null) => set(20, bodyWeightKg, { savedId: null, wasSaved: true })
/** 아직 체크하지 않은 새 줄 */
const fresh = (typed: number | null = null) => set(20, typed, { savedId: null })

describe('체중 칸', () => {
  test('카드에 적힌 체중이 하나면 그것, 없으면 새 세트에 채울 값', () => {
    assert.deepEqual(bodyWeightField(card([saved(70), saved(70)]), 80), { value: 70, mixed: false, missing: 0 })
    assert.deepEqual(bodyWeightField(card([fresh()]), 80), { value: 80, mixed: false, missing: 0 })
    assert.deepEqual(bodyWeightField(card([saved(null)]), null), { value: null, mixed: false, missing: 1 })
  })

  test('서로 다르면 첫 값을 대표로 보이지 않고 비운다', () => {
    assert.deepEqual(bodyWeightField(card([saved(70), saved(72)]), 80), { value: null, mixed: true, missing: 0 })
    assert.deepEqual(bodyWeightField(card([saved(72), saved(70), saved(null)]), 80), { value: null, mixed: true, missing: 1 })
  })

  test('체크 전에 적어 둔 값은 기본값보다 앞선다', () => {
    assert.equal(bodyWeightField(card([fresh(75)]), 80).value, 75)
  })

  test('새 세트에는 칸에 보이는 값이 저장된다', () => {
    const past = card([saved(70), fresh()])
    assert.equal(bodyWeightOf(past.rows[1], bodyWeightField(past, null)), 70)
    const mixed = card([saved(70), saved(72), fresh()])
    assert.equal(bodyWeightOf(mixed.rows[2], bodyWeightField(mixed, 80)), null)
  })

  test('체크를 푼 세트는 제 체중을, 없었으면 없는 대로 — 옆 세트나 지금 체중을 받지 않는다', () => {
    for (const [other, own] of [[70, null], [70, 72], [null, null]] as const) {
      const rows = card([saved(other), unchecked(own)])
      assert.equal(bodyWeightOf(rows.rows[1], bodyWeightField(rows, 80)), own)
    }
  })
})

describe('칸에 적은 값이 들어가는 줄', () => {
  const targets = (rows: WeightRow[]) => rows.map((row) => takesTyped(row, bodyWeightField(card(rows), null)))

  test('모두 빠졌으면 모두에', () => {
    assert.deepEqual(targets([saved(null), saved(null), fresh()]), [true, true, true])
  })

  test('일부만 빠졌으면 빠진 세트에만 — 적힌 체중이 같든 다르든, 순서가 어떻든', () => {
    assert.deepEqual(targets([saved(70), saved(null)]), [false, true])
    assert.deepEqual(targets([saved(null), saved(70), saved(70)]), [true, false, false])
    assert.deepEqual(targets([saved(70), saved(72), saved(null), fresh()]), [false, false, true, true])
  })

  test('체크를 푼 세트에 적힌 체중도 지킨다', () => {
    assert.deepEqual(targets([saved(70), unchecked(72), unchecked(null)]), [false, false, true])
    assert.deepEqual(targets([saved(null), unchecked(70)]), [true, false])
  })

  test('빠진 세트가 없으면 카드 전체를 고친다 — 서로 달라도', () => {
    assert.deepEqual(targets([saved(70), saved(70), fresh()]), [true, true, true])
    assert.deepEqual(targets([saved(70), saved(72)]), [true, true])
  })

  test('아직 체크하지 않은 줄은 빠진 세트가 아니다', () => {
    assert.deepEqual(targets([saved(70), fresh()]), [true, true])
  })
})

describe('새 세트에 채울 체중', () => {
  const empty = card([fresh()], 2)

  test('지금 하는 운동은 마지막으로 적은 체중', () => {
    assert.equal(newSetBodyWeight(empty, [empty, card([saved(70)], 2)], true, 80), 80)
    assert.equal(newSetBodyWeight(empty, [empty], true, null), null)
  })

  test('지난 기록은 지금 체중을 쓰지 않는다 — 같은 회차, 같은 날 순서로', () => {
    assert.equal(newSetBodyWeight(empty, [empty], false, 80), null)
    assert.equal(newSetBodyWeight(empty, [empty, card([saved(70)], 1)], false, 80), 70)
    assert.equal(newSetBodyWeight(empty, [empty, card([saved(70)], 1), card([saved(72)], 2)], false, 80), 72)
  })

  test('한 단계에서 체중이 갈리면 다음 단계로 넘어가지 않고 비운다', () => {
    assert.equal(newSetBodyWeight(empty, [empty, card([saved(70), saved(71)], 2), card([saved(70)], 1)], false, 80), null)
    assert.equal(newSetBodyWeight(empty, [empty, card([saved(70)], 1), card([saved(72)], 3)], false, 80), null)
  })

  test('체중 없는 세트와 체크 전에 적은 값은 근거가 아니다', () => {
    assert.equal(newSetBodyWeight(empty, [empty, card([saved(null), fresh(75)], 2), card([saved(70)], 1)], false, 80), 70)
  })
})

describe('지금 하는 운동인지', () => {
  const V4 = '11111111-1111-4111-8111-111111111111'
  const V5 = '11111111-1111-5111-8111-111111111111'
  // 서버의 날짜는 한국 날짜라 시각도 한국 시각으로 만든다. 돌리는 기기의 시간대와 상관없어야 한다
  const at = (text: string) => {
    const [day, hour, minute] = text.split(/[ :]/).map(Number)
    return new Date(Date.UTC(2026, 11, day, hour - 9, minute))
  }
  /** 12월 25일 기록. 시각은 "일 시:분" */
  const day25 = (times: string[], id = V4) => ({
    performedOn: '2026-12-25',
    exercises: [{ sets: times.map((time) => ({ clientSetId: id, recordedAt: at(time).toISOString() })) }],
  })

  test('오늘 기록은 세트가 없어도', () => {
    assert.equal(isInProgress(day25([]), at('25 09:00')), true)
  })

  test('자정을 넘겨 이어서 하면 어제 기록도', () => {
    assert.equal(isInProgress(day25(['25 23:50']), at('26 0:10')), true)
    assert.equal(isInProgress(day25(['25 23:50', '26 0:15', '26 0:40']), at('26 1:05')), true)
    assert.equal(isInProgress(day25(['26 0:15', '25 23:50']), at('26 0:45')), true)
  })

  test('30분 넘게 쉬었으면 아니다 — 마지막 세트와 지금 사이도, 세트 사이도', () => {
    assert.equal(isInProgress(day25(['25 23:50']), at('26 0:21')), false)
    assert.equal(isInProgress(day25(['25 23:30', '26 0:05']), at('26 0:10')), false)
    assert.equal(isInProgress(day25(['25 23:50']), at('26 9:00')), false)
  })

  test('어제 운동을 오늘 몰아 적은 것은 아니다', () => {
    assert.equal(isInProgress(day25(['26 5:00', '26 5:01']), at('26 5:02')), false)
    assert.equal(isInProgress(day25(['25 19:00', '26 0:10']), at('26 0:11')), false)
  })

  test('가져온 세트의 저장 시각은 근거가 아니다', () => {
    assert.equal(isInProgress(day25(['25 23:59'], V5), at('26 0:01')), false)
  })

  test('그보다 전 기록은 아니다', () => {
    assert.equal(isInProgress(day25(['25 23:50']), at('27 0:10')), false)
  })

  test('정확히 30분까지는 이어진다 — 서버가 어제 기록을 여는 기준과 같다', () => {
    const until = at('26 0:20').getTime()
    assert.equal(isInProgress(day25(['25 23:50']), new Date(until)), true)
    assert.equal(isInProgress(day25(['25 23:50']), new Date(until + 1)), false)
  })
})

describe('화면을 켜 둔 동안 언제 다시 볼지', () => {
  const V4 = '11111111-1111-4111-8111-111111111111'
  const at = (day: number, hour: number, minute: number) => Date.UTC(2026, 11, day, hour - 9, minute)
  const day25 = (...times: number[]) => ({
    performedOn: '2026-12-25',
    exercises: [{ sets: times.map((time) => ({ clientSetId: V4, recordedAt: new Date(time).toISOString() })) }],
  })

  test('오늘 기록은 자정에 — 바로 뒤에 다시 보면 이어지는 운동인지로 갈린다', () => {
    const until = inProgressUntil(day25(at(25, 23, 50)), new Date(at(25, 23, 55)))
    assert.equal(until, at(26, 0, 0) - 1)
    assert.equal(isInProgress(day25(at(25, 23, 50)), new Date(until + 1)), true)
    assert.equal(isInProgress(day25(at(25, 20, 0)), new Date(until + 1)), false)
    assert.equal(isInProgress(day25(), new Date(until + 1)), false)
  })

  test('어제 기록은 마지막 세트에서 30분 뒤에. 그 뒤로는 아니다', () => {
    const record = day25(at(25, 23, 50), at(26, 0, 15))
    const until = inProgressUntil(record, new Date(at(26, 0, 20)))
    assert.equal(until, at(26, 0, 45))
    assert.equal(inProgressUntil(record, new Date(until)), until)
    assert.equal(inProgressUntil(record, new Date(until + 1)), null)
  })

  test('지난 기록은 다시 볼 것이 없다', () => {
    assert.equal(inProgressUntil(day25(at(25, 23, 50)), new Date(at(27, 9, 0))), null)
  })
})
