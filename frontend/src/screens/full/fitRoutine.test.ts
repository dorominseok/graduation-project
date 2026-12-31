import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { LastPerformance, Routine, RoutineItem, WorkoutSession } from '../../api/types.ts'
import type { Draft } from './sessionDraft.ts'
import { addCard, buildCards, dropCard, emptyRow, fitRoutine, lastsFor, routineKeyOf } from './sessionPlan.ts'
import type { Board, ExerciseCard, SetRow } from './sessionPlan.ts'

/** 종목 번호 = 항목 번호. 교체하면 항목은 그대로고 {@code exerciseId}만 바뀐다 */
const item = (id: number, plannedSets = 4, patch: Partial<RoutineItem> = {}) =>
  ({ id, exerciseId: id, exerciseName: `종목${id}`, measureType: 'WEIGHT_REPS', plannedSets, targetMin: 8, targetMax: 12, firstTime: false, removed: false, ...patch }) as RoutineItem
const routineOf = (...items: RoutineItem[]) => ({ id: 5, items }) as Routine
/** 종목 2의 세트 수만 다른 루틴 */
const plan = (sets: number) => routineOf(item(1), item(2, sets), item(3, 3))
const swapped = routineOf(item(1), item(2, 4, { exerciseId: 9 }), item(3, 3))
const without2 = routineOf(item(1), item(2, 4, { removed: true }), item(3, 3))

/** 서버의 세트. [종목, 회차, [번호, 무게, 횟수][]] */
const session = (...groups: [number, number, [string, number, number][]][]) =>
  ({
    exercises: groups.map(([exerciseId, round, sets]) => ({
      exerciseId, exerciseName: `종목${exerciseId}`, measureType: 'WEIGHT_REPS', round,
      sets: sets.map(([clientSetId, weightKg, reps], i) => ({ id: 100 + i, clientSetId, weightKg, reps, durationSec: null, isWarmup: false, targetReps: null, bodyWeightKg: null, recordedAt: '2026-12-27T23:50:00+09:00' })),
    })),
  }) as unknown as WorkoutSession

let n = 0
/** 직접 적은 줄 */
const typed = (weightKg: number, reps = 10, patch: Partial<SetRow> = {}): SetRow => ({ ...emptyRow(), clientSetId: `t${++n}`, weightKg, reps, edited: true, ...patch })
/** 앱이 채운 줄 */
const filled = (weightKg: number, reps = 10): SetRow => typed(weightKg, reps, { edited: false })
const times = (count: number, make: () => SetRow) => Array.from({ length: count }, make)
const card = (exerciseId: number, rows: SetRow[], patch: Partial<ExerciseCard> = {}): ExerciseCard => ({
  exerciseId, round: 1, name: `종목${exerciseId}`, measureType: 'WEIGHT_REPS', routineTarget: '4세트 × 8~12회', rows, ...patch,
})
const own = { routineTarget: null }

const last = async () => ({ sets: [50, 45, 40].map((weightKg) => ({ weightKg, reps: 9, durationSec: null, isWarmup: false, targetReps: null })) }) as unknown as LastPerformance
/** {@code before}로 만든 카드가 남아 있는데 루틴이 {@code after}가 된 뒤 화면을 연다 */
const reopen = (before: Routine, left: Board | ExerciseCard[], after: Routine, now = session(), restoreRoutine = false) =>
  buildCards(now, after, { savedOn: '2026-12-27', routineKey: routineKeyOf(before), ...(Array.isArray(left) ? { cards: left } : unsaved(left)) } as Draft, last, { restoreRoutine })
/** 임시 저장에는 체크한 줄을 넣지 않는다 */
const unsaved = ({ cards, parked }: Board): Board => ({ cards: cards.map((it) => ({ ...it, rows: it.rows.filter((r) => r.savedId === null) })), parked })
/** 연 화면에 바뀐 루틴이 늦게 도착했다 */
const arrive = async (before: Routine, board: Board, after: Routine, isKept?: (it: ExerciseCard) => boolean) =>
  fitRoutine(board, after, routineKeyOf(before), await lastsFor(after, board, last), { isKept })

