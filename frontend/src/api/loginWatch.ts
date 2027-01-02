import { BROWSER_KEY } from './loginRecord.ts'

/**
 * 다른 탭에서 로그인이 바뀌었을 수 있는 때마다 부른다(결정 기록 D-59). 무엇이 바뀌었는지는 말하지 않는다 — 부른 쪽이 적어 둔 것
 * (`loginRecord.ts`)을 그때 읽는다.
 *
 * <p>`storage`는 다른 탭이 적는 순간 온다. 뒤에 오래 있어 멈춘 탭과 뒤로 가기로 되살아난 화면은 그 순간에 일하지 못하므로, 화면에 돌아올 때
 * 한 번 더 본다. 둘 다 놓쳐도 요청을 보내기 직전에 또 본다(`client.ts`). **이것은 빨리 알게 할 뿐이고, 막는 것은 그쪽이다.**
 */
export function watchLogin(onMayChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    // 저장소를 통째로 비우면 key가 null이다
    if (e.key === BROWSER_KEY || e.key === null) onMayChange()
  }
  const onReturn = () => {
    if (document.visibilityState === 'visible') onMayChange()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener('pageshow', onReturn)
  document.addEventListener('visibilitychange', onReturn)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener('pageshow', onReturn)
    document.removeEventListener('visibilitychange', onReturn)
  }
}
