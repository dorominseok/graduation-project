import { atMost } from './cookieTurn.ts'
import { isUnsure } from './errors.ts'
import type { Login } from './login.ts'

/**
 * 로그인마다 아직 끝나지 않은 저장. 로그아웃은 이것이 끝나기를 잠깐 기다리고, 로그인이 끝날 때 무엇이 남았는지 사용자에게 알린다(결정 기록
 * D-54). 요청을 보내는 곳(`client.ts`)에서 모두 세므로 화면마다 등록하지 않는다.
 */

/** 저장하지 못한 것이 남았는지 — 없다 · 저장됐는지 모른다 · 저장되지 않았다. 뒤가 더 나쁘다 */
export type Unsaved = 'none' | 'unsure' | 'unsaved'
const ORDER: Unsaved[] = ['none', 'unsure', 'unsaved']
const worst = (all: Unsaved[]) => ORDER[Math.max(0, ...all.map((it) => ORDER.indexOf(it)))]

/** 보낸 요청이 어디까지 갔는지 */
export interface Sending {
  /** 서버에 보냈고 답은 모른다 */
  isWithServer: boolean
}

interface Saves {
  pending: Map<Sending, Promise<unknown>>
  /** {@link finishSaves}를 부른 뒤에 실패한 것 가운데 가장 나쁜 것 */
  failed: Unsaved
}

const all = new WeakMap<Login, Saves>()

function savesOf(login: Login): Saves {
  const saves = all.get(login) ?? { pending: new Map(), failed: 'none' }
  all.set(login, saves)
  return saves
}

export function trackSave(login: Login, sending: Sending, work: Promise<unknown>): void {
  const saves = savesOf(login)
  saves.pending.set(sending, work)
  work
    .catch((err: unknown) => {
      saves.failed = worst([saves.failed, isUnsure(err) ? 'unsure' : 'unsaved'])
    })
    .finally(() => saves.pending.delete(sending))
}

/** 아직 끝나지 않은 저장이 지금 끊기면 어떻게 되는지 */
export function pendingSaves(login: Login): Unsaved {
  return worst([...savesOf(login).pending.keys()].map(({ isWithServer }) => (isWithServer ? 'unsure' : 'unsaved')))
}

/**
 * 밀린 저장이 끝나기를 기다린다. 줄 세운 것은 앞의 것이 끝난 바로 뒤에 나가므로 그것까지 본다. 밀린 것이 없으면 바로 끝나고,
 * {@code limitMs}를 넘으면 그만 기다린다.
 */
export async function finishSaves(login: Login, limitMs: number): Promise<void> {
  const saves = savesOf(login)
  // 그 전에 실패한 것은 그때 화면이 알렸다
  saves.failed = 'none'
  const until = Date.now() + limitMs
  while (saves.pending.size > 0 && Date.now() < until) {
    await atMost(until - Date.now(), Promise.allSettled(saves.pending.values()))
    await new Promise((resolve) => setTimeout(resolve))
  }
}

/** {@link finishSaves}를 부른 뒤로 실패했거나 아직 끝나지 않은 저장이 있는지 */
export function unfinishedSaves(login: Login): Unsaved {
  return worst([savesOf(login).failed, pendingSaves(login)])
}