const rowsText = (rows: SetRow[]) => rows.map((r) => `${r.savedId !== null ? '✓' : ''}${r.isWarmup ? 'w' : ''}${r.weightKg}×${r.reps}`).join(' ')
/** "2:1* ✓60×10 80×8" — 종목:회차, 루틴 카드면 *. 보관한 카드는 뒤에 [ ]로 */
const show = ({ cards, parked }: Board) => [
  ...cards.map((it) => `${it.exerciseId}:${it.round}${it.routineTarget ? '*' : ''} ${rowsText(it.rows)}`),
  ...parked.map((it) => `[${it.exerciseId}:${it.round} ${rowsText(it.rows)}]`),
]
/** 종목 2만 있는 루틴에서 세트 수를 바꾸고 연 그 카드의 줄 */
const resize = async (rows: SetRow[], from: number, to: number, now = session()) =>
  (await reopen(routineOf(item(2, from)), [card(2, rows)], routineOf(item(2, to)), now)).cards[0].rows

describe('한 종목이 바뀌어도 나머지는 그대로다', () => {
  test('종목 2만 4 → 5세트. 1과 3은 적은 그대로고, 2는 한 줄만 늘어난다', async () => {
    const cards = [card(1, times(4, () => typed(80))), card(2, times(4, () => typed(100, 8))), card(3, times(3, () => typed(50, 12)))]
    const now = await reopen(plan(4), cards, plan(5))
    assert.deepEqual(show(now), ['1:1* 80×10 80×10 80×10 80×10', '2:1* 100×8 100×8 100×8 100×8 100×8', '3:1* 50×12 50×12 50×12'])
    assert.deepEqual([now.cards[0].rows, now.cards[1].rows.slice(0, 4), now.cards[2].rows], cards.map((it) => it.rows))
    assert.equal(now.cards[1].routineTarget, '5세트 × 8~12회')
  })

  test('회차 · GTG · 루틴 밖 종목 · 끌어 둔 순서에 닿지 않는다', async () => {
    const extra = [card(9, [typed(20)], own), card(2, [typed(60)], { ...own, round: 2 }), card(2, [typed(5)], { ...own, round: 0 })]
    const now = await reopen(plan(4), [card(3, [typed(50)]), extra[0], card(1, [typed(80)]), card(2, [typed(100)]), extra[1], extra[2]], without2)
    assert.deepEqual(show(now), ['3:1* 50×10', '9:1 20×10', '1:1* 80×10', '2:2 60×10', '2:0 5×10', '[2:1 100×10]'])
    assert.deepEqual([now.cards[1], now.cards[3], now.cards[4]], extra)
  })

  test('여기서 뺀 종목은 다른 종목이 바뀌어도 돌아오지 않는다. "이 루틴으로 기록"이면 맨 뒤에 새로 채운다', async () => {
    const cards = () => [card(2, [typed(100)]), card(3, [typed(50)])]
    assert.deepEqual(show(await reopen(plan(4), cards(), plan(5))), ['2:1* 100×10 100×10', '3:1* 50×10'])
    assert.deepEqual(show(await reopen(plan(4), cards(), plan(5), session(), true)), ['2:1* 100×10 100×10', '3:1* 50×10', '1:1* 50×9 45×9 40×9 40×9'])
  })

  test('임시 저장에 없는 루틴 종목에 체크한 세트가 있으면, "이 루틴으로 기록"이거나 카드가 깨졌을 때 남은 계획까지 채운다', async () => {
    const cards = () => [card(1, [typed(80)]), card(3, [typed(50)])]
    const one = session([2, 1, [['a', 60, 8]]])
    const [first, , filled2] = show(await reopen(plan(4), cards(), plan(4), one, true))
    assert.deepEqual([first, filled2], ['1:1* 80×10', '2:1* ✓60×8 50×9 45×9 40×9'])
    // 그 사이 계획도 바뀌었으면 지금 계획까지. 이미 다 했으면 그대로다
    assert.equal(show(await reopen(plan(4), cards(), plan(5), one, true))[2], '2:1* ✓60×8 50×9 45×9 40×9 40×9')
    assert.equal(show(await reopen(plan(4), cards(), plan(1), one, true))[2], '2:1* ✓60×8')
    // 그냥 다시 열면 한 것만 보인다. 여기서 뺀 종목이다
    assert.equal(show(await reopen(plan(4), cards(), plan(4), one))[2], '2:1 ✓60×8')
  })

  test('보관한 줄이 있으면 "이 루틴으로 기록"이어도 그것으로 잇는다. 직전 기록을 겹쳐 채우지 않는다', async () => {
    const away = await reopen(plan(3), [card(1, [typed(80)]), card(2, [typed(100), typed(95), typed(90)]), card(3, [typed(50)])], without2)
    assert.equal(show(await reopen(without2, away, plan(3), session([2, 1, [['b', 60, 8]]]), true))[2], '2:1* ✓60×8 100×10 95×10 90×10')
  })

  test('뺐다가 직접 다시 넣은 종목은 계획이 그대로면 루틴 밖 종목으로 남는다', async () => {
    const mine = card(1, [typed(33)], own)
    assert.deepEqual((await reopen(plan(4), [card(2, [typed(100)]), mine], plan(5))).cards[1], mine)
  })
})

