/**
 * 루틴을 고치는 요청을 보내고, 실패하면 서버의 것을 다시 읽어 맞춘다(결정 기록 D-39). 화면·API를 모른다 — `npm test`가 Node로 바로
 * 읽는다.
 *
 * <p>실패는 "저장되지 않았다"가 아니다. 저장되고 답만 잃었을 수 있다. 그래서 다시 읽는데, 읽는 동안 새로 고치면 늦게 온 답이 새로 고친 것을
 * 되돌린다. 보낸 것이 모두 끝난 뒤에 한 번만 읽고, 읽기 시작한 뒤에 새로 보낸 것이 있으면 그 답은 버린다.
 */
export class RoutineEdits<Data> {
  private readonly load: () => Promise<Data>
  private readonly show: (data: Data) => void
  private readonly signedOut: (err: unknown) => boolean
  /** 서버가 마지막으로 준 것과, 그것을 준 요청의 번호. 다시 읽지도 못하면 이것으로 돌린다 */
  private saved: Data | undefined
  private savedBy = 0
  private sent = 0
  private waiting = 0
  /** 실패를 알았을 때까지 보낸 수. 0이면 맞춰져 있다. 그 뒤에 보낸 것이 성공하면 그 답이 서버의 지금이라 다시 읽지 않는다 */
  private failedAt = 0
  private closed = true

  /** @param signedOut 로그인이 풀린 실패인가. 곧 로그인 화면으로 가므로 다시 읽지 않는다 */
  constructor(load: () => Promise<Data>, show: (data: Data) => void, signedOut: (err: unknown) => boolean) {
    this.load = load
    this.show = show
    this.signedOut = signedOut
  }

  /** 처음 받은 것 */
  open(data: Data): void {
    this.saved = data
    this.closed = false
  }

  /** 화면을 떠났다. 다시 읽지 않고, 읽던 것도 버린다 */
  close(): void {
    this.closed = true
  }

  /** 보내고 답을 돌려준다. 같은 요청을 다시 보내지는 않는다 */
  async send(request: () => Promise<Data>): Promise<Data> {
    const id = ++this.sent
    this.waiting++
    try {
      const data = await request()
      if (id > this.savedBy) {
        this.saved = data
        this.savedBy = id
      }
      if (id > this.failedAt) this.failedAt = 0
      return data
    } catch (err) {
      if (!this.signedOut(err)) this.failedAt = this.sent
      throw err
    } finally {
      this.waiting--
      void this.catchUp()
    }
  }

  private async catchUp(): Promise<void> {
    if (this.closed || this.waiting > 0 || this.failedAt === 0) return
    const sent = this.sent
    const data = await this.load().catch(() => this.saved)
    if (this.closed || sent !== this.sent || data === undefined) return
    this.saved = data
    this.failedAt = 0
    this.show(data)
  }
}
