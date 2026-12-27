import type { RoutineAlternative, RoutineItem } from '../../api/types'

/** 루틴을 고치는 창 — 교체와 빼기. 한 번에 하나만 연다 */
export interface EditSheet {
  kind: 'swap' | 'remove'
  itemId: number
  /** 열 때 그 항목의 종목 */
  exerciseId: number
  /** 묻는 사이 이 종목이 됐으면 묻던 그대로다. 교체는 앞서 바꾼 것이 저장되기를 기다리는 중이면 둘 이상이다 */
  exerciseIds: number[]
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
 * 창이 묻는 항목. 이미 뺀 항목이면 없다 — 닫아 둔 창에서 보낸 빼기가 뒤늦게 저장됐을 수 있다. 묻는 사이 종목이 바뀌었으면 그것도 없는
 * 것이다. 다른 창·기기에서 바꾼 것을 못 보고 또 바꾸지 않게, 무엇을 고치는지 다시 보고 누르게 한다. 앞서 보낸 내 교체가 저장된 것은
 * 바꾸는 창이면 그대로 두고, 되돌릴 수 없는 빼기면 다시 묻는다
 */
export function itemOf(sheet: EditSheet | null, items: RoutineItem[]): RoutineItem | undefined {
  return items.find((it) => it.id === sheet?.itemId && !it.removed && sheet.exerciseIds.includes(it.exerciseId))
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

  open(
    kind: EditSheet['kind'],
    { id: itemId, exerciseId }: Pick<RoutineItem, 'id' | 'exerciseId'>,
    exerciseIds = [exerciseId],
  ): OpenedSheet {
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
    this.set({ kind, itemId, exerciseId, exerciseIds, alternatives: null, sending: false })
    return sheet
  }

  private set(sheet: EditSheet | null): void {
    this.now = sheet
    this.show(sheet)
  }
}