describe('세트 수를 줄인다', () => {
  test('5 → 3 — 앱이 채운 줄만 뒤에서부터 뺀다', async () => {
    assert.equal(rowsText(await resize([50, 45, 40, 40, 40].map((w) => filled(w)), 5, 3)), '50×10 45×10 40×10')
  })

  test('직접 적은 다섯 줄은 모두 남는다 — 서로 달라도, 똑같아도', async () => {
    for (const weights of [[80, 85, 90, 95, 100], [100, 100, 100, 100, 100]]) {
      const rows = weights.map((w) => typed(w, 8))
      assert.deepEqual(await resize(rows, 5, 3), rows)
    }
  })

  test('적은 줄과 채운 줄이 섞여 있으면 채운 줄만 뺀다', async () => {
    assert.equal(rowsText(await resize([filled(50), filled(45), filled(40), typed(80), typed(90)], 5, 3)), '50×10 80×10 90×10')
    assert.equal(rowsText(await resize([typed(80), filled(50), typed(90), filled(45), filled(40)], 5, 3)), '80×10 50×10 90×10')
    assert.equal(rowsText(await resize([typed(80), typed(85), typed(90), typed(95), filled(40)], 5, 3)), '80×10 85×10 90×10 95×10')
  })

  test('채운 값과 같은 숫자를 직접 적었으면 적은 줄이다. 값으로 가르지 않는다', async () => {
    const rows = [filled(50), typed(50), filled(50), filled(50), typed(50)]
    assert.deepEqual(await resize(rows, 5, 3), [rows[0], rows[1], rows[4]])
    assert.deepEqual(await resize(rows, 5, 1), [rows[1], rows[4]])
  })

  test('체크한 세트 · 체크를 푼 세트 · 워밍업 · 직접 더한 세트는 남는다', async () => {
    const sets = (count: number) => session([2, 1, Array.from({ length: count }, (_, i) => [`s${i}`, 60, 10])])
    assert.equal(rowsText(await resize([filled(40)], 5, 3, sets(4))), '✓60×10 ✓60×10 ✓60×10 ✓60×10')
    assert.equal(rowsText(await resize([filled(50), filled(50), filled(50), { ...filled(70), wasSaved: true }, filled(50)], 5, 3)), '50×10 50×10 70×10')
    // 직전 기록에서 온 워밍업은 앱이 채웠어도 계획에 세지 않으니 빼지 않는다
    for (const warmup of [typed(20, 15), filled(20, 15)]) {
      assert.equal(rowsText(await resize([...times(5, () => filled(50)), { ...warmup, isWarmup: true }], 5, 3)), '50×10 50×10 50×10 w20×15')
    }
    assert.equal(rowsText(await resize([...times(5, () => filled(50)), typed(60)], 5, 3)), '50×10 50×10 50×10 60×10')
  })

  test('직접 지워 이미 새 계획만큼이면 더 빼지 않는다', async () => {
    for (const [from, count, to, expected] of [[5, 3, 3, 3], [5, 2, 3, 2], [5, 4, 3, 3], [4, 6, 3, 5]] as const) {
      assert.equal((await resize(times(count, () => filled(50)), from, to)).length, expected, `계획 ${from} · ${count}줄 → ${to}`)
    }
  })
})

