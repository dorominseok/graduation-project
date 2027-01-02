import { useAuth } from './auth-context'
import { UNSAVED_TEXT } from './exitText'
import styles from './notice.module.css'

/**
 * 앱을 열었는데 서버의 답을 받지 못했다(결정 기록 D-60). 이 브라우저에 로그인해 있던 사람이 있지만 그 로그인이 이어지는지는 아직 모른다 —
 * 로그아웃됐다고도, 로그인이 그대로라고도 하지 않는다. 누가 쓰던 앱인지도 보이지 않는다.
 *
 * <p>닿으면 보던 주소가 그대로 열리고, 로그인이 끝나 있었으면 로그인 화면으로 간다.
 */
export function Unreachable() {
  const { exit, reconnecting, reconnect } = useAuth()
  const { isTrying, isAutomatic, isOffline } = reconnecting
  return (
    <main className={styles.screen}>
      <div className={styles.card}>
        <div role="alert">
          <h1 className={styles.title}>{isOffline ? '인터넷에 연결돼 있지 않아요.' : '지금은 서버에 연결할 수 없어요.'}</h1>
        </div>
        <p className={styles.text} role="status">
          {isTrying ? '다시 연결하고 있어요…' : isAutomatic ? '연결되면 이 화면이 저절로 바뀌어요.' : '잠시 후 다시 시도해 주세요.'}
        </p>
        {exit && exit.unsaved !== 'none' && <p className={styles.text}>{UNSAVED_TEXT[exit.unsaved]}</p>}
        {/* disabled로 막으면 초점이 사라져 키보드로 누르던 사람이 자리를 잃는다 */}
        <button type="button" className={styles.button} aria-disabled={isTrying} onClick={reconnect}>
          다시 시도
        </button>
      </div>
    </main>
  )
}
