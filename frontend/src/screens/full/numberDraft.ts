/**
 * 숫자 칸에 입력하는 동안의 글자(결정 기록 D-33). 화면을 모르는 순수 함수만 둔다 — `npm test`가 Node로 바로 읽는다.
 *
 * <p>규칙 하나: 글자를 친 적이 있어야 저장한다. 칸을 누른 사이 바깥 값이 바뀔 수 있어서(앞서 보낸 저장이 실패해 71이 70으로
 * 돌아간다) "보이는 글자와 바깥 값이 다르다"만으로는 사용자가 고친 것인지 모른다 — 누르기만 하고 나갔는데 71이 다시 저장된다.
 */
export interface NumberDraft {
  text: string
  /** 이번에 누른 뒤로 글자를 쳤다 */
  typed: boolean
}

/** 12.50 → "12.5", 60 → "60". 소수 둘째 자리까지(서버 NUMERIC(6,2)와 같다) */
export function formatNumber(value: number | null): string {
  return value == null ? '' : String(Math.round(value * 100) / 100)
}

/** 칸을 눌렀을 때. 누른 동안에는 바깥 값이 바뀌어도 글자를 그대로 둔다 — 골라 둔 글자가 풀리면 "70" 뒤에 "72"가 이어 붙는다 */
export function openDraft(value: number | null): NumberDraft {
  return { text: formatNumber(value), typed: false }
}

export function typeDraft(text: string, allowDecimal: boolean): NumberDraft {
  return { text: text.replace(allowDecimal ? /[^0-9.,]/g : /\D/g, ''), typed: true }
}

/**
 * 칸에서 나갈 때 저장할 값. 저장할 것이 없으면 null — 치지 않았거나, 비웠거나, 숫자가 아니거나, 지금 값과 같다.
 *
 * @param value 나가는 지금의 바깥 값. 누를 때의 값이 아니다
 * @param commitSame 지금 값과 같아도 쳤으면 저장한다
 */
export function draftToCommit(
  draft: NumberDraft | null,
  value: number | null,
  { allowDecimal, commitSame }: { allowDecimal: boolean; commitSame: boolean },
): number | null {
  if (!draft?.typed) return null
  const text = draft.text.trim().replace(',', '.')
  const parsed = Number(text)
  if (text === '' || !Number.isFinite(parsed) || parsed < 0) return null
  const next = allowDecimal ? Math.round(parsed * 100) / 100 : Math.round(parsed)
  return next !== value || commitSame ? next : null
}
