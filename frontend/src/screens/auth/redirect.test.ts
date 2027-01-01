import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cameFromInvite, redirectTarget } from './redirect.ts'

const A = 1
const B = 2
const seen = (pathname: string, userId: number | null, search = '') => ({ from: { pathname, search }, userId })

test('보던 사람은 보던 곳으로 돌아간다. 주소의 조건까지 그대로다', () => {
  assert.equal(redirectTarget(seen('/session/12', A, '?tab=sets'), A), '/session/12?tab=sets')
})

test('다른 사람은 앞 사람이 보던 곳이 아니라 홈으로 간다', () => {
  assert.equal(redirectTarget(seen('/session/12', A), B), '/')
  assert.equal(redirectTarget(seen('/group/3/members/9/days/2027-01-01', A), B), '/')
})

test('누가 보던 것인지 모르면 간다 — 링크를 눌러 처음 들어왔다', () => {
  assert.equal(redirectTarget(seen('/analysis', null), B), '/analysis')
})

test('그룹 초대는 누가 로그인해도 참여 화면으로 간다', () => {
  assert.equal(redirectTarget(seen('/join/abc', A), B), '/join/abc')
  assert.ok(cameFromInvite(seen('/join/abc', A)))
  assert.ok(!cameFromInvite(seen('/session/12', A)))
})

test('스스로 나갔거나 바로 열었으면 홈이다', () => {
  for (const state of [null, undefined, {}]) {
    assert.equal(redirectTarget(state, A), '/')
    assert.ok(!cameFromInvite(state))
  }
})
