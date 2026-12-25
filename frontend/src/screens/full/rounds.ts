/**
 * 회차의 규칙 — 이름, 늘어놓는 순서, 세트를 회차별로 묶기. 기록 화면·운동 일지·종목 기록이 같이 쓴다.
 */

/**
 * 그날의 GTG(틈틈이 하는 가벼운 세트) 회차(서버 V24, 결정 기록 D-23). 하루 하나이고 맨 뒤에 둔다. 운동 시간·분석·직전 기록에
 * 넣지 않는다
 */
export const GTG_ROUND = 0

/** 회차를 늘어놓는 순위 — 일반 회차는 번호 순, GTG는 맨 뒤 */
export function roundRank(round: number): number {
  return round === GTG_ROUND ? Number.MAX_SAFE_INTEGER : round
}

/** 탭·머리에 쓰는 회차 이름 */
export function roundLabel(round: number): string {
  return round === GTG_ROUND ? 'GTG' : `${round}회차`
}

/** 회차 하나와 그 세트 */
export interface RoundGroup<T> {
  round: number
  sets: T[]
}

/**
 * 하루의 세트를 회차별로 묶는다. 회차 안의 순서는 받은 그대로다. 회차가 없는 세트(예전 서버의 응답)는 1회차로 본다 —
 * GTG가 0이라 {@code ||}로 채우면 GTG가 1회차가 된다.
 */
export function groupByRound<T extends { round?: number }>(sets: T[]): RoundGroup<T>[] {
  const groups = new Map<number, T[]>()
  for (const set of sets) {
    const round = set.round ?? 1
    groups.set(round, [...(groups.get(round) ?? []), set])
  }
  return [...groups]
    .map(([round, grouped]) => ({ round, sets: grouped }))
    .sort((a, b) => roundRank(a.round) - roundRank(b.round))
}

/**
 * 날짜 옆에 적을 회차 이름(결정 기록 D-34). 그날 회차가 하나뿐이고 1회차가 아닐 때만 — 1회차만 한 날은 대부분이라 적지 않고,
 * 둘 이상이면 회차마다 머리가 있다.
 */
export function loneRoundLabel(groups: RoundGroup<unknown>[]): string | null {
  return groups.length === 1 && groups[0].round !== 1 ? roundLabel(groups[0].round) : null
}
