import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { RoutineAlternative } from '../../api/types'
import { SheetHolder } from './editSheet.ts'
import type { EditSheet } from './editSheet.ts'

const BENCH = 11
const SQUAT = 12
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
    assert.deepEqual([screen.sheet?.itemId, first()], [SQUAT, 201])
  })

  test('앞 창의 조회가 실패해도 지금 창을 닫지 않는다', () => {
    const { sheets, screen } = rig()
    const bench = sheets.open('swap', BENCH)
    sheets.open('swap', SQUAT)
    assert.equal(bench.isOpen(), false)
    bench.close()
    assert.equal(screen.sheet?.itemId, SQUAT)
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
    assert.deepEqual([screen.sheet?.kind, screen.sheet?.itemId], ['remove', SQUAT])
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
