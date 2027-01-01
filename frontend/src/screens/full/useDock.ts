import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { PressGuard } from './pressGuard'
import type { Place } from './pressGuard'

/** 카드의 위와 목록 사이의 틈 */
const GAP_PX = 24
/** 이보다 작게 움직인 것은 바뀐 것으로 보지 않는다 */
const SAME_PX = 1
/**
 * 목록 위의 머리(171px) 아래에 고치는 칸 하나와, 가장 클 때의 카드(다른 종목의 저장 실패 안내까지 207px)가 함께 보이는 높이. 작은 휴대폰에서
 * 키보드가 올라오거나 가로로 눕히면 이보다 낮다
 */
const ROOMY = '(min-height: 460px)'

const sceneOf = (target: EventTarget | null) =>
  (target instanceof Element ? target.closest<HTMLElement>('[data-press]')?.dataset.press : undefined) ?? null

/** 전과 지금의 카드가 겹치지 않는 자리 — 새로 덮었거나 비운 곳. 화면 크기가 바뀌어 옮겨진 것은 빼고 본다 */
function changedPlaces(before: DOMRect | null, after: DOMRect | null): Place[] {
  if (!before || !after) return before || after ? [(before ?? after)!] : []
  if (Math.abs(before.bottom - after.bottom) > SAME_PX || Math.abs(before.top - after.top) <= SAME_PX) return []
  const { left, right } = after
  return [{ left, right, top: Math.min(before.top, after.top), bottom: Math.max(before.top, after.top) }]
}

/**
 * 기록 화면 아래에 뜬 카드. 휴식 타이머 위에 RIR 빠른 입력과 저장 실패 안내가 붙었다 떨어져서 키가 그때그때 다르다.
 *
 * <ul>
 *   <li>화면 아래에서 카드의 위까지를 CSS에 알린다({@code --dock-h}). 알림이 그 위로 올라간다. 카드의 키만 알리면 휴대폰의
 *       홈 막대(안전 영역)만큼 카드가 올라갔을 때 알림이 카드를 덮는다.</li>
 *   <li>목록 끝의 여백을 거기에 맞춘다({@code --dock-space}). 줄일 때 목록이 밀려 내려오지 않게, 보고 있는 만큼은 남겼다가
 *       위로 올려 볼 때 거둔다.</li>
 *   <li>카드가 자라거나 키보드가 올라와 치던 칸을 덮으면 그만큼만 올린다. 그 밖에는 화면을 움직이지 않는다.</li>
 *   <li>누르는 사이 뜻이 바뀐 자리의 탭을 막는다({@link PressGuard}).</li>
 * </ul>
 */
class Dock {
  private node: HTMLElement | null = null
  private rect: DOMRect | null = null
  private scenes: string[] = []
  /** 화면 아래에서 카드의 위까지. 카드가 없으면 0 */
  private rise = 0
  private space = 0
  private readonly guard = new PressGuard()
  private readonly sizes = new ResizeObserver(() => this.measure())

  readonly attach = (node: HTMLElement | null) => {
    this.sizes.disconnect()
    this.node = node
    if (node) this.sizes.observe(node)
  }

  /** 화면에 있는 동안만 듣는다. 화면의 다른 처리보다 먼저 보려고 맨 바깥에서 듣는다 */
  listen() {
    const onDown = (e: PointerEvent) => this.guard.down(sceneOf(e.target), { x: e.clientX, y: e.clientY }, e.timeStamp)
    const onCancel = () => this.guard.cancel(false)
    const onKeyDown = (e: KeyboardEvent) => this.guard.down(sceneOf(e.target), null, e.timeStamp)
    // 스페이스는 뗄 때 클릭이 온다. 그 뒤에 지운다
    const onKeyUp = () => setTimeout(() => this.guard.cancel(true))
    const onClick = (e: MouseEvent) => {
      if (this.guard.takes(sceneOf(e.target), e.detail === 0)) return
      e.preventDefault()
      e.stopPropagation()
    }
    const onScroll = () => this.fitSpace()
    // 키보드가 올라오며 화면이 줄면 카드가 따라 올라온다
    const onResize = () => {
      this.measure()
      this.showTyping()
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('pointercancel', onCancel, true)
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('keyup', onKeyUp, true)
    document.addEventListener('click', onClick, true)
    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('pointercancel', onCancel, true)
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('keyup', onKeyUp, true)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
      for (const name of ['--dock-h', '--dock-space']) document.documentElement.style.removeProperty(name)
      this.rect = null
      this.scenes = []
      this.rise = 0
      this.space = 0
    }
  }

  /** 그릴 때마다, 그리고 카드나 화면의 크기가 바뀔 때마다 */
  measure() {
    const rect = this.node?.getBoundingClientRect() ?? null
    const scenes = [...(this.node?.querySelectorAll<HTMLElement>('[data-press]') ?? [])].map((part) => part.dataset.press ?? '')
    const isNew = (scene: string) => !this.scenes.includes(scene)
    this.guard.changed(changedPlaces(this.rect, rect), scenes.filter(isNew), performance.now())
    const rise = this.node && rect && rect.height > 0 ? (this.node.offsetParent?.clientHeight ?? 0) - this.node.offsetTop : 0
    const isSame = rise === this.rise
    this.rect = rect
    this.scenes = scenes
    this.rise = rise
    if (!isSame) document.documentElement.style.setProperty('--dock-h', `${rise}px`)
    this.fitSpace()
    if (!isSame) this.showTyping()
  }

  private fitSpace() {
    const wanted = this.rise > 0 ? this.rise + GAP_PX : 0
    if (wanted === this.space) return
    const list = document.querySelector('[data-above-dock]')
    // 지금 보고 있는 여백. 맨 위에 있으면 줄어도 움직이지 않는다
    const seen = list && list.scrollTop > 0 ? list.scrollTop + list.clientHeight - (list.scrollHeight - this.space) : 0
    this.space = Math.max(wanted, Math.min(this.space, Math.ceil(seen)))
    document.documentElement.style.setProperty('--dock-space', `${this.space}px`)
  }

  /** 치는 중인 칸이 카드에 덮였으면 올린다 */
  private showTyping() {
    const field = document.activeElement
    if (!this.rect || !(field instanceof HTMLInputElement) || !field.closest('[data-above-dock]')) return
    if (field.getBoundingClientRect().bottom > this.rect.top) field.scrollIntoView({ block: 'nearest' })
  }
}

function watchRoom(onChange: () => void) {
  const query = window.matchMedia(ROOMY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** 카드에 시간 말고 다른 것도 얹을 만큼 화면이 높은지 */
export function useHasRoom(): boolean {
  return useSyncExternalStore(watchRoom, () => window.matchMedia(ROOMY).matches)
}

/** 카드에 붙일 ref를 돌려준다. 카드 위의 목록에는 {@code data-above-dock}을 단다 */
export function useDock(): (node: HTMLElement | null) => void {
  const [dock] = useState(() => new Dock())
  useEffect(() => dock.listen(), [dock])
  useLayoutEffect(() => dock.measure())
  return dock.attach
}
