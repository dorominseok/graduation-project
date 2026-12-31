import type { WorkoutSession } from '../../api/types'
import { koreaDay, serverToday } from '../../app/today.ts'
import { acceptsRir, isRir, readRir } from './rir.ts'
import type { Draft } from './sessionDraft.ts'
import type { Board, SetRow } from './sessionPlan.ts'

/**
 * 저장된 세트에 적었지만 저장하지 못한 RIR을 브라우저에 남긴다(결정 기록 D-45). 완료한 세트의 줄은 임시 저장({@link Draft})에 넣지
 * 않아서 — 서버가 진실이다 — 따로 둔다. 화면을 떠난 뒤에 실패해도, 답이 오기 전에 새로고침해도 적은 값이 남는다.
 *
 * <p>세트 번호(`clientSetId`)로 찾으므로 다른 날·회차의 세트에 붙지 않고, 사용자마다 자리가 다르다. 보낼 때 적고 서버가 그 값을
 * 확인해 주면 지운다. 저절로 다시 보내지 않는다 — 그 사이 다른 기기에서 고쳤을 수 있다. 임시 저장처럼 적은 다음 날까지 둔다.
 */
interface Kept {
  value: number | null
  savedOn: string
}

const PREFIX = 'session-rir:'
const DAY_MS = 24 * 60 * 60 * 1000

function readKept(key: string): Record<string, Kept> {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? '{}') as unknown
    if (typeof stored !== 'object' || stored === null) return {}
    const oldest = koreaDay(Date.now() - DAY_MS)
    const isKept = (it: Partial<Kept> | null) =>
      (it?.value === null || isRir(it?.value)) && typeof it.savedOn === 'string' && it.savedOn >= oldest
    return Object.fromEntries(Object.entries(stored as Record<string, Kept>).filter(([, it]) => isKept(it)))
  } catch {
    return {}
  }
}

/** 고쳐 쓴다. 지난 것은 이참에 지운다(다른 사용자의 것도). 저장 공간이 막혔으면 화면에만 남는다 */
function writeKept(userId: number, change: (kept: Record<string, Kept>) => void) {
  try {
    const own = `${PREFIX}${userId}`
    const kept = readKept(own)
    change(kept)
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
    for (const key of keys.filter((it) => it?.startsWith(PREFIX)) as string[]) {
      if (key === own ? Object.keys(kept).length === 0 : Object.keys(readKept(key)).length === 0) localStorage.removeItem(key)
    }
    if (Object.keys(kept).length > 0) localStorage.setItem(own, JSON.stringify(kept))
  } catch {
    // 막힌 저장소. 이 화면에 있는 동안은 줄에 남아 있다
  }
}

/** 그 사용자가 저장하지 못한 RIR. 세트 번호 → 적으려던 값(null이면 지우려던 것) */
export function keptRirs(userId: number): Map<string, number | null> {
  return new Map(Object.entries(readKept(`${PREFIX}${userId}`)).map(([id, { value }]) => [id, value]))
}

export function keepRir(userId: number, clientSetId: string, value: number | null) {
  writeKept(userId, (kept) => {
    kept[clientSetId] = { value, savedOn: serverToday() }
  })
}

/** 저장됐거나, 사용자가 그만뒀거나, 세트를 지웠다 */
export function dropRirs(userId: number, clientSetIds: string[]) {
  if (clientSetIds.length === 0) return
  writeKept(userId, (kept) => {
    for (const id of clientSetIds) delete kept[id]
  })
}

/**
 * 체크 전의 줄로 임시 저장에 남아 있는데 서버에는 이미 있는 세트에서, 적어 둔 RIR. 완료 체크의 답을 잃은 뒤 RIR을 고치고 나간 것이다.
 * 줄은 서버의 것으로 바뀌지만 적은 값까지 말없이 사라지지 않게 한다
 */
export function leftRirs(session: WorkoutSession, draft: Draft | null): Map<string, number> {
  const cards = [...(draft?.cards ?? []), ...(draft?.parked ?? [])].filter(acceptsRir)
  const rows = new Map(cards.flatMap((card) => card.rows).map((row) => [row.clientSetId, row]))
  const saved = session.exercises.flatMap((group) => group.sets)
  return new Map(
    saved.flatMap((set) => {
      const left = rows.get(set.clientSetId)?.manualRir ?? null
      return left !== null && left !== (set.manualRir ?? null) ? [[set.clientSetId, left] as const] : []
    }),
  )
}

/**
 * 연 카드에 저장하지 못한 RIR을 얹는다. 서버가 그 값을 확인해 주는 세트는 저장된 것이라 얹지 않고 {@code saved}로 돌려준다. RIR을
 * 모르는 이전 서버에서는 지우려던 것을 얹지 않는다 — 거기에는 지울 것이 없다. 새 서버가 되면 다시 보게 남겨는 둔다
 */
export function withUnsaved(board: Board, session: WorkoutSession, kept: Map<string, number | null>): { board: Board; saved: string[] } {
  if (kept.size === 0) return { board, saved: [] }
  const answers = new Map(
    session.exercises.flatMap((group) =>
      group.sets.map((set) => [set.clientSetId, readRir({ measureType: group.measureType, round: group.round ?? 1 }, set)] as const),
    ),
  )
  const isSaved = (id: string) => {
    const rir = answers.get(id)
    return rir?.state === 'known' && rir.manualRir === kept.get(id)
  }
  const mark = (row: SetRow): SetRow => {
    const value = kept.get(row.clientSetId)
    if (row.savedId === null || value === undefined || isSaved(row.clientSetId)) return row
    const state = answers.get(row.clientSetId)?.state
    return state === 'absent' && value === null ? row : { ...row, unsavedRir: { value, isUnknown: state === 'unreadable' } }
  }
  return {
    board: { ...board, cards: board.cards.map((card) => ({ ...card, rows: card.rows.map(mark) })) },
    saved: [...kept.keys()].filter(isSaved),
  }
}

/** RIR을 저장하지 못하는 서버라고 알린 사용자. 세트마다 되풀이하지 않는다 */
let toldTo: number | null = null

/** 이 사용자에게 처음 알리는 것인지. 그 사이 저장된 적이 있으면 다시 알린다 */
export function isFirstUnsupported(userId: number): boolean {
  const isFirst = toldTo !== userId
  toldTo = userId
  return isFirst
}

export function rirSupported() {
  toldTo = null
}
