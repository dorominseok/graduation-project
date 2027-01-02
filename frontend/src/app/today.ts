import { toDateKey } from './dates.ts'

/**
 * 켜 둔 화면에서 날이 바뀌는 것을 다룬다(결정 기록 D-38). 화면·API를 모른다 — `npm test`가 Node로 바로 읽는다.
 */

/** 브라우저의 `window`에서 쓰는 것만 */
export interface Win {
  document: {
    readonly visibilityState: string
    addEventListener(type: 'visibilitychange', listener: () => void): void
    removeEventListener(type: 'visibilitychange', listener: () => void): void
  }
  navigator: { readonly onLine: boolean }
  addEventListener(type: 'online' | 'offline', listener: () => void): void
  removeEventListener(type: 'online' | 'offline', listener: () => void): void
}

const CHECK_MS = 60_000

/**
 * 보이는 동안 1분마다, 그리고 다른 앱에서 돌아올 때 오늘 날짜를 알린다. 뒤에 있는 동안에는 멈춘다. 돌려준 함수를 부르면 그만둔다.
 *
 * <p>자정에 맞춘 타이머를 쓰지 않는다 — 기기 시계가 서버보다 조금만 빨라도 매번 서버의 어제 답을 받고, 시계가 건너뛰면(절전) 그만큼 늦는다.
 */
export function watchDay(win: Win, onDay: (day: string) => void): () => void {
  let timer: ReturnType<typeof setInterval> | undefined
  const check = () => onDay(toDateKey(new Date()))
  const update = () => {
    clearInterval(timer)
    if (win.document.visibilityState !== 'visible') return
    check()
    timer = setInterval(check, CHECK_MS)
  }
  update()
  win.document.addEventListener('visibilitychange', update)
  return () => {
    clearInterval(timer)
    win.document.removeEventListener('visibilitychange', update)
  }
}

/** 기기와 서버의 시계 차이로 볼 수 있는 가장 큰 값. 이보다 크면 시계 차이가 아니라 기기 날짜가 틀린 것이다 */
const MAX_LAG_MS = 5 * 60_000

/** 서버의 오늘은 한국 날짜다. 기기가 어느 시간대에 있든 그때의 한국 날짜를 낸다 */
export function koreaDay(ms: number): string {
  return new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })
}

/**
 * 서버의 오늘. 서버가 날짜로 막는 것(지난 루틴 고치기)은 화면도 이 날짜로 본다. 기기 날짜로 보면 해외에서 하루의 절반쯤 어긋난다.
 */
export function serverToday(): string {
  return koreaDay(Date.now())
}

/**
 * 서버가 아직 전날인가 — 기기 시계로는 한국도 날이 바뀌었는데 서버는 몇 초 늦어 어제로 답했다.
 *
 * <p>기기의 현지 날짜와 견주지 않는다. 해외에서는 서버 날짜와 다른 것이 정상이다. 하루가 틀린 기기 시계도 여기 걸리지 않는다 — 자정에서
 * 5분이 지나면 시계 차이로 설명되지 않으므로 서버의 답을 그대로 쓴다.
 *
 * @param serverDay 응답에 든 서버의 오늘
 * @param sentAt 요청을 보낸 시각. 받은 시각으로 보면 자정 직전에 보낸 맞는 답까지 늦었다고 한다
 */
export function serverIsLate(serverDay: string, sentAt: number): boolean {
  return serverDay < koreaDay(sentAt) && serverDay >= koreaDay(sentAt - MAX_LAG_MS)
}
