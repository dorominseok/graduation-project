import assert from 'node:assert/strict'
import { test } from 'node:test'
import { adjusted, dismissed, expired, finished, restOf, restoreRest, skipped, started, unlinked } from './restState.ts'
import type { Rest, RestChange, RestState } from './restState.ts'

const A = 7
const B = 8
const NONE: RestState = { running: null, ended: null }

/** 벤치프레스 3세트를 마치고 4세트를 앞둔 휴식. 두 사람의 종목·세트 번호가 같아도 부른 세트의 서버 번호는 다르다 */
const restOfUser = (userId: number, change: Partial<Rest> = {}): Rest => ({
  endsAt: 90_000,
  total: 90,
  userId,
  origin: { path: '/session?exercise=5', exerciseName: '바벨 벤치프레스', setNumber: 4 },
  doneSetId: userId * 100,
  ...change,
})

/** 앱에서처럼 바꾼다 — 바꾸는 것은 그때 로그인해 있는 사람과 함께 적용되고, 화면은 그 사람에게 보이는 것만 받는다 */
function app(signedIn: number | null, state = NONE) {
  return {
    signIn: (userId: number | null) => {
      signedIn = userId
    },
    change: (apply: RestChange) => {
      state = apply(state, signedIn)
    },
    start: (rest: Rest) => {
      state = started(state, rest, signedIn)
    },
    finish: (rest: Rest) => {
      state = finished(state, rest, signedIn)
    },
    seen: () => restOf(state, signedIn),
  }
}

test('끝난 휴식도 시작한 사람에게만 보인다. 로그아웃하거나 다른 계정으로 들어가면 없다', () => {
  const rest = restOfUser(A)
  const it = app(A)
  it.start(rest)
  it.finish(rest)
  assert.deepEqual(it.seen(), { running: null, ended: rest })
  it.signIn(null)
  assert.deepEqual(it.seen(), NONE)
  it.signIn(B)
  assert.deepEqual(it.seen(), NONE)
})

test('돌고 있는 휴식도 그렇다', () => {
  const rest = restOfUser(A)
  const it = app(A)
  it.start(rest)
  assert.deepEqual(it.seen(), { running: rest, ended: null })
  it.signIn(null)
  assert.deepEqual(it.seen(), NONE)
  it.signIn(B)
  assert.deepEqual(it.seen(), NONE)
})

test('같은 사람이 돌아오면 돌던 것도, 방금 끝난 것도 이어진다', () => {
  const rest = restOfUser(A)
  const it = app(A)
  it.start(rest)
  it.signIn(null)
  it.signIn(A)
  assert.equal(it.seen().running, rest)
  it.finish(rest)
  it.signIn(null)
  it.signIn(A)
  assert.equal(it.seen().ended, rest)
})

test('로그아웃한 사이나 다른 계정이 쓰는 사이에 끝났으면 돌아와도 휴식 끝을 보이지 않는다', () => {
  for (const other of [null, B]) {
    const rest = restOfUser(A)
    const it = app(A)
    it.start(rest)
    it.signIn(other)
    it.finish(rest)
    assert.deepEqual(it.seen(), NONE)
    it.signIn(A)
    assert.deepEqual(it.seen(), NONE)
  }
})

test('완료의 답이 다른 계정으로 바뀐 뒤에 오면 쉬지 않는다. 지금 사람의 휴식과 휴식 끝은 그대로다', () => {
  const [late, rest] = [restOfUser(A), restOfUser(B)]
  const it = app(B)
  it.start(late)
  assert.deepEqual(it.seen(), NONE)
  it.start(rest)
  it.start(late)
  assert.deepEqual(it.seen(), { running: rest, ended: null })
  it.finish(rest)
  it.start(late)
  assert.deepEqual(it.seen(), { running: null, ended: rest })
  it.signIn(A)
  assert.deepEqual(it.seen(), NONE)
})

test('로그아웃만 한 사이에 온 답은 시작해 두고 돌아온 그 사람에게만 보인다', () => {
  const rest = restOfUser(A)
  const it = app(null)
  it.start(rest)
  assert.deepEqual(it.seen(), NONE)
  it.signIn(B)
  assert.deepEqual(it.seen(), NONE)
  it.signIn(A)
  assert.equal(it.seen().running, rest)
})

test('앞 사람이 부른 것은 지금 사람의 휴식을 닫거나 건너뛰거나 늘리거나 세트와 떼어 놓지 않는다', () => {
  const rest = restOfUser(B)
  const it = app(B)
  it.start(rest)
  it.change((state) => unlinked(state, A))
  it.change((state) => adjusted(state, A, 0, 30))
  it.change((state) => skipped(state, A))
  assert.equal(it.seen().running, rest)
  it.finish(rest)
  it.change((state) => dismissed(state, A))
  assert.equal(it.seen().ended, rest)
  it.change((state) => dismissed(state, B))
  assert.deepEqual(it.seen(), NONE)
})