describe('세트 수를 늘린다', () => {
  test('바뀐 만큼만 더하고 계획을 넘지 않는다', async () => {
    for (const [from, count, to, expected] of [[3, 3, 5, 5], [3, 4, 5, 5], [3, 5, 5, 5], [3, 7, 5, 7], [4, 3, 5, 4], [3, 3, 3, 3]] as const) {
      assert.equal((await resize(times(count, () => typed(50)), from, to)).length, expected, `계획 ${from} · ${count}줄 → ${to}`)
    }
    assert.equal((await resize([], 3, 5, session([2, 1, [['a', 60, 10], ['b', 60, 10], ['c', 60, 10], ['d', 60, 10]]]))).length, 5)
  })

  test('마지막 본세트의 무게 · 횟수 · 휴식만 잇는다. 번호 · 저장된 것 · 체중 · RIR · 직접 적은 표시는 잇지 않는다', async () => {
    const added = async (row: SetRow, now = session()) => (await resize(row.savedId === null ? [row] : [], 1, 2, now)).at(-1)!
    const blank = { savedId: null, recordedAt: null, wasSaved: false, edited: false, isWarmup: false, targetReps: null, bodyWeightKg: null, durationSec: null, manualRir: null, toFailure: false }
    const check = (row: SetRow, expected: Partial<SetRow>) => {
      const { clientSetId, ...rest } = row
      assert.match(clientSetId, /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/)
      assert.deepEqual(rest, { ...blank, restSec: 90, ...expected })
    }
    check(await added(typed(80, 9, { restSec: 180, bodyWeightKg: 72.5 })), { weightKg: 80, reps: 9, restSec: 180 })
    check(await added(typed(80, 7, { targetReps: 10 })), { weightKg: 80, reps: 10 })
    check(await added(typed(80, 8, { wasSaved: true })), { weightKg: 80, reps: 8 })
    check(await added(typed(80, 8, { manualRir: 0 })), { weightKg: 80, reps: 8 })
    check(await added(typed(80, 8, { targetReps: 10, manualRir: 2, toFailure: true })), { weightKg: 80, reps: 10 })
    check((await resize([], 1, 2, session([2, 1, [['a', 95, 5]]]))).at(-1)!, { weightKg: 95, reps: 5 })
    // 워밍업을 잇지 않는다. 이을 본세트가 없으면 직전 기록으로 채운다
    check((await resize([typed(100, 5), typed(20, 15, { isWarmup: true })], 1, 2)).at(-1)!, { weightKg: 100, reps: 5 })
    check((await resize([typed(20, 15, { isWarmup: true })], 3, 4)).at(-1)!, { weightKg: 50, reps: 9 })
  })
})

