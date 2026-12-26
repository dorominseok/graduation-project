/**
 * 분석이 무엇을 셌는지 말하는 문장. 홈의 약점·균형 카드와 분석 탭이 같이 쓴다(결정 기록 D-35).
 *
 * <p>분석은 기록한 것을 다 세지 않는다. 날도 세트도 본세트만 센다 — GTG가 아닌 회차의, 워밍업이 아닌 세트이고 실패
 * 세트도 들어간다(결정 기록 D-36). 그래서 GTG나 워밍업만 기록한 사람에게도 맞는 말이 되게, "기록이 없어요"라고 하지
 * 않고 분석할 것이 없다고 적는다.
 */
import type { Balance } from '../../api/types'

type Pair = Balance['pairs'][number]

/** 판정이 믿을 만해지는 날수에 못 미칠 때 홈에 띄우는 한 줄. 이번 주 운동 횟수(워밍업·GTG만 한 날도 센다)와 달라도 이유가 보이게 */
export function fewDaysNote(workoutDayCount: number): string {
  return `본세트를 한 날이 ${workoutDayCount}일이라 참고만 해주세요`
}

/** 세트가 많은 쪽과 적은 쪽. 양쪽 다 0이면 서버가 많은 쪽을 비워 준다 */
function sidesOf(pair: Pair) {
  const bigger = pair.biggerSide === pair.left.key ? pair.left : pair.right
  return { bigger, smaller: bigger === pair.left ? pair.right : pair.left }
}

/**
 * 기준을 넘었는데 비율은 기준과 같은 숫자로 보이는가. 서버는 반올림하기 전 값으로 판정하고 비율만 소수 2자리로 반올림해
 * 주므로, 2.00495배는 "2배"이면서 불균형이다(결정 기록 D-37). 판정은 서버 것을 그대로 쓰고 여기서 다시 하지 않는다.
 */
function barelyOver(pair: Pair, threshold: number): boolean {
  return pair.verdict === 'IMBALANCED' && pair.ratio !== null && pair.ratio <= threshold
}

/** 비율 — "2.01배". 숫자만으로는 넘은 줄 모를 때만 "2배 초과" */
function timesText(pair: Pair, threshold: number): string {
  return barelyOver(pair, threshold) ? `${threshold}배 초과` : `${pair.ratio}배`
}

/** 홈 균형 카드의 배지 옆 한 줄. 처방("당기기를 늘리세요")은 하지 않고 비율만 적는다 */
export function pairLine(pair: Pair, threshold: number): string {
  if (pair.verdict === 'INSUFFICIENT_DATA') return '분석할 세트가 없어요'
  const { bigger, smaller } = sidesOf(pair)
  if (pair.smallerSideZero) return `분석할 ${smaller.label} 세트가 없어요`
  return `${bigger.label}가 ${timesText(pair, threshold)}`
}

/**
 * 분석 탭의 균형 판정 한 줄. 판정 셋과 "한쪽이 0" 경우를 각각 다르게 적는다.
 *
 * <p>처방("당기기를 늘리세요")은 하지 않는다. 부족하다는 사실까지만 알린다 —
 * 무엇을 할지는 루틴 추천의 몫이다.
 */
export function balanceSentence(pair: Pair, threshold: number): string {
  if (pair.verdict === 'INSUFFICIENT_DATA') return '두 쪽 모두 분석할 세트가 없어요'
  const { bigger, smaller } = sidesOf(pair)
  if (pair.smallerSideZero) return `분석할 ${smaller.label} 세트가 없어 비율을 낼 수 없어요`
  // "2배 초과 · 기준 2배 초과"가 되지 않게, 앞에서 넘었다고 적었으면 기준만 적는다
  const against = barelyOver(pair, threshold) ? '' : pair.verdict === 'IMBALANCED' ? ' 초과' : ' 이하'
  return `${bigger.label}가 ${timesText(pair, threshold)} · 기준 ${threshold}배${against}`
}
