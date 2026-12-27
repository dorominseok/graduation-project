import { useState } from 'react'
import { draftToCommit, formatNumber, openDraft, typeDraft } from './numberDraft'
import type { NumberDraft } from './numberDraft'

interface NumberFieldProps {
  value: number | null
  /** 중량처럼 소수가 있는 값. 키보드도 소수점 있는 숫자 키보드가 뜬다 */
  allowDecimal?: boolean
  /** 보이던 숫자를 그대로 다시 쳐도 부른다. 누르기만 하고 나가면 부르지 않는다 */
  commitSame?: boolean
  /** 사용자가 쳐서 바뀐 값만 넘어온다({@code commitSame}이면 다시 친 같은 값도). 비우거나 숫자가 아니면 원래 값으로 돌아간다 */
  onCommit: (value: number) => void
  className?: string
  'aria-label'?: string
}

/**
 * 세트 값 입력칸. 누르면 휴대폰의 기본 키보드가 뜬다 — 직접 만든 숫자판보다 손에 익은
 * 키보드로 그 자리에서 고치는 편이 빠르다.
 *
 * <p>입력 중에는 글자로 들고 있다가 완료나 칸 밖을 누를 때 숫자로 바꿔 저장한다. 그래야
 * "12." 같은 쓰는 도중의 값이 저장되지 않는다. 무엇을 저장할지는 {@link draftToCommit}이 정한다.
 */
export function NumberField({
  value,
  allowDecimal = false,
  commitSame = false,
  onCommit,
  className,
  ...rest
}: NumberFieldProps) {
  // 입력 중일 때만 글자를 들고 있다. 그 밖에는 바깥 값(−/+ 버튼으로 바뀐 값 포함)을 그대로 보인다
  const [draft, setDraft] = useState<NumberDraft | null>(null)

  const commit = () => {
    setDraft(null)
    const next = draftToCommit(draft, value, { allowDecimal, commitSame })
    if (next !== null) onCommit(next)
  }

  return (
    <input
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      enterKeyHint="done"
      autoComplete="off"
      className={className}
      value={draft?.text ?? formatNumber(value)}
      placeholder="–"
      onFocus={(e) => {
        setDraft(openDraft(value))
        // 누르자마자 새 값을 칠 수 있게 원래 값을 골라 둔다
        e.currentTarget.select()
      }}
      // onChange는 글자가 그대로면 오지 않는다 — 골라 둔 6 위에 6을 치면 친 줄 모른다
      onInput={(e) => setDraft(typeDraft(e.currentTarget.value, allowDecimal))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
      {...rest}
    />
  )
}