describe('여러 번 바꿔도 줄이 쌓이지 않는다', () => {
  /** 바꿀 때마다 화면을 두 번 연다 */
  const walk = async (rows: SetRow[], ...counts: number[]) => {
    let board: Board = { cards: [card(2, rows)], parked: [] }
    const seen: number[] = []
    for (let i = 1; i < counts.length; i++) {
      for (const from of [counts[i - 1], counts[i]]) board = await reopen(routineOf(item(2, from)), board, routineOf(item(2, counts[i])))
      seen.push(board.cards[0].rows.length)
    }
    return { rows: board.cards[0].rows, seen }
  }

  test('5 → 3 → 5 — 적은 다섯 줄이 일곱 줄이 되지 않는다', async () => {
    const rows = times(5, () => typed(100, 8))
    assert.deepEqual(await walk(rows, 5, 3, 5, 3, 5), { rows, seen: [5, 5, 5, 5] })
    assert.deepEqual((await walk([typed(80), typed(85), filled(50), filled(45), filled(40)], 5, 3, 5, 3)).seen, [3, 5, 3])
  })

  test('3 → 5 → 3 — 처음 그대로 돌아온다', async () => {
    const rows = [typed(80), typed(70), typed(60)]
    assert.deepEqual(await walk(rows, 3, 5, 3), { rows, seen: [5, 3] })
    assert.deepEqual((await walk(times(3, () => filled(50)), 3, 5, 3, 5, 3)).seen, [5, 3, 5, 3])
  })

  test('무작위로 바꿔도 — 지킬 줄은 순서까지 남고, 줄 수는 계획과 처음 줄 수 가운데 큰 쪽을 넘지 않는다', async () => {
    let seed = 104
    const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max
    for (let round = 0; round < 300; round++) {
      const rows = Array.from({ length: random(8) }, () => (random(2) ? typed(random(100)) : filled(random(100))))
      const counts = Array.from({ length: 6 }, () => 1 + random(8))
      const end = await walk(rows, ...counts)
      assert.deepEqual(end.rows.filter((r) => r.edited), rows.filter((r) => r.edited))
      end.seen.forEach((count, i) => assert.ok(count <= Math.max(rows.length, counts[i + 1]), `${rows.length}줄, ${counts} → ${end.seen}`))
      assert.equal(new Set(end.rows.map((r) => r.clientSetId)).size, end.rows.length)
    }
  })
})

