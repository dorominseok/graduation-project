/**
 * 저장된 세트의 수정을 세트마다 한 줄로 세워 보낸다(결정 기록 D-33). 화면·API를 모른다 — `npm test`가 Node로 바로 읽는다.
 *
 * <p>화면은 답을 기다리지 않고 먼저 바뀐다. 그래서 화면의 값은 저장된 값이 아닐 수 있다 — 되돌릴 때는 "고치기 전 화면 값"이 아니라
 * 서버가 마지막으로 확인해 준 값으로 돌린다. 70 → 71 → 72를 잇달아 적고 둘 다 실패했는데 71로 돌아가면 저장된 적 없는 값이
 * 저장된 것처럼 보인다.
 */
export interface Edit<Values extends object> {
  /** 고치기 전 화면 값. 밀린 수정이 없으면 곧 서버 값이다 */
  before: Values
  change: Partial<Values>
  /** 보내고, 서버에 저장된 값을 돌려받는다. 답에 없는 칸은 모르는 것이라 {@code undefined}로도 넣지 않는다 */
  save: () => Promise<Values>
  /** 서버 값을 다시 읽는다. 지워졌으면 null */
  reload: () => Promise<Values | null>
  /** 화면을 이 값으로 바꾼다 */
  show: (values: Partial<Values>) => void
  fail: (err: unknown) => void
  /** 서버가 받았는지 알 수 없는 실패인지(응답을 못 받았거나 서버 오류) */
  isUnsure: (err: unknown) => boolean
  /** 답은 왔지만 고치려던 대로 저장되지 않았는지. 그러면 화면을 서버 값으로 맞춘다 */
  isMissed?: (saved: Values) => boolean
  /** 고친 것이 저장되지 않았거나, 저장됐는지 모른다. 뒤에 다시 고친 칸은 빠져 있다 */
  lost?: (change: Partial<Values>, isUnknown: boolean) => void
  /** 서버 값을 알게 됐다 — 저장한 답이나 다시 읽은 것. 뒤에 다시 고친 칸은 빠져 있다 */
  known?: (values: Partial<Values>) => void
}

interface Line<Values extends object> {
  /** 서버가 마지막으로 확인해 준 값 */
  saved: Values
  /** 칸마다 마지막으로 고친 수정의 번호. 앞 수정이 실패해도 뒤에 다시 고친 칸은 건드리지 않는다 */
  last: Map<keyof Values, number>
  newest: number
  /** 저장됐는지 모르는 수정이 있었다. {@code saved}를 믿을 수 없다 */
  unsure: boolean
  tail: Promise<void>
}

export class EditQueue<Values extends object> {
  private readonly lines = new Map<string, Line<Values>>()
  private readonly others = new Set<Promise<unknown>>()
  private count = 0

  push(key: string, edit: Edit<Values>): Promise<void> {
    const line: Line<Values> = this.lines.get(key) ?? {
      saved: edit.before,
      last: new Map(),
      newest: 0,
      unsure: false,
      tail: Promise.resolve(),
    }
    this.lines.set(key, line)
    const id = ++this.count
    line.newest = id
    for (const field of fieldsIn(edit.change)) line.last.set(field, id)
    // 줄이 끊기지 않게 뜻밖의 오류도 여기서 받는다
    const tail = line.tail
      .then(() => this.send(line, id, edit))
      .catch((err: unknown) => console.error('세트 수정 실패', err))
      .then(() => {
        if (line.tail === tail) this.lines.delete(key)
      })
    line.tail = tail
    return tail
  }

  /** 그 세트의 밀린 수정이 끝날 때까지 */
  settled(key: string): Promise<void> {
    return this.lines.get(key)?.tail ?? Promise.resolve()
  }

  /** 줄 세우지 않는 요청(세트 저장·삭제)도 {@link idle}이 기다리게 한다 */
  track<T>(request: Promise<T>): Promise<T> {
    this.others.add(request)
    const done = () => this.others.delete(request)
    request.then(done, done)
    return request
  }

  /** 보낸 것이 모두 끝날 때까지. 신호가 나빠도 화면이 멈추지 않게 {@code limitMs}까지만 기다린다. 없으면 끝까지 */
  async idle(limitMs?: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined
    let over = false
    const limit = new Promise<void>((resolve) => {
      if (limitMs === undefined) return
      timer = setTimeout(() => {
        over = true
        resolve()
      }, limitMs)
    })
    while (!over && this.lines.size + this.others.size > 0) {
      await Promise.race([Promise.allSettled([...[...this.lines.values()].map((line) => line.tail), ...this.others]), limit])
      // 세트를 저장하는 사이 고친 값은 저장이 끝난 바로 뒤에 이어서 나간다. 그것까지 보고 끝낸다
      await new Promise((resolve) => setTimeout(resolve))
    }
    clearTimeout(timer)
  }

  private async send(line: Line<Values>, id: number, edit: Edit<Values>): Promise<void> {
    /** 이 수정 뒤로 다시 고치지 않은 칸만 */
    const untouched = (values: Partial<Values>): Partial<Values> =>
      Object.fromEntries(
        fieldsIn(values)
          .filter((field) => (line.last.get(field) ?? 0) <= id)
          .map((field) => [field, values[field]]),
      ) as Partial<Values>

    try {
      const answer = await edit.save()
      line.saved = { ...line.saved, ...answer }
      const isMissed = edit.isMissed?.(answer) ?? false
      // 앞에 저장됐는지 모르던 수정이 있었으면, 되돌려 놓은 칸이 실은 저장돼 있을 수 있다
      if (line.unsure || isMissed) edit.show(untouched(line.saved))
      line.unsure = false
      if (isMissed) edit.lost?.(untouched(edit.change), false)
      edit.known?.(untouched(answer))
      return
    } catch (err) {
      const back = fieldsIn(edit.change).map((field) => [field, line.saved[field]])
      edit.show(untouched(Object.fromEntries(back) as Partial<Values>))
      line.unsure ||= edit.isUnsure(err)
      edit.lost?.(untouched(edit.change), edit.isUnsure(err))
      edit.fail(err)
    }
    // 뒤에 수정이 더 있으면 그 답이 서버 값을 알려 준다. 마지막이면 직접 읽어 맞춘다
    if (!line.unsure || line.newest !== id) return
    try {
      const server = await edit.reload()
      if (server === null) return
      line.saved = { ...line.saved, ...server }
      line.unsure = false
      edit.show(untouched(server))
      edit.known?.(untouched(server))
    } catch {
      // 다시 읽지도 못했다. 마지막으로 확인한 값을 보이고, 다음에 열 때 서버 값을 읽는다
    }
  }
}

function fieldsIn<Values extends object>(values: Partial<Values>): (keyof Values)[] {
  return Object.keys(values) as (keyof Values)[]
}
