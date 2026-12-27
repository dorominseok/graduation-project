import type { RoutineAlternative } from '../../api/types'

/** 루틴을 고치는 창 — 교체와 빼기. 한 번에 하나만 연다 */
export interface EditSheet {
  kind: 'swap' | 'remove'
  itemId: number
  /** 교체 후보. 아직 못 받았으면 null */
  alternatives: RoutineAlternative[] | null
  /** 보내고 저장됐는지 기다리는 중 */
  sending: boolean
}

/** 연 창 하나. 닫았거나 다른 창을 열었으면 무엇을 해도 지금 창을 건드리지 않는다 */
export interface OpenedSheet {
  isOpen: () => boolean
  change: (change: Partial<EditSheet>) => void
  close: () => void
}

/**
 * 열린 창을 들고 있는다(결정 기록 D-41). 화면을 모른다 — `npm test`가 Node로 바로 읽는다.
 *
 * <p>후보 조회와 저장은 창을 닫거나 바꾼 뒤에도 끝난다. 종목이 아니라 연 창으로 가른다 — 같은 종목을 다시 열어도 앞 창에서 부른 답은 새 창에
 * 닿지 않는다.
 */
export class SheetHolder {
  private readonly show: (sheet: EditSheet | null) => void
  private now: EditSheet | null = null
  private current: OpenedSheet | null = null

  constructor(show: (sheet: EditSheet | null) => void) {
    this.show = show
  }

  /** 지금 열린 창 */
  get opened(): OpenedSheet | null {
    return this.current
  }

  open(kind: EditSheet['kind'], itemId: number): OpenedSheet {
    const sheet: OpenedSheet = {
      isOpen: () => this.current === sheet,
      change: (change) => {
        if (this.current === sheet && this.now) this.set({ ...this.now, ...change })
      },
      close: () => {
        if (this.current !== sheet) return
        this.current = null
        this.set(null)
      },
    }
    this.current = sheet
    this.set({ kind, itemId, alternatives: null, sending: false })
    return sheet
  }

  private set(sheet: EditSheet | null): void {
    this.now = sheet
    this.show(sheet)
  }
}