describe('루틴에서 빠진 종목', () => {
  const cards = () => [card(1, [typed(80)]), card(2, [typed(100, 8), filled(90, 8)]), card(3, [typed(50, 12)])]

  test('교체 — 옛 종목은 화면에서 빠져 보관되고, 새 종목은 자기 직전 기록으로 채운다. 값을 옮기지 않는다', async () => {
    assert.deepEqual(show(await reopen(plan(4), cards(), swapped)), ['1:1* 80×10', '9:1* 50×9 45×9 40×9 40×9', '3:1* 50×12', '[2:1 100×8 90×8]'])
  })

  test('체크한 세트는 화면에 남고 나머지만 보관한다', async () => {
    const done = session([2, 1, [['a', 95, 8]]])
    assert.deepEqual(show(await reopen(plan(4), cards(), swapped, done)), ['1:1* 80×10', '9:1* 50×9 45×9 40×9 40×9', '2:1 ✓95×8', '3:1* 50×12', '[2:1 100×8 90×8]'])
    assert.deepEqual(show(await reopen(plan(4), cards(), without2, done)), ['1:1* 80×10', '2:1 ✓95×8', '3:1* 50×12', '[2:1 100×8 90×8]'])
  })

  test('돌아오면 적어 둔 줄이 그대로 — 그 사이 화면을 열었든 아니든, 몇 번을 오가든', async () => {
    const start = show(await reopen(plan(4), cards(), plan(4)))
    let board: Board = { cards: cards(), parked: [] }
    for (let i = 0; i < 3; i++) {
      board = await reopen(plan(4), board, swapped)
      board = await reopen(swapped, board, swapped)
      board = await reopen(swapped, board, plan(4))
      assert.deepEqual(show(board), [...start, '[9:1 50×9 45×9 40×9 40×9]'])
    }
  })

  test('돌아올 때 세트 수도 바뀌었으면 바뀐 만큼 고친다', async () => {
    const away = await reopen(plan(4), [card(2, [typed(100), typed(95), filled(50), filled(50)])], without2)
    const back = async (sets: number) => rowsText((await reopen(without2, away, routineOf(item(2, sets)))).cards.find((it) => it.exerciseId === 2)!.rows)
    assert.equal(await back(4), '100×10 95×10 50×10 50×10')
    assert.equal(await back(5), '100×10 95×10 50×10 50×10 50×10')
    assert.equal(await back(1), '100×10 95×10')
  })

  test('빠진 사이 더 한 세트가 있으면 그 뒤에 이어진다. 서버에 저장된 줄은 다시 나오지 않는다', async () => {
    const rows = [typed(100, 8, { clientSetId: 'b' }), typed(100, 5)]
    const away = await reopen(plan(4), [card(2, rows)], without2, session([2, 1, [['a', 95, 8]]]))
    away.cards.find((it) => it.exerciseId === 2)!.rows.push(typed(70, 15))
    const done = session([2, 1, [['a', 95, 8], ['b', 100, 8]]])
    // 답만 잃고 저장된 줄은 보관에서도 뺀다. 두면 화면에서 그 세트를 지워도 되살아난다
    assert.deepEqual((await reopen(without2, away, without2, done)).parked.map((it) => rowsText(it.rows)), ['100×5'])
    const now = await reopen(without2, away, plan(4), done)
    assert.deepEqual(show(now), ['2:1* ✓95×8 ✓100×8 70×15 100×5'])
  })

  test('기록 화면에서 직접 뺀 것은 루틴에 돌아와도 되살리지 않는다', async () => {
    const done = session([2, 1, [['a', 95, 8]]])
    const away = dropCard(await reopen(plan(4), cards(), without2, done), '2:1')
    assert.deepEqual(show(away), ['1:1* 80×10', '3:1* 50×12'])
    assert.deepEqual(show(await reopen(without2, away, plan(4))), ['1:1* 80×10', '2:1* 50×9 45×9 40×9 40×9', '3:1* 50×12'])
    // 뺀 뒤에 루틴에서도 뺐으면 보관할 것이 없다
    assert.deepEqual((await reopen(plan(4), dropCard({ cards: cards(), parked: [] }, '2:1'), without2)).parked, [])
  })

  test('직접 다시 넣으면 적어 둔 줄로 채운다. 한 번만', async () => {
    const away = await reopen(plan(4), cards(), without2)
    const fresh = card(2, [filled(50)], own)
    const added = addCard(away, fresh)
    assert.deepEqual(show(added), ['1:1* 80×10', '3:1* 50×12', '2:1 100×8 90×8'])
    assert.equal(addCard(added, fresh), added)
    // 그 뒤로 루틴에 돌아와도 같은 줄이 두 번 나오지 않는다
    assert.deepEqual(show(await reopen(without2, added, plan(2))), ['1:1* 80×10', '3:1* 50×12', '2:1* 100×8 90×8'])
  })

  test('다른 회차나 GTG에 넣는 것은 보관한 줄을 쓰지 않는다', async () => {
    const away = await reopen(plan(4), cards(), without2)
    for (const round of [0, 2]) {
      const fresh = card(2, [filled(50)], { ...own, round })
      const now = addCard(away, fresh)
      assert.ok(now.cards.includes(fresh))
      assert.deepEqual(now.parked, away.parked)
    }
  })

  test('두 항목의 종목이 자리를 바꿔도 값은 종목을 따라간다', async () => {
    const crossed = routineOf(item(1, 4, { exerciseId: 3 }), item(2), item(3, 3, { exerciseId: 1 }))
    const now = await reopen(plan(4), [card(1, times(4, () => filled(80))), card(2, [typed(100)]), card(3, times(3, () => typed(50)))], crossed)
    assert.deepEqual(show(now), ['1:1* 80×10 80×10 80×10', '2:1* 100×10', '3:1* 50×10 50×10 50×10 50×10'])
  })

  test('바꾼 종목이 이미 화면에 있으면 그 카드가 루틴 카드가 되고, 모자란 만큼만 더한다', async () => {
    const now = await reopen(plan(4), [card(1, [typed(80)]), card(2, [filled(100)]), card(9, [typed(33), typed(35)], own)], swapped)
    assert.deepEqual(show(now).slice(0, 2), ['1:1* 80×10', '9:1* 33×10 35×10 35×10 35×10'])
  })

  test('루틴을 읽지 못했으면 보관한 것까지 그대로 둔다', async () => {
    const away = await reopen(plan(4), cards(), without2)
    assert.deepEqual(await buildCards(session(), null, { savedOn: '2026-12-27', routineKey: routineKeyOf(without2), ...away }, last), away)
  })
})

