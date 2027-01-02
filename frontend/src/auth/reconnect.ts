import type { Win } from '../app/today.ts'

/** 스스로 다시 해 보는 간격과 횟수. 배포로 서버가 쉬는 30초 남짓을 넘기고, 1분이면 멈춘다 */
export const RETRY_MS = 5_000
export const MAX_TRIES = 12
/** 연결이 붙었다 끊겼다 하거나 앱을 자주 오가도 이보다 자주 묻지 않는다 */
export const MIN_GAP_MS = 1_000
/** 누른 것이 바로 실패해도 눌렸다는 것이 보이는 동안 */
export const SHOW_MS = 600

/** 서버에 닿지 못한 화면이 보이는 것 */
export interface Reconnecting {
  /** 눌러서 다시 해 보는 중. 스스로 하는 것은 알리지 않는다 — 5초마다 버튼이 깜빡인다 */
  isTrying: boolean
  /** 연결되면 저절로 이어지는가. 아니면 눌러야 한다 */
  isAutomatic: boolean
  isOffline: boolean
}

/**
 * 서버에 닿을 때까지 다시 해 본다(결정 기록 D-60). 닿으면 부른 쪽이 {@code stop}을 부른다.
 *
 * <p>5초마다 열두 번. 화면에 돌아오거나 연결이 돌아오거나 누르면 바로 한 번 하고 다시 열두 번을 센다. 화면이 뒤에 있거나 연결이 끊겨 있으면
 * 스스로 묻지 않는다. 묻는 것은 한 번에 하나다 — 묻는 중에 누르면 그 답을 기다린다.
 */
export function keepReconnecting(win: Win, attempt: () => Promise<unknown>, show: (now: Reconnecting) => void) {
  let tries = 0
  let isStopped = false
  let isPressed = false
  let asking: Promise<void> | null = null
  let askedAt = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  const canAsk = () => win.document.visibilityState === 'visible' && win.navigator.onLine
  const tell = () => {
    if (isStopped) return
    const isOffline = !win.navigator.onLine
    show({ isTrying: isPressed, isAutomatic: isOffline || tries < MAX_TRIES, isOffline })
  }

  const ask = () => {
    clearTimeout(timer)
    askedAt = Date.now()
    asking = attempt()
      .catch(() => undefined)
      .then(() => {
        asking = null
        if (!isStopped) wait(RETRY_MS)
      })
    return asking
  }
  const wait = (ms: number) => {
    clearTimeout(timer)
    if (tries < MAX_TRIES) {
      timer = setTimeout(() => {
        if (!canAsk()) return
        tries++
        void ask()
      }, ms)
    }
    tell()
  }

  const onReturn = () => {
    tell()
    if (!canAsk()) return
    tries = 0
    if (asking === null) wait(Math.max(0, askedAt + MIN_GAP_MS - Date.now()))
  }
  const press = async () => {
    if (isPressed || isStopped) return
    isPressed = true
    tries = 0
    tell()
    await Promise.all([asking ?? ask(), new Promise((resolve) => setTimeout(resolve, SHOW_MS))])
    isPressed = false
    tell()
  }

  win.document.addEventListener('visibilitychange', onReturn)
  win.addEventListener('online', onReturn)
  win.addEventListener('offline', onReturn)
  wait(RETRY_MS)
  return {
    press: () => void press(),
    stop: () => {
      isStopped = true
      clearTimeout(timer)
      win.document.removeEventListener('visibilitychange', onReturn)
      win.removeEventListener('online', onReturn)
      win.removeEventListener('offline', onReturn)
    },
  }
}
