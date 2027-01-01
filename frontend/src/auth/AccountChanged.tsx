import type { Unsaved } from '../api'
import { setTabUser } from '../api/loginRecord'
import { paths } from '../app/paths'
import { UNSAVED_TEXT } from './exitText'
import { reopenApp } from './reopenApp'
import styles from './AccountChanged.module.css'

/**
 * 다른 탭에서 다른 계정으로 로그인했다(결정 기록 D-53). 앞 사람의 화면 대신 이것만 보인다. 저절로 옮기지 않는다 — 앞 사람이 다음 사람의
 * 화면인 줄 모르고 이어서 적지 않게, 알고 누르게 한다. 누구로 바뀌었는지는 적지 않는다.
 */
export function AccountChanged({ unsaved }: { unsaved: Unsaved }) {
  const goHome = () => {
    setTabUser(null)
    reopenApp(paths.home)
  }

  return (
    <main className={styles.screen}>
      <div className={styles.card} role="alert">
        <h1 className={styles.title}>로그인 계정이 변경됐어요</h1>
        <p className={styles.text}>다른 탭에서 로그인 계정이 변경되어 이전 계정의 작업을 중단했어요.</p>
        {unsaved !== 'none' && <p className={styles.text}>{UNSAVED_TEXT[unsaved]}</p>}
        <button type="button" className={styles.home} onClick={goHome}>
          홈으로 이동
        </button>
      </div>
    </main>
  )
}
