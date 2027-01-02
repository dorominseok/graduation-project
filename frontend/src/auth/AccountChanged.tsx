import type { Unsaved } from '../api'
import { setTabUser } from '../api/loginRecord'
import { paths } from '../app/paths'
import { UNSAVED_TEXT } from './exitText'
import { reopenApp } from './reopenApp'
import styles from './AccountChanged.module.css'

/**
 * 다른 탭에서 다른 계정으로 로그인했다(결정 기록 D-53). 앞 사람의 화면 대신 이것만 보인다. 저절로 옮기지 않는다 — 앞 사람이 다음 사람의
 * 화면인 줄 모르고 이어서 적지 않게, 알고 누르게 한다. 누구로 바뀌었는지는 적지 않는다.
 *
 * <p>누르면 앱을 새로 열어 그때의 쿠키로 들어간다. 누르는 사이 또 바뀌었어도 지금 로그인해 있는 사람의 화면이 열린다.
 */
export function AccountChanged({ unsaved }: { unsaved: Unsaved }) {
  const goHome = () => {
    setTabUser(null)
    reopenApp(paths.home)
  }

  return (
    <main className={styles.screen}>
      <div className={styles.card} role="alert">
        <h1 className={styles.title}>다른 계정으로 로그인돼 있어요.</h1>
        <p className={styles.text}>다른 탭에서 계정을 바꿔서, 여기서 보던 화면은 닫았어요.</p>
        {unsaved !== 'none' && <p className={styles.text}>{UNSAVED_TEXT[unsaved]}</p>}
        <button type="button" className={styles.home} onClick={goHome}>
          바뀐 계정으로 계속하기
        </button>
      </div>
    </main>
  )
}
