import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { Balance, BalanceSide } from '../../api/types'
import { balanceSentence, fewDaysNote, pairLine } from './wording.ts'

type Pair = Balance['pairs'][number]

const side = (key: BalanceSide['key'], label: string, perMuscleSets: number): BalanceSide => ({
  key,
  label,
  weeklySets: perMuscleSets * 2,
  perMuscleSets,
  components: [],
})

/** 밀기와 당기기 한 쌍. 서버가 주는 대로 — 양쪽 0이면 판정 불가, 한쪽만 0이면 비율이 없다 */
function pushPull(push: number, pull: number, verdict: Pair['verdict'], ratio: number | null = null): Pair {
  return {
    key: 'PUSH_PULL',
    label: '밀기 / 당기기',
    left: side('PUSH', '밀기', push),
    right: side('PULL', '당기기', pull),
    biggerSide: push === 0 && pull === 0 ? null : push >= pull ? 'PUSH' : 'PULL',
    ratio,
    smallerSideZero: Math.min(push, pull) === 0 && push + pull > 0,
    verdict,
    verdictLabel: '',
  }
}

describe('균형 문장', () => {
  test('한쪽 세트가 0 — 풀업을 GTG로만 해도 맞는 말이 되게, 기록이 아니라 분석할 세트가 없다고 한다', () => {
    const noPull = pushPull(6, 0, 'IMBALANCED')
    assert.equal(pairLine(noPull), '분석할 당기기 세트가 없어요')
    assert.equal(balanceSentence(noPull, 1.5), '분석할 당기기 세트가 없어 비율을 낼 수 없어요')

    const noPush = pushPull(0, 6, 'IMBALANCED')
    assert.equal(pairLine(noPush), '분석할 밀기 세트가 없어요')
    assert.equal(balanceSentence(noPush, 1.5), '분석할 밀기 세트가 없어 비율을 낼 수 없어요')
  })

  test('양쪽 다 0 — 워밍업이나 GTG만 기록한 사람', () => {
    const none = pushPull(0, 0, 'INSUFFICIENT_DATA')
    assert.equal(pairLine(none), '분석할 세트가 없어요')
    assert.equal(balanceSentence(none, 1.5), '두 쪽 모두 분석할 세트가 없어요')
  })

  test('비율이 있으면 많은 쪽과 배수, 분석 탭은 기준까지', () => {
    const over = pushPull(8, 4, 'IMBALANCED', 2)
    assert.equal(pairLine(over), '밀기가 2배')
    assert.equal(balanceSentence(over, 1.5), '밀기가 2배 · 기준 1.5배 초과')

    const even = pushPull(5, 6, 'BALANCED', 1.2)
    assert.equal(pairLine(even), '당기기가 1.2배')
    assert.equal(balanceSentence(even, 1.5), '당기기가 1.2배 · 기준 1.5배 이하')
  })
})

test('참고 안내의 날 수 — 이번 주 운동 횟수(GTG도 센다)와 달라도 이유가 보이게 무엇을 센 날인지 적는다', () => {
  assert.equal(fewDaysNote(4), '일반 운동을 기록한 날이 4일이라 참고만 해주세요')
})
