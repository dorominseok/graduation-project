import { useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { paths } from '../../app/paths'
import { isApiError } from '../../api'
import { GoogleButton, googleEnabled, reopenApp, UNSAVED_TEXT, useAuth } from '../../auth'
import { useToast } from '../../components'
import type { LoginExit } from '../../auth'
import { cameFromInvite, redirectTarget } from './redirect'
import styles from './auth.module.css'

/**
 * 로그인 화면 — 구글 로그인만 둔다(결정 기록 D-21). 처음이면 서버가 그 자리에서 가입시키므로 가입 화면이 따로 없다.
 * 이메일·비밀번호 로그인과 가입 API는 서버에 남아 있다(이미 있는 계정·시험용). 같은 이메일로 가입했던 계정은
 * 구글로 로그인하면 그 계정에 묶인다(구글이 이메일 주인을 확인한 경우).
 */
export function LoginScreen() {
  const navigate = useNavigate()
  const location = useLocation()
  const { loginWithGoogle, exit, status, user } = useAuth()
  const { showToast } = useToast()

  // 로그인하면 보던 곳이나 홈으로 간다. 여기서 눌렀든, 다른 탭에서 로그인했든, 로그인한 채로 이 주소를 열었든 같다
  const signedInUser = status === 'authenticated' ? user?.userId : undefined
  useEffect(() => {
    if (signedInUser !== undefined) navigate(redirectTarget(location.state, signedInUser), { replace: true })
  }, [signedInUser, navigate, location.state])

  const handleGoogle = async (credential: string) => {
    try {
      const { userId, mustReopen } = await loginWithGoogle(credential)
      if (mustReopen) reopenApp(redirectTarget(location.state, userId))
    } catch (err) {
      if (!isApiError(err)) throw err
      showToast({ message: err.message, tone: 'danger' })
    }
  }

  return (
    <div className={styles.login}>
      <div className={styles.brandBlock}>
        <div className={styles.brand}>밸런스핏</div>
        <div className={styles.tagline}>운동 기록을 분석해 부족한 부위를 찾아드려요</div>
      </div>

      <ExitNotice exit={exit} />

      {cameFromInvite(location.state) && (
        <div className={`${styles.inviteNotice} ${styles.inviteNoticeLogin}`}>그룹 초대를 받으셨네요. 로그인하면 바로 참여 화면으로 이어져요.</div>
      )}

      {googleEnabled ? (
        <GoogleButton onCredential={handleGoogle} />
      ) : (
        <p className={styles.notice}>지금은 로그인할 수 없어요. 잠시 뒤에 다시 열어 주세요.</p>
      )}

      <p className={styles.notice}>
        처음이면 바로 가입되고, <Link to={paths.privacy}>개인정보처리방침</Link>에 동의하는 것으로 봅니다.
      </p>
    </div>
  )
}

const WHY: Partial<Record<LoginExit['by'], string>> = {
  expired: '로그인이 만료됐어요. 다시 로그인해 주세요.',
  out: '다른 탭에서 로그아웃했어요.',
  // 다시 들어온 것을 보고 열려 했는데 그것도 끝나 있었다
  again: '다른 탭에서 로그아웃했어요.',
}

/** 왜 로그인 화면으로 왔는지. 읽기 전에 사라지지 않게 로그인할 때까지 둔다. 스스로 나갔고 남은 것이 없으면 알릴 것이 없다 */
function ExitNotice({ exit }: { exit: LoginExit | null }) {
  const why = exit ? WHY[exit.by] : undefined
  const unsaved = exit && exit.unsaved !== 'none' ? UNSAVED_TEXT[exit.unsaved] : null
  if (!why && !unsaved) return null
  return (
    <div className={styles.exitNotice} role="alert">
      {why && <p>{why}</p>}
      {unsaved && <p>{unsaved}</p>}
    </div>
  )
}