describe('RIR만 적은 줄도 적은 줄이다', () => {
  // 체크를 풀어도 RIR은 남는다. 0도, 적었다 지운 것도 사용자가 정한 것이다
  const zero = () => filled(50, 9)
  const left = (patch: Partial<SetRow>) => ({ ...zero(), edited: true, wasSaved: true, ...patch })
  const rirs = (rows: SetRow[]) => rows.map((it) => `${it.manualRir}${it.toFailure ? '!' : ''}`).join(' ')

  test('세트 수를 줄여도 남는다', async () => {
    const rows = [left({ manualRir: 2 }), zero(), left({ manualRir: 0 }), left({ manualRir: null }), left({ manualRir: 3, targetReps: 10, toFailure: true })]
    assert.deepEqual(await resize(rows, 5, 2), rows.filter((it) => it.edited))
  })

  test('종목을 바꿨다 돌아와도 그 종목의 줄에 그대로 있다. 바꾼 종목에는 옮기지 않는다', async () => {
    const mine = [left({ manualRir: 0 }), left({ manualRir: 4 }), left({ manualRir: 1, targetReps: 10, toFailure: true })]
    const start = [card(1, [typed(80)]), card(2, mine), card(3, [typed(50)])]
    for (const other of [swapped, without2]) {
      const away = await reopen(plan(3), start, other)
      assert.equal(rirs(away.parked[0].rows), '0 4 1!')
      for (const it of away.cards.filter(({ exerciseId }) => exerciseId !== 2)) assert.ok(it.rows.every((r) => r.manualRir === null && !r.toFailure))
      const back = await reopen(other, away, plan(3))
      assert.deepEqual(back.cards.find(({ exerciseId }) => exerciseId === 2)!.rows, mine)
    }
  })

  test('뺐다가 직접 다시 넣어도 그대로고, 다른 회차나 GTG에 넣으면 옮기지 않는다', async () => {
    const mine = [left({ manualRir: 0 }), left({ manualRir: 4 })]
    const board = await reopen(plan(4), [card(2, mine)], without2)
    const added = (round: number) => addCard(board, card(2, [filled(40)], { ...own, round })).cards.find((it) => it.exerciseId === 2 && it.round === round)!
    assert.equal(rirs(added(1).rows), '0 4')
    for (const round of [2, 0]) assert.equal(rirs(added(round).rows), 'null')
  })

  test('늘어난 줄에는 적지 않은 채로 온다', async () => {
    assert.equal(rirs(await resize([left({ manualRir: 2 }), left({ manualRir: 0 })], 2, 4)), '2 0 null null')
  })
})

describe('들어온 길이 달라도 결과가 같다', () => {
  const start = (): Board => ({ cards: [card(3, [typed(50, 12)]), card(1, [typed(80), typed(82.5, 8), filled(60)]), card(2, [typed(100, 8), filled(90, 8), filled(90, 8), filled(85, 6)]), card(9, [typed(14, 12)], own), card(2, [typed(20)], { ...own, round: 0 })], parked: [] })
  const changes = { '세트 5': plan(5), '세트 2': plan(2), 교체: swapped, 빼기: without2, '이미 있는 종목으로 교체': routineOf(item(1), item(2), item(3, 3, { exerciseId: 9 })), '여러 개': routineOf(item(1, 6), item(2, 4, { exerciseId: 8 }), item(3, 3, { removed: true })) }

  for (const [name, after] of Object.entries(changes)) {
    test(`${name} — 저장된 뒤에 열기 · 연 뒤에 저장되기 · 그 뒤 새로고침`, async () => {
      const board = start()
      const opened = await reopen(plan(4), board, after)
      const late = await arrive(plan(4), board, after)
      assert.deepEqual(show(late), show(opened))
      assert.deepEqual(show(await reopen(after, late, after)), show(opened))
    })
  }

  test('연 뒤에 고친 카드는 루틴에서 빠졌어도 화면에 남는다. 다시 열어도 같다', async () => {
    const mine = card(2, [typed(100), filled(50)])
    const late = await arrive(plan(4), { cards: [card(1, [typed(80)]), mine, card(3, [typed(50)])], parked: [] }, without2, (it) => it === mine)
    assert.deepEqual(show(late), ['1:1* 80×10', '2:1 100×10 50×10', '3:1* 50×10'])
    assert.deepEqual(show(await reopen(without2, late, without2)), show(late))
  })
})

