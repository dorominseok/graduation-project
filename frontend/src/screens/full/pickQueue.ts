/**
 * 연달아 고른 종목을 고른 순서대로 카드에 넣는다(결정 기록 D-40). 화면·API를 모른다 — `npm test`가 Node로 바로 읽는다.
 *
 * <p>카드에 채울 직전 기록을 읽는 시간이 종목마다 달라서, 앞의 것이 끝난 뒤 다음 것을 넣는다. 기다리는 사이 다른 날로 옮길 수 있으므로
 * 어느 화면에서 골랐는지는 고르는 순간에 적는다. 차례가 왔을 때 적으면 옮긴 날을 고른 날로 안다.
 */

/** 지금 보이는 화면 */
export interface PickScreen {
  /** 날을 옮길 때마다 바뀐다. 화면을 떠났으면 null */
  visit: object | null
  /** 보이는 카드의 기록. 기록을 열지 못했으면 null */
  recordId: number | null
}

/**
 * 고른 화면이 그대로인지. 같은 기록이 보이면 그대로다 — 옮기려다 실패해 그 기록이 남아 있거나, 다른 날에 들렀다 돌아왔어도. 기록 없이
 * 골랐으면 옮긴 적이 없을 때만이다.
 */
function isSame(picked: PickScreen, now: PickScreen): boolean {
  if (now.visit === null) return false
  return picked.recordId === null ? picked.visit === now.visit : picked.recordId === now.recordId
}

export class PickQueue {
  private tail: Promise<void> = Promise.resolve()

  /**
   * 고른 종목 하나를 줄 세운다. 하나가 실패해도 다음 것은 넣는다.
   *
   * @param screen 지금 보이는 화면을 읽는다
   * @param load 카드에 채울 것을 읽는다. 차례가 왔을 때 화면이 바뀌었으면 부르지 않는다
   * @param put 카드에 넣는다. 읽는 사이 화면이 바뀌었으면 부르지 않는다
   */
  add<T>(screen: () => PickScreen, load: () => Promise<T>, put: (loaded: T) => void): Promise<void> {
    const picked = screen()
    this.tail = this.tail
      .then(async () => {
        if (!isSame(picked, screen())) return
        const loaded = await load()
        if (isSame(picked, screen())) put(loaded)
      })
      .catch((err: unknown) => console.error('종목 추가 실패', err))
    return this.tail
  }
}
