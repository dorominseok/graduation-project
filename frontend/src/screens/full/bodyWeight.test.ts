import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { cardStats, loadOf } from './bodyWeight.ts'
import type { WeightRow } from './bodyWeight.ts'
import type { MeasureType } from '../../api/types'

const BODY = 'BODYWEIGHT_REPS'
const ADDED = 'WEIGHTED_BODYWEIGHT'
const ASSIST = 'ASSISTED_BODYWEIGHT'

/** 저장된 10회 세트 하나 */
function set(weightKg: number | null, bodyWeightKg: number | null, more: Partial<WeightRow> = {}): WeightRow {
  return { savedId: 1, weightKg, reps: 10, isWarmup: false, bodyWeightKg, ...more }
}
const warmup = (weightKg: number | null, bodyWeightKg: number | null) => set(weightKg, bodyWeightKg, { isWarmup: true })
const stats = (measureType: MeasureType, ...rows: WeightRow[]) => cardStats({ measureType, rows })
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