/** D-41에서 정한 자리 규칙. 다시 만든 카드를 끼워 맞추던 때와 같다 */
describe('늦게 저장된 루틴에 맞출 때 카드의 자리', () => {
  const before = routineOf(item(1), item(2), item(3))
  const four = (id: number, done = 0) => card(id, times(4, () => filled(60)).map((r, i) => (i < done ? { ...r, savedId: i + 1 } : r)))
  const shape = ({ cards }: Board) => cards.map((it) => `${it.exerciseId}:${it.round} ${it.rows.filter((r) => r.savedId !== null).length}/${it.rows.length}`)
  const swap = (...ids: number[]) => routineOf(...ids.map((exerciseId, i) => item(i + 1, 4, { exerciseId })))
  const fit = (cards: ExerciseCard[], after: Routine) => arrive(before, { cards, parked: [] }, after)

  test('기록한 종목을 루틴에서 뺐어도 제자리에 남는다', async () => {
    assert.deepEqual(shape(await fit([four(1, 1), four(2, 2), four(3)], routineOf(item(1, 4, { removed: true }), item(2), item(3)))), ['1:1 1/1', '2:1 2/4', '3:1 0/4'])
  })

  test('바꾼 종목은 바꾼 자리에, 기록이 있는 옛 종목은 그 뒤에', async () => {
    assert.deepEqual(shape(await fit([four(1, 1), four(2), four(3)], swap(9, 2, 3))), ['9:1 0/4', '1:1 1/1', '2:1 0/4', '3:1 0/4'])
    assert.deepEqual(shape(await fit([four(1), four(2), four(3)], swap(1, 9, 3))), ['1:1 0/4', '9:1 0/4', '3:1 0/4'])
  })

  test('끌어서 바꾼 순서가 남는다', async () => {
    assert.deepEqual(shape(await fit([four(3), four(1), four(2)], routineOf(item(1), item(2, 6), item(3)))), ['3:1 0/4', '1:1 0/4', '2:1 0/6'])
  })

  test('연 뒤에 더한 종목은 회차 · GTG · 적은 값 · 체크 · 자리가 그대로다', async () => {
    const [top, second, gtg] = [card(9, [filled(20)], own), card(8, [typed(22.5)], { ...own, round: 2 }), card(2, [{ ...typed(5), savedId: 7 }, typed(6)], { ...own, round: 0 })]
    const now = await fit([four(1), top, four(2), four(3), second, gtg], routineOf(item(1), item(2, 4, { removed: true }), item(3)))
    assert.deepEqual(shape(now), ['1:1 0/4', '9:1 0/1', '3:1 0/4', '8:2 0/1', '2:0 1/2'])
    assert.deepEqual([now.cards[1], now.cards[3], now.cards[4]], [top, second, gtg])
  })

  test('더한 종목이 새 루틴에도 있으면 적은 줄을 살리고 모자란 만큼만 채운다', async () => {
    const mine = card(9, [typed(33)], own)
    const now = await fit([four(1), four(2), four(3), mine], swap(1, 2, 9))
    assert.deepEqual(shape(now), ['1:1 0/4', '2:1 0/4', '9:1 0/4'])
    assert.equal(now.cards[2].rows[0], mine.rows[0])
  })

  test('여기서 뺀 종목은 되살리지 않는다. 뺀 자리에 새로 바꾼 종목은 들어온다', async () => {
    assert.deepEqual(shape(await fit([four(3)], routineOf(item(1, 4, { exerciseId: 9 }), item(2), item(3, 6)))), ['9:1 0/4', '3:1 0/6'])
  })
})