test('로그인하지 않았으면 누구의 것도 아니다. 사용자를 모르는 값도 보이지 않는다', () => {
  const rest = restOfUser(A, { userId: null })
  assert.deepEqual(restOf({ running: rest, ended: null }, null), NONE)
  assert.deepEqual(restOf({ running: null, ended: rest }, null), NONE)
  assert.deepEqual(restOf({ running: rest, ended: rest }, A), NONE)
})

test('종목과 세트 번호가 같아도 RIR을 적을 세트는 지금 사람의 것이다', () => {
  const [first, rest] = [restOfUser(A), restOfUser(B)]
  const it = app(A)
  it.start(first)
  it.finish(first)
  it.signIn(B)
  it.start(rest)
  assert.equal(it.seen().running?.doneSetId, B * 100)
  it.finish(rest)
  assert.equal(it.seen().ended?.doneSetId, B * 100)
  it.signIn(A)
  assert.deepEqual(it.seen(), NONE)
})

test('1분이 지나 닫는 것은 그 휴식 끝뿐이다', () => {
  const [first, rest] = [restOfUser(A), restOfUser(B)]
  const it = app(A)
  it.start(first)
  it.finish(first)
  it.signIn(B)
  it.start(rest)
  it.finish(rest)
  it.change((state) => expired(state, first))
  assert.equal(it.seen().ended, rest)
  it.change((state) => expired(state, rest))
  assert.deepEqual(it.seen(), NONE)
})

test('다음 휴식을 시작하면 휴식 끝은 치우고, 앞 휴식이 끝났다는 것이 늦어도 새 휴식은 돈다', () => {
  const [first, next] = [restOfUser(A), restOfUser(A, { endsAt: 200_000, doneSetId: 701 })]
  const it = app(A)
  it.start(first)
  it.finish(first)
  it.start(next)
  assert.deepEqual(it.seen(), { running: next, ended: null })
  it.finish(first)
  assert.deepEqual(it.seen(), { running: next, ended: null })
})

test('남은 시간은 1초 아래로 줄지 않고, 처음보다 늘리면 막대의 전체도 는다. 세트와 떼어 놓아도 시간은 그대로다', () => {
  const rest = restOfUser(A)
  const it = app(A)
  it.start(rest)
  it.change((state) => adjusted(state, A, 80_000, -30))
  assert.deepEqual(it.seen().running, { ...rest, endsAt: 81_000 })
  it.change((state) => adjusted(state, A, 80_000, 120))
  assert.deepEqual(it.seen().running, { ...rest, endsAt: 201_000, total: 121 })
  it.change((state) => unlinked(state, A))
  assert.deepEqual(it.seen().running, { ...rest, endsAt: 201_000, total: 121, doneSetId: null })
  it.change((state) => skipped(state, A))
  assert.deepEqual(it.seen(), NONE)
})

test('새로고침해도 시작한 사람은 그대로다. 이전 판이 남긴 것에 없는 값은 모르는 것으로 둔다', () => {
  const rest = restOfUser(A)
  const read = (saved: unknown) => restoreRest(JSON.stringify(saved), 0)
  assert.deepEqual(read(rest), rest)
  assert.deepEqual(restOf({ running: read(rest), ended: null }, B), NONE)
  const { endsAt, total, userId, origin } = rest
  assert.deepEqual(read({ endsAt, total, userId, origin }), { ...rest, doneSetId: null })
  assert.deepEqual(read({ endsAt, total, userId, origin: { path: '/session', exerciseName: '바벨 벤치프레스' } }), { ...rest, origin: null, doneSetId: null })
  assert.deepEqual(read({ endsAt, total, userId }), { ...rest, origin: null, doneSetId: null })
  // 누구의 것인지 없으면 아무에게도 보이지 않는다
  const unowned = read({ endsAt, total, origin, doneSetId: 1 })
  for (const userIdNow of [null, A, B]) assert.deepEqual(restOf({ running: unowned, ended: null }, userIdNow), NONE)
})

test('이미 끝났거나 읽을 수 없는 저장값은 없는 것과 같다', () => {
  assert.equal(restoreRest(JSON.stringify(restOfUser(A)), 90_000), null)
  for (const raw of [null, '', 'null', '{', '{}', '[]', '3', '"글자"']) assert.equal(restoreRest(raw, 0), null, String(raw))
})
