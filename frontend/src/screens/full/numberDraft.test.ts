import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { draftToCommit, formatNumber, openDraft, typeDraft } from './numberDraft.ts'
import type { NumberDraft } from './numberDraft.ts'

/** 칸 하나. 바깥 값({@code value})은 입력 중에도 바뀔 수 있다 */
function field(value: number | null, { allowDecimal = true, commitSame = false } = {}) {
  let draft: NumberDraft | null = null
  const sent: number[] = []
  return {
    sent,
    focus: () => (draft = openDraft(value)),
    /** 한 글자씩 — 고른 글자를 지우고 새로 친다 */
    type: (text: string) => {
      for (let i = 1; i <= text.length; i++) draft = typeDraft(text.slice(0, i), allowDecimal)
      if (text === '') draft = typeDraft('', allowDecimal)
    },
    /** 저장 실패로 되돌아가거나 버튼·서버로 바뀐 값 */
    outside: (next: number | null) => (value = next),
    blur: () => {
      const next = draftToCommit(draft, value, { allowDecimal, commitSame })
      draft = null
      if (next === null) return
      sent.push(next)
      value = next
    },
    shown: () => draft?.text ?? formatNumber(value),
  }
}

describe('누르기만 하고 나갈 때', () => {
  for (const commitSame of [false, true]) {
    test(`저장하지 않는다 (commitSame ${commitSame})`, () => {
      const input = field(70, { commitSame })
      input.focus()
      input.blur()
      assert.deepEqual(input.sent, [])
    })

    test(`누른 사이 저장이 실패해 71이 70으로 돌아가도 71을 다시 보내지 않는다 (commitSame ${commitSame})`, () => {
      const input = field(70, { commitSame })
      input.focus()
      input.type('71')
      input.blur()
      input.focus()
      input.outside(70)
      assert.equal(input.shown(), '71')
      input.blur()
      assert.deepEqual(input.sent, [71])
      assert.equal(input.shown(), '70')
    })
  }

  test('무게·횟수 칸도 같다', () => {
    for (const [start, tried, allowDecimal] of [[20, 22.5, true], [10, 11, false]] as const) {
      const input = field(tried, { allowDecimal })
      input.focus()
      input.outside(start)
      input.blur()
      assert.deepEqual(input.sent, [])
    }
  })

  test('비어 있던 칸이 누른 사이 채워져도', () => {
    const input = field(null)
    input.focus()
    input.outside(70)
    input.blur()
    assert.deepEqual(input.sent, [])
    assert.equal(input.shown(), '70')
  })
})

describe('글자를 쳤을 때', () => {
  test('바뀐 값을 한 번 보낸다', () => {
    const input = field(70)
    input.focus()
    input.type('72.5')
    input.blur()
    input.blur()
    assert.deepEqual(input.sent, [72.5])
  })

  test('치는 사이 바깥 값이 바뀌어도 친 값을 보낸다', () => {
    const input = field(71)
    input.focus()
    input.type('72')
    input.outside(70)
    input.blur()
    assert.deepEqual(input.sent, [72])
  })

  test('실패해 되돌아간 값을 똑같이 다시 치면 보낸다', () => {
    const input = field(71)
    input.focus()
    input.outside(70)
    input.type('71')
    input.blur()
    assert.deepEqual(input.sent, [71])
  })

  test('지금 값과 같은 숫자는 commitSame일 때만', () => {
    for (const [commitSame, sent] of [[false, []], [true, [70]]] as const) {
      const input = field(70, { commitSame })
      input.focus()
      input.type('70')
      input.blur()
      assert.deepEqual(input.sent, sent)
    }
  })

  test('비우거나 숫자가 아니면 원래 값으로', () => {
    for (const text of ['', '.', '1.2.3', 'abc']) {
      const input = field(70, { commitSame: true })
      input.focus()
      input.type(text)
      input.blur()
      assert.deepEqual(input.sent, [], text)
      assert.equal(input.shown(), '70')
    }
  })

  test('소수는 둘째 자리까지, 쉼표도 소수점으로. 정수 칸은 숫자만', () => {
    const cases = [[true, '72,5', 72.5], [true, '72.456', 72.46], [false, '12.5', 125], [false, '8회', 8]] as const
    for (const [allowDecimal, text, expected] of cases) {
      const input = field(1, { allowDecimal })
      input.focus()
      input.type(text)
      input.blur()
      assert.deepEqual(input.sent, [expected])
    }
  })

  test('다시 누르면 앞서 친 것은 잊는다', () => {
    const input = field(70)
    input.focus()
    input.type('71')
    input.blur()
    input.focus()
    input.outside(70)
    input.blur()
    input.focus()
    input.blur()
    assert.deepEqual(input.sent, [71])
  })
})
