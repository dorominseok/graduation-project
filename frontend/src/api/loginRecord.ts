/**
 * 누가 로그인했는지 적어 둔다. 사용자 번호와, 이 브라우저가 로그인에 붙인 번호와 때뿐이다. 토큰이나 이름은 적지 않는다.
 *
 * <p>쿠키는 화면이 읽을 수 없어서, 재발급으로 토큰을 받아 봐야 누구의 것인지 안다. 그것이 여기 적힌 사람이 아니면 늦게 온 답이 되돌려 놓은
 * 쿠키다 — 로그아웃한 사람이나 앞 사람의 화면을 열지 않는다. 적어 둔 것이 없으면(처음이거나 저장소가 막혔으면) 받은 대로 믿는다.
 *
 * <p>모든 탭이 함께 보는 것이라 **다른 탭에서 로그인이 바뀐 것도 여기서 안다**({@link changeSince}, 결정 기록 D-59). 탭끼리 무엇을 하라고
 * 보내지 않고 지금 누가 로그인해 있는지만 적는다 — 알림을 놓치거나, 두 번 받거나, 순서가 바뀌어도 다시 읽으면 같은 답이 나온다.
 */

/** 이 브라우저에서 마지막으로 로그인한 사람과, 그 뒤에 나갔는지 */
export const BROWSER_KEY = 'balancefit.login'
/** 이 탭의 화면을 쓰던 사람. 새로고침해도 남고, 나가면 지운다 */
const TAB_KEY = 'balancefit.tab-user'

interface LoginRecord {
  userId: number
  isOut: boolean
  /**
   * 이 브라우저가 로그인에 붙인 번호. 나갔다 들어오거나 사람이 바뀌면 새것이고, 나가지 않은 같은 사람이 다시 로그인하면 그대로다. 서버의
   * {@code login_id}와 다른 것이고 서버는 모른다. D-59 전의 화면이 적은 것에는 없다
   */
  no?: string
  /** 로그인한 때. 로그인 화면에 머문 탭이 전에 본 로그인인지 가린다 */
  at?: number
}

/** 쿠키의 주인을 이 브라우저가 어떻게 아는지 — 로그인해 있다 · 나간 사람이다 · 그 뒤에 다른 사람이 로그인했다 */
export type Standing = 'in' | 'out' | 'replaced'

export function standingOf(userId: number): Standing {
  const record = readRecord()
  if (record === null) return 'in'
  if (record.userId !== userId) return 'replaced'
  return record.isOut ? 'out' : 'in'
}

/** 다른 탭에서 무슨 일이 있었는지 — 없다 · 나갔다 · 다른 사람이 로그인했다 · 같은 사람이 나갔다가 다시 들어왔다 */
export type LoginChange = 'none' | 'out' | 'switched' | 'again'

/** 이 로그인을 시작한 뒤에 다른 탭에서 로그인이 바뀌었는지. 적어 둔 것이 없으면 바뀐 것을 알 수 없다 */
export function changeSince({ userId, no }: { userId: number; no: string | null }): LoginChange {
  const record = readRecord()
  if (record === null) return 'none'
  if (record.isOut) return 'out'
  if (record.userId !== userId) return 'switched'
  return no !== null && record.no !== undefined && record.no !== no ? 'again' : 'none'
}

/** 로그인해 있는 사람과, 그 로그인을 다른 것과 가르는 표. 없거나 나갔으면 null */
export function signedIn(): { userId: number; mark: string } | null {
  const record = readRecord()
  return record === null || record.isOut ? null : { userId: record.userId, mark: `${record.userId} ${record.no} ${record.at}` }
}

/** 지금 로그인의 번호. 모르면 null */
export function loginNo(): string | null {
  return readRecord()?.no ?? null
}

/** 로그인을 눌러 들어왔다. 나가지 않은 같은 사람이면 번호를 잇는다 — 다른 탭에서 하던 일이 끊기지 않게 */
export function noteLogin(userId: number): void {
  const before = standingOf(userId) === 'in' ? loginNo() : null
  writeRecord({ userId, isOut: false, no: before ?? newNo(), at: Date.now() })
}

/** 쿠키로 되살렸다. 번호가 있으면 그대로 둔다 — 새로고침은 새 로그인이 아니라서, 다시 적으면 다른 탭이 괜히 움직인다 */
export function noteRestored(userId: number): void {
  if (loginNo() === null) noteLogin(userId)
}

/** 나갔다. 그 사이 다른 사람이 로그인했으면 그 사람의 것을 지우지 않는다 */
export function noteLogout(userId: number): void {
  if (standingOf(userId) !== 'replaced') writeRecord({ ...readRecord(), userId, isOut: true })
}

/** 이 탭의 화면을 쓰던 사람. 없으면 null */
export function tabUser(): number | null {
  const stored = Number(read(tab, TAB_KEY))
  return Number.isInteger(stored) && stored > 0 ? stored : null
}

export function setTabUser(userId: number | null): void {
  write(tab, TAB_KEY, userId === null ? null : String(userId))
}

function readRecord(): LoginRecord | null {
  try {
    const stored = JSON.parse(read(browser, BROWSER_KEY) ?? 'null') as Partial<Record<keyof LoginRecord, unknown>> | null
    if (typeof stored?.userId !== 'number' || typeof stored.isOut !== 'boolean') return null
    return {
      userId: stored.userId,
      isOut: stored.isOut,
      no: typeof stored.no === 'string' ? stored.no : undefined,
      at: typeof stored.at === 'number' ? stored.at : undefined,
    }
  } catch {
    return null
  }
}

function writeRecord(record: LoginRecord): void {
  write(browser, BROWSER_KEY, JSON.stringify(record))
}

/** 겹치지만 않으면 된다. {@code crypto.randomUUID}는 https가 아닌 곳(개발 중 휴대폰)에 없다 */
const newNo = () => Math.random().toString(36).slice(2, 10)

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
