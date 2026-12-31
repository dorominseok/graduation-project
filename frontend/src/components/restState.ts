import type { RestOrigin } from './rest-timer-context'

/**
 * 휴식 타이머의 상태와 바뀌는 규칙(결정 기록 D-50). 화면·저장소를 모른다 — `npm test`가 Node로 바로 읽는다.
 *
 * <p>타이머는 로그아웃해도 살아 있는 자리(`RestTimerProvider`)에 있다. 그래서 **돌고 있는 것도 끝난 것도 시작한 사람의 것이고**,
 * 읽는 것도 바꾸는 것도 누구인지를 함께 본다. 로그아웃할 때 지우지 않는 것은 같은 사람이 돌아오면 이어지게 하려는 것이다.
 */
export interface Rest {
  /** 끝나는 시각(ms). 남은 시간은 볼 때마다 지금과의 차로 계산한다 */
  endsAt: number
  total: number
  /** 시작한 사용자 */
  userId: number | null
  origin: RestOrigin | null
  doneSetId: number | null
}

/** 동시에 있지 않다. 쉬기 시작하면 끝난 것은 치운다 */
export interface RestState {
  running: Rest | null
  /** "휴식 끝" 띠로 보이는 것. 눌러 돌아가고 그 위에서 RIR을 적을 수 있게 끝난 휴식을 잠깐 남긴다 */
  ended: Rest | null
}

/** @param signedIn 바뀌는 때 로그인해 있는 사용자 */
export type RestChange = (state: RestState, signedIn: number | null) => RestState

/** 그 사람의 것이면 그대로, 아니면 null. 로그인하지 않았으면 누구의 것도 아니다 */
function ownedBy(userId: number | null, rest: Rest | null): Rest | null {
  return userId !== null && rest?.userId === userId ? rest : null
}

/** 그 사람에게 보이는 휴식. 화면·소리·알림은 이것만 본다 */
export function restOf(state: RestState, userId: number | null): RestState {
  return { running: ownedBy(userId, state.running), ended: ownedBy(userId, state.ended) }
}

/**
 * 쉬기 시작한다. 완료의 답을 기다리는 사이 다른 사람이 로그인했으면 아무 일도 없다 — 앞 사람의 늦은 답이 지금 사람의 휴식을 밀어낸다.
 * 로그아웃만 했으면 시작해 둔다. 돌아온 그 사람에게만 보인다.
 */
export function started(state: RestState, rest: Rest, signedIn: number | null): RestState {
  return signedIn === null || signedIn === rest.userId ? { running: rest, ended: null } : state
}

/** 다 쉬었다. 로그인해 있는 본인의 것만 "휴식 끝"으로 남긴다. 그 사이 새로 시작했으면 그것이 그대로 돈다 */
export function finished(state: RestState, rest: Rest, signedIn: number | null): RestState {
  return state.running === rest ? { running: null, ended: ownedBy(signedIn, rest) } : state
}

/** 남은 시간을 늘리거나 줄인다. 줄여도 1초 아래로는 내리지 않는다 */
export function adjusted(state: RestState, userId: number | null, now: number, deltaSeconds: number): RestState {
  const running = ownedBy(userId, state.running)
  if (!running) return state
  const left = Math.max(1000, running.endsAt - now + deltaSeconds * 1000)
  return { ...state, running: { ...running, endsAt: now + left, total: Math.max(running.total, Math.ceil(left / 1000)) } }
}

export function skipped(state: RestState, userId: number | null): RestState {
  return ownedBy(userId, state.running) ? { ...state, running: null } : state
}

/** 돌고 있는 휴식을 그것을 부른 세트와 떼어 놓는다. 시간은 그대로 간다 */
export function unlinked(state: RestState, userId: number | null): RestState {
  const running = ownedBy(userId, state.running)
  return running ? { ...state, running: { ...running, doneSetId: null } } : state
}

/** 그 사람이 "휴식 끝" 띠를 닫았다 */
export function dismissed(state: RestState, userId: number | null): RestState {
  return ownedBy(userId, state.ended) ? { ...state, ended: null } : state
}

/** 그 "휴식 끝"의 시간이 다 됐다. 그 사이 다른 것으로 바뀌었으면 그대로 둔다 */
export function expired(state: RestState, rest: Rest): RestState {
  return state.ended === rest ? { ...state, ended: null } : state
}

/** 새로고침하기 전의 타이머. 없거나 이미 끝났거나 읽을 수 없으면 null */
export function restoreRest(raw: string | null, now: number): Rest | null {
  try {
    const saved = JSON.parse(raw ?? 'null') as Rest | null
    if (saved === null || !(saved.endsAt > now)) return null
    // 이전 판이 남긴 저장값에는 세트 번호가 없다. 휴식을 부른 세트도 없으면 모르는 것으로 둔다
    return {
      ...saved,
      origin: saved.origin?.setNumber ? saved.origin : null,
      doneSetId: Number.isInteger(saved.doneSetId) ? saved.doneSetId : null,
    }
  } catch {
    return null
  }
}
