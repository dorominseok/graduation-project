import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { RoutineAlternative, RoutineItem } from '../../api/types'
import { itemOf, SheetHolder } from './editSheet.ts'
import type { EditSheet } from './editSheet.ts'

const BENCH = { id: 11, exerciseId: 100 }
const SQUAT = { id: 12, exerciseId: 200 }
const list = (exerciseId: number) => [{ exerciseId } as RoutineAlternative]

function rig() {
  const screen: { sheet: EditSheet | null } = { sheet: null }
  const sheets = new SheetHolder((sheet) => void (screen.sheet = sheet))
  return { sheets, screen, first: () => screen.sheet?.alternatives?.[0].exerciseId }
}

describe('고치는 창', () => {
  test('앞 창의 후보가 늦게 와도 지금 창에 들어오지 않는다', () => {
    const { sheets, screen, first } = rig()
    const bench = sheets.open('swap', BENCH)
    const squat = sheets.open('swap', SQUAT)
    assert.equal(screen.sheet?.alternatives, null)
    squat.change({ alternatives: list(201) })
    bench.change({ alternatives: list(101) })
    assert.deepEqual([screen.sheet?.itemId, first()], [SQUAT.id, 201])
  })

  test('앞 창의 조회가 실패해도 지금 창을 닫지 않는다', () => {
    const { sheets, screen } = rig()
    const bench = sheets.open('swap', BENCH)
    sheets.open('swap', SQUAT)
    assert.equal(bench.isOpen(), false)
    bench.close()
    assert.equal(screen.sheet?.itemId, SQUAT.id)
  })

  test('같은 종목을 닫았다 다시 열면 앞에서 부른 것과 다른 창이다', () => {
    const { sheets, screen, first } = rig()
    const before = sheets.open('swap', BENCH)
    before.close()
    const after = sheets.open('swap', BENCH)
    before.change({ alternatives: list(101) })
    assert.equal(screen.sheet?.alternatives, null)
    after.change({ alternatives: list(102) })
    before.close()
    assert.equal(first(), 102)
  })

  test('보내는 중에 다른 창을 열면, 앞의 것이 저장돼도 지금 창은 그대로다', () => {
    const { sheets, screen } = rig()
    const bench = sheets.open('remove', BENCH)
    bench.change({ sending: true })
    sheets.open('remove', SQUAT)
    assert.equal(screen.sheet?.sending, false)
    bench.change({ sending: false })
    bench.close()
    assert.deepEqual([screen.sheet?.kind, screen.sheet?.itemId], ['remove', SQUAT.id])
  })

  test('닫은 뒤에는 무엇이 와도 열리지 않는다', () => {
    const { sheets, screen } = rig()
    const bench = sheets.open('swap', BENCH)
    sheets.opened?.close()
    bench.change({ alternatives: list(101) })
    assert.equal(screen.sheet, null)
    assert.equal(sheets.opened, null)
  })
})

describe('창이 묻는 항목', () => {
  const item = ({ id, exerciseId }: { id: number; exerciseId: number }, removed = false) => ({ id, exerciseId, removed }) as RoutineItem
  const askIn = (kind: EditSheet['kind'], items: RoutineItem[], exerciseIds?: number[]) => {
    const { sheets, screen } = rig()
    sheets.open(kind, BENCH, exerciseIds)
    return itemOf(screen.sheet, items)?.exerciseId
  }

  test('묻는 사이 종목이 바뀌었으면 묻지 않는다. 앞서 보낸 내 교체가 저장된 것이면 교체 창은 그대로다', () => {
    const swapped = [item({ ...BENCH, exerciseId: 101 }), item(SQUAT)]
    assert.equal(askIn('remove', swapped), undefined)
    assert.equal(askIn('swap', swapped), undefined)
    assert.equal(askIn('swap', swapped, [100, 101]), 101)
    assert.equal(askIn('swap', [item(BENCH), item(SQUAT)], [100, 101]), 100)
    assert.equal(askIn('remove', [item(BENCH), item({ ...SQUAT, exerciseId: 201 })]), 100)
  })

  test('이미 뺀 항목이나 없는 항목은 묻지 않는다', () => {
    for (const kind of ['swap', 'remove'] as const) {
      assert.equal(askIn(kind, [item(BENCH, true), item(SQUAT)]), undefined)
      assert.equal(askIn(kind, [item(SQUAT)]), undefined)
    }
    assert.equal(itemOf(null, [item(BENCH)]), undefined)
  })
})
