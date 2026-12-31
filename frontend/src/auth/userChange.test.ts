import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { MeResponse } from '../api/types.ts'
import { withChange } from './userChange.ts'

const user: MeResponse = {
  userId: 7, email: 'a@example.com', nickname: '하나', loginMethods: { password: true, google: false }, createdAt: '2026-11-01T00:00:00Z',
  bodyWeightKg: 70, rirQuickInput: true, rirLastReference: false,
}

test('고친 칸만 바꾼다. 늦게 온 체중의 답이 그 사이 바꾼 설정을 되돌리지 않는다', () => {
  const afterSetting = withChange(user, { userId: 7, rirQuickInput: false })
  assert.deepEqual(afterSetting, { ...user, rirQuickInput: false })
  assert.deepEqual(withChange(afterSetting, { userId: 7, bodyWeightKg: 71 }), { ...user, rirQuickInput: false, bodyWeightKg: 71 })
})

test('다른 계정으로 들어왔거나 로그아웃했으면 앞 계정의 답을 버린다', () => {
  const other = { ...user, userId: 8, rirQuickInput: true }
  assert.equal(withChange(other, { userId: 7, rirQuickInput: false }), other)
  assert.equal(withChange(null, { userId: 7, rirQuickInput: false }), null)
})
