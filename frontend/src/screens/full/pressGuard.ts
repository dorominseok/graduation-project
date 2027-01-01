/** 화면의 네모난 자리. {@code DOMRect}를 그대로 넣는다 */
export interface Place {
  left: number
  right: number
  top: number
  bottom: number
}

interface Press {
  scene: string | null | undefined
}

/** 자리의 뜻이 바뀐 뒤 새로 누르는 것을 받지 않는 시간. 바뀐 것을 보고 누르기에는 짧고, 바뀌기 전에 누르려던 손은 이 안에 닿는다 */
const CALM_MS = 350

/**
 * 누르는 사이 뜻이 바뀐 자리의 탭을 가린다. 아래에 뜬 카드가 나타나거나 사라지고 RIR을 적을 세트가 바뀌는 때는 사용자가 정하지
 * 않아서, 그 순간의 탭이 다른 세트에 RIR을 적거나 카드 밑의 세트를 완료할 수 있다.
 *
 * <ul>
 *   <li>누르기 시작한 자리의 뜻과 뗀 자리의 뜻이 다르면 받지 않는다. 시간과 상관없다 — 오래 눌러도 같다.</li>
 *   <li>뜻이 방금 바뀐 자리는 잠깐 새로 누르는 것을 받지 않는다. 쉬지 않고 이어 누르면 그 연타가 멎을 때까지다. 그 자리만이고 다른 곳은
 *       그대로 눌린다. 손가락이 닿은 곳과 눌린 것을 둘 다 본다 — 크롬은 손가락 가까이의 버튼으로 옮겨 누른 것으로 친다(touch
 *       adjustment).</li>
 * </ul>
 *
 * 화면을 모르는 규칙만 둔다. 뜻(scene)은 글자이고, 카드 밖은 모두 null이다. 시각은 모두 {@code performance.now()}와 같은 시계다.
 */
export class PressGuard {
  /**
   * 누르기 시작한 자리의 뜻. 방금 바뀐 자리였으면 undefined라 어디서 떼도 맞지 않는다. 손가락을 대고 있는 사이 키보드로 다른 것을 누를 수
   * 있어 둘을 따로 둔다
   */
  private presses: { finger: Press | null; key: Press | null } = { finger: null, key: null }
  private calm: { places: Place[]; scenes: string[]; until: number } = { places: [], scenes: [], until: 0 }

  /**
   * 자리의 뜻이 바뀌었다.
   *
   * @param places 카드가 새로 덮었거나 비운 자리
   * @param scenes 새로 생긴 뜻
   */
  changed(places: Place[], scenes: string[], now: number) {
    if (places.length === 0 && scenes.length === 0) return
    const left = now < this.calm.until ? this.calm : { places: [], scenes: [] }
    this.calm = { places: [...left.places, ...places], scenes: [...left.scenes, ...scenes], until: now + CALM_MS }
  }

  /** 누르기 시작했다. 키보드로 눌렀으면 자리가 없다 */
  down(scene: string | null, at: { x: number; y: number } | null, now: number) {
    const { places, scenes, until } = this.calm
    const isCalm =
      at !== null &&
      now < until &&
      ((scene !== null && scenes.includes(scene)) ||
        places.some(({ left, right, top, bottom }) => at.x >= left && at.x <= right && at.y >= top && at.y <= bottom))
    if (isCalm) this.calm = { places, scenes, until: now + CALM_MS }
    this.presses[at === null ? 'key' : 'finger'] = { scene: isCalm ? undefined : scene }
  }

  /** 누르기가 끝났는데 클릭이 되지 않았다(스크롤이 됐거나, 글자를 친 것이다) */
  cancel(isKey: boolean) {
    this.presses[isKey ? 'key' : 'finger'] = null
  }

  /** 뗀 자리의 클릭을 받을지. 짝이 되는 누르기가 없는 클릭(화면 읽기 프로그램)은 지금 보이는 뜻대로 받는다 */
  takes(scene: string | null, isKey: boolean): boolean {
    const press = this.presses[isKey ? 'key' : 'finger']
    this.cancel(isKey)
    return press === null || press.scene === scene
  }
}
