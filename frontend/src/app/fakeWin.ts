import type { Win } from './today.ts'

/** 자동 테스트가 쓰는 가짜 `window` — 화면을 가리고 연결을 끊는다. 앱은 쓰지 않는다 */
export function fakeWin() {
  const page = new EventTarget()
  const net = new EventTarget()
  let visible = true
  let online = true
  const listening = { page: 0, net: 0 }
  const win: Win = {
    document: {
      get visibilityState() {
        return visible ? 'visible' : 'hidden'
      },
      addEventListener: (type, listener) => (listening.page++, page.addEventListener(type, listener)),
      removeEventListener: (type, listener) => (listening.page--, page.removeEventListener(type, listener)),
    },
    navigator: {
      get onLine() {
        return online
      },
    },
    addEventListener: (type, listener) => (listening.net++, net.addEventListener(type, listener)),
    removeEventListener: (type, listener) => (listening.net--, net.removeEventListener(type, listener)),
  }
  return {
    win,
    listening,
    hide() {
      visible = false
      page.dispatchEvent(new Event('visibilitychange'))
    },
    show() {
      visible = true
      page.dispatchEvent(new Event('visibilitychange'))
    },
    disconnect() {
      online = false
      net.dispatchEvent(new Event('offline'))
    },
    connect() {
      online = true
      net.dispatchEvent(new Event('online'))
    },
  }
}
