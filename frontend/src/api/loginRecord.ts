/**
 * 누가 로그인했는지 사용자 번호만 적어 둔다. 토큰이나 이름은 적지 않는다.
 *
 * <p>쿠키는 화면이 읽을 수 없어서, 재발급으로 토큰을 받아 봐야 누구의 것인지 안다. 그것이 여기 적힌 사람이 아니면 늦게 온 답이 되돌려 놓은
 * 쿠키다 — 로그아웃한 사람이나 앞 사람의 화면을 열지 않는다. 적어 둔 것이 없으면(처음이거나 저장소가 막혔으면) 받은 대로 믿는다.
 */

/** 이 브라우저에서 마지막으로 로그인한 사람과, 그 뒤에 나갔는지 */
const BROWSER_KEY = 'balancefit.login'
/** 이 탭의 화면을 쓰던 사람. 새로고침해도 남고, 나가면 지운다 */
const TAB_KEY = 'balancefit.tab-user'

/** 쿠키의 주인을 이 브라우저가 어떻게 아는지 — 로그인해 있다 · 나간 사람이다 · 그 뒤에 다른 사람이 로그인했다 */
export type Standing = 'in' | 'out' | 'replaced'

export function standingOf(userId: number): Standing {
  const record = readRecord()
  if (record === null) return 'in'
  if (record.userId !== userId) return 'replaced'
  return record.isOut ? 'out' : 'in'
}

/** 로그인했다 */
export function noteLogin(userId: number): void {
  write(browser, BROWSER_KEY, JSON.stringify({ userId, isOut: false }))
}

/** 나갔다. 그 사이 다른 사람이 로그인했으면 그 사람의 것을 지우지 않는다 */
export function noteLogout(userId: number): void {
  if (standingOf(userId) !== 'replaced') write(browser, BROWSER_KEY, JSON.stringify({ userId, isOut: true }))
}

/** 이 탭의 화면을 쓰던 사람. 없으면 null */
export function tabUser(): number | null {
  const stored = Number(read(tab, TAB_KEY))
  return Number.isInteger(stored) && stored > 0 ? stored : null
}

export function setTabUser(userId: number | null): void {
  write(tab, TAB_KEY, userId === null ? null : String(userId))
}

function readRecord(): { userId: number; isOut: boolean } | null {
  try {
    const stored = JSON.parse(read(browser, BROWSER_KEY) ?? 'null') as { userId?: unknown; isOut?: unknown } | null
    if (typeof stored?.userId !== 'number' || typeof stored.isOut !== 'boolean') return null
    return { userId: stored.userId, isOut: stored.isOut }
  } catch {
    return null
  }
}

// 저장소가 막힌 브라우저는 꺼내는 것만으로 던진다
const browser = () => localStorage
const tab = () => sessionStorage

function read(storage: () => Storage, key: string): string | null {
  try {
    return storage().getItem(key)
  } catch {
    return null
  }
}

function write(storage: () => Storage, key: string, value: string | null): void {
  try {
    if (value === null) storage().removeItem(key)
    else storage().setItem(key, value)
  } catch {
    // 적지 못하면 누가 로그인했는지 모르는 채로 쿠키를 믿는다
  }
}
