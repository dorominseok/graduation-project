import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'
import { ApiError } from '../api/errors.ts'
import type { Routine, RoutineItem } from '../api/types'
import { AllRoutineEdits } from './routineEdits.ts'

const TODAY = 1
const BENCH = 11
const SQUAT = 12
const OFFLINE = '서버에 연결하지 못했어요'
const UNREADABLE = '서버의 답을 읽지 못했어요'
const NOT_THAT_ONE = '그사이 종목이 바뀌어 루틴에서 빼지 않았어요'
const CHANGED = '그사이 루틴이 바뀌어 저장하지 않았어요'
const CHANGED_AND_READ = '그사이 루틴이 바뀌어 최신 내용으로 다시 불러왔어요'
const NOT_SURE = '바꾼 루틴이 저장됐는지 확인하지 못했어요'

/** 걸려 있는 답이 모두 화면에 닿을 때까지 */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve))
const pass = async (ms: number) => (mock.timers.tick(ms), settle())

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'] }))
afterEach(() => mock.timers.reset())

/** 서버가 처리하는 때와 답이 닿는 때를 시험이 따로 정하는 요청 */
interface Sent {
  what: string
  /** 함께 보낸 값 — `종목/세트 수`, 교체·빼기는 종목만 */
  expected: string
  keepalive: boolean
  /** 서버가 처리한다. 답은 이때의 루틴이다 */
  land: () => void
  /** 처리한 답이 화면에 닿는다 */
  answer: () => Promise<void>
  ok: () => Promise<void>
  /** 처리됐는데 답을 잃는다 */
  lose: () => Promise<void>
  /** 닿지 못하고 끊긴다 */
  cut: () => Promise<void>
  refuse: (message: string, status?: number) => Promise<void>
  /** 답은 왔는데 이 항목들만 들어 있다. 서버가 처리했는지는 land로 따로 정한다 */
  only: (itemIds: number[]) => Promise<void>
}

function rig() {
  const db = new Map<number, Map<number, { exercise: number; sets: number; removed: boolean }>>(
    [TODAY, 2].map((id) => [
      id,
      new Map([
        [BENCH, { exercise: 100, sets: 3, removed: false }],
        [SQUAT, { exercise: 200, sets: 3, removed: false }],
      ]),
    ]),
  )
  const read = (id: number) => {
    const items = [...db.get(id)!].map(
      ([itemId, it]) => ({ id: itemId, exerciseId: it.exercise, plannedSets: it.sets, removed: it.removed }) as RoutineItem,
    )
    return { id, items, totalSets: items.reduce((sum, it) => sum + (it.removed ? 0 : it.plannedSets), 0) } as Routine
  }

  const sent: Sent[] = []
  /** 예전 서버는 함께 보낸 값을 모르고 그대로 고친다 */
  const server = { old: false }
  let open = 0
  let most = 0
  const ask = (
    what: string,
    routineId: number,
    signal: AbortSignal | undefined,
    change: () => boolean,
    keepalive = false,
    expected = '',
  ) =>
    new Promise<Routine>((resolve, reject) => {
      const isEdit = !what.startsWith('읽기')
      if (isEdit) most = Math.max(most, ++open)
      const end = async (finish: () => void) => {
        if (isEdit) open--
        finish()
        await settle()
      }
      let result: () => void
      const land = () => {
        const changed = change()
        const routine = read(routineId)
        const conflict = new ApiError(409, 'ROUTINE_ITEM_CHANGED', '서버: 그사이 바뀌었어요')
        result = () => (changed ? resolve(routine) : reject(conflict))
      }
      const offline = () => reject(new ApiError(0, 'NETWORK_ERROR', OFFLINE))
      // 그만 기다려도 요청은 서버에 닿을 수 있다. land는 그 뒤에도 된다
      signal?.addEventListener('abort', () => void end(offline))
      sent.push({
        what,
        expected,
        keepalive,
        land,
        answer: () => end(() => result()),
        ok: () => (land(), end(() => result())),
        lose: () => (land(), end(offline)),
        cut: () => end(offline),
        refuse: (message, status = 400) => end(() => reject(new ApiError(status, 'REFUSED', message))),
        only: (itemIds) =>
          end(() => {
            const routine = read(routineId)
            resolve({ ...routine, items: routine.items.filter(({ id }) => itemIds.includes(id)) })
          }),
      })
    })

  const all = new AllRoutineEdits({
    get: (id, signal) => ask('읽기', id, signal, () => true),
    updateItem: (id, itemId, body, { signal, keepalive }) => {
      const { expectedExerciseIds: exercises, plannedSets } = body
      const setsToo = plannedSets === undefined ? undefined : body.expectedPlannedSets
      // 서버가 거절하는 모양(400)은 만들지도 않는다
      for (const list of [exercises, ...(setsToo ? [setsToo] : [])]) assert.ok(list.length >= 1 && list.length <= 10)
      const save = () => {
        const item = db.get(id)!.get(itemId)!
        const fits =
          !item.removed &&
          (exercises.includes(item.exercise) || item.exercise === body.exerciseId) &&
          (!setsToo || setsToo.includes(item.sets) || item.sets === plannedSets)
        if (!fits && !server.old) return false
        item.exercise = body.exerciseId ?? item.exercise
        item.sets = plannedSets ?? item.sets
        return true
      }
      const what = `${name(itemId)} ${plannedSets ?? `→${body.exerciseId}`}`
      return ask(what, id, signal, save, keepalive, setsToo ? `${exercises}/${setsToo}` : `${exercises}`)
    },
    removeItem: (id, itemId, exerciseId, { signal, keepalive }) => {
      const remove = () => {
        const item = db.get(id)!.get(itemId)!
        if (!item.removed && item.exercise !== exerciseId && !server.old) return false
        return (item.removed = true)
      }
      return ask(`${name(itemId)} 빼기`, id, signal, remove, keepalive, `${exerciseId}`)
    },
  })

  const screen: { routine: Routine | null } = { routine: null }
  const told: string[] = []
  const view = {
    show: (routine: Routine) => void (screen.routine = routine),
    tell: (message: string) => void told.push(message),
  }
  const brief = (routine: Routine | null, itemId: number) => {
    const item = routine!.items.find((it) => it.id === itemId)!
    return item.removed ? '뺌' : `${item.exerciseId}·${item.plannedSets}`
  }
  return {
    all,
    edits: all.of(TODAY),
    server,
    /** 다른 창·기기에서 고친다. 이 화면은 모른다 */
    elsewhere: (change: Partial<{ exercise: number; sets: number; removed: boolean }>, itemId = BENCH) =>
      void Object.assign(db.get(TODAY)!.get(itemId)!, change),
    view,
    sent,
    told,
    what: () => sent.map((it) => it.what),
    last: () => sent[sent.length - 1],
    most: () => most,
    shown: (itemId = BENCH) => brief(screen.routine, itemId),
    saved: (itemId = BENCH) => brief(read(TODAY), itemId),
    screen,
  }
}

function name(itemId: number): string {
  return itemId === BENCH ? '벤치' : '스쿼트'
}

/** 루틴을 연 화면 */
async function opened() {
  const r = rig()
  const leave = r.edits.watch(r.view)
  void r.edits.refresh()
  await r.sent[0].ok()
  r.sent.length = 0
  return { ...r, leave }
}

describe('차례', () => {
  test('앞의 것이 끝난 뒤에 보내고, 아직 보내지 않은 세트 수는 마지막 값만 보낸다', async () => {
    const { edits, sent, what, shown, saved, most } = await opened()
    for (const n of [4, 5, 6, 7]) void edits.changeSets(BENCH, n)
    assert.equal(shown(), '100·7')
    assert.deepEqual(what(), ['벤치 4'])
    await sent[0].ok()
    assert.deepEqual(what(), ['벤치 4', '벤치 7'])
    // 앞의 답이 뒤에 누른 것을 되돌리지 않는다
    assert.equal(shown(), '100·7')
    await sent[1].ok()
    assert.deepEqual([shown(), saved(), most()], ['100·7', '100·7', 1])
  })

  test('세트 → 교체 → 세트', async () => {
    const { edits, sent, what, shown, saved } = await opened()
    void edits.changeSets(BENCH, 4)
    const swap = edits.swap(BENCH, 101)
    void edits.changeSets(BENCH, 5)
    // 교체는 저장된 것을 확인하기 전에 보이지 않는다
    assert.equal(shown(), '100·5')
    for (let i = 0; i < 3; i++) await sent[i].ok()
    assert.deepEqual(what(), ['벤치 4', '벤치 →101', '벤치 5'])
    assert.equal(await swap, true)
    assert.deepEqual([shown(), saved()], ['101·5', '101·5'])
  })

  test('세트 → 빼기. 뺀 종목에는 더 보내지 않는다', async () => {
    const { edits, sent, what, shown, saved } = await opened()
    void edits.changeSets(BENCH, 4)
    const removed = edits.remove(BENCH, 100)
    void edits.changeSets(BENCH, 5)
    const again = edits.remove(BENCH, 100)
    const swap = edits.swap(BENCH, 101)
    await sent[0].ok()
    await sent[1].ok()
    assert.deepEqual(what(), ['벤치 4', '벤치 빼기'])
    assert.deepEqual(await Promise.all([removed, again, swap]), [true, true, true])
    assert.deepEqual([shown(), saved()], ['뺌', '뺌'])
  })

  test('다른 종목이 사이에 있어도 마지막 값만 보내고, 교체·빼기의 차례는 그대로다', async () => {
    const { edits, sent, what, saved } = await opened()
    void edits.changeSets(SQUAT, 4)
    void edits.changeSets(BENCH, 4)
    void edits.swap(BENCH, 101)
    void edits.changeSets(SQUAT, 5)
    void edits.swap(BENCH, 102)
    void edits.changeSets(BENCH, 6)
    void edits.remove(SQUAT, 200)
    for (let i = 0; i < 6; i++) await sent[i].ok()
    assert.deepEqual(what(), ['스쿼트 4', '벤치 →101', '스쿼트 5', '벤치 →102', '벤치 6', '스쿼트 빼기'])
    assert.deepEqual([saved(), saved(SQUAT)], ['102·6', '뺌'])
  })

  test('저장된 값으로 되돌아온 것은 보내지 않는다', async () => {
    const { edits, sent, what, saved } = await opened()
    void edits.changeSets(BENCH, 4)
    void edits.changeSets(BENCH, 5)
    void edits.changeSets(BENCH, 4)
    await sent[0].ok()
    assert.deepEqual([what(), saved()], [['벤치 4'], '100·4'])
  })

  test('세트 합은 누르는 대로 바뀐다. 뺀 종목은 세지 않는다', async () => {
    const { edits, sent, screen } = await opened()
    void edits.remove(SQUAT, 200)
    await sent[0].ok()
    void edits.changeSets(BENCH, 5)
    assert.equal(screen.routine!.totalSets, 5)
  })

  test('다른 루틴의 줄은 기다리지 않는다', async () => {
    const { all, edits, sent, what } = await opened()
    const other = all.of(2)
    other.watch({ show: () => undefined, tell: () => undefined })
    void other.refresh()
    await sent[0].ok()
    void edits.changeSets(BENCH, 4)
    void other.changeSets(BENCH, 5)
    assert.deepEqual(what(), ['읽기', '벤치 4', '벤치 5'])
  })
})

describe('저장하지 못했을 때', () => {
  test('첫째만 거절되면 둘째는 그대로 저장되고, 다시 읽지 않는다', async () => {
    const { edits, sent, what, told, shown, saved } = await opened()
    void edits.changeSets(SQUAT, 4)
    void edits.changeSets(BENCH, 5)
    await sent[0].refuse('안 돼요')
    // 저장됐는지는 다음 답으로 안다. 그때까지는 누른 대로 둔다
    assert.deepEqual([shown(SQUAT), told], ['200·4', []])
    await sent[1].ok()
    assert.deepEqual(what(), ['스쿼트 4', '벤치 5'])
    assert.deepEqual([shown(), shown(SQUAT)], [saved(), saved(SQUAT)])
    assert.deepEqual([shown(SQUAT), told], ['200·3', ['안 돼요']])
  })

  test('마지막 것이 거절되면 한 번 다시 읽는다', async () => {
    const { edits, sent, what, told, shown } = await opened()
    void edits.changeSets(BENCH, 4)
    await sent[0].ok()
    void edits.changeSets(BENCH, 5)
    await sent[1].refuse('안 돼요')
    await sent[2].ok()
    assert.deepEqual(what(), ['벤치 4', '벤치 5', '읽기'])
    assert.deepEqual([shown(), told], ['100·4', ['안 돼요']])
  })

  test('가운데 것만 실패해도 앞뒤는 남는다', async () => {
    const { edits, sent, told, shown, saved } = await opened()
    void edits.changeSets(BENCH, 4)
    void edits.swap(SQUAT, 201)
    void edits.changeSets(SQUAT, 6)
    await sent[0].ok()
    await sent[1].cut()
    await sent[2].ok()
    assert.deepEqual([shown(), shown(SQUAT)], ['100·4', '200·6'])
    assert.deepEqual([saved(), saved(SQUAT)], ['100·4', '200·6'])
    assert.deepEqual(told, [OFFLINE])
  })

  test('모두 같은 까닭으로 실패하면 한 번 읽고 한 번 알린다', async () => {
    const { edits, sent, what, told, shown } = await opened()
    void edits.changeSets(BENCH, 4)
    void edits.changeSets(SQUAT, 4)
    void edits.swap(BENCH, 101)
    for (let i = 0; i < 3; i++) await sent[i].cut()
    await sent[3].ok()
    assert.deepEqual(what(), ['벤치 4', '스쿼트 4', '벤치 →101', '읽기'])
    assert.deepEqual([shown(), shown(SQUAT), told], ['100·3', '200·3', [OFFLINE]])
  })

  test('까닭이 다르면 따로 알린다', async () => {
    const { edits, sent, told } = await opened()
    void edits.swap(BENCH, 200)
    void edits.changeSets(SQUAT, 4)
    await sent[0].refuse('이미 오늘 루틴에 있는 종목입니다.')
    await sent[1].cut()
    await sent[2].ok()
    assert.deepEqual(told, ['이미 오늘 루틴에 있는 종목입니다.', OFFLINE])
  })

  test('뒤에 다시 고친 것은 뒤의 것으로 말한다', async () => {
    const { edits, sent, told, shown } = await opened()
    void edits.changeSets(BENCH, 4)
    void edits.changeSets(BENCH, 5)
    await sent[0].cut()
    await sent[1].ok()
    assert.deepEqual([shown(), told], ['100·5', []])
  })

  test('못 보낸 것을 다시 고쳤으면 옛것이 뒤에 저장되지 않았는지 바로 읽어 본다', async () => {
    const { edits, server, sent, what, told, shown, saved } = await opened()
    server.old = true
    void edits.changeSets(BENCH, 4)
    void edits.changeSets(BENCH, 5)
    await sent[0].cut()
    // 막혔던 둘이 함께 닿아 4가 뒤에 저장됐다
    sent[1].land()
    sent[0].land()
    await sent[1].answer()
    assert.deepEqual(what(), ['벤치 4', '벤치 5', '읽기'])
    await sent[2].ok()
    assert.deepEqual([shown(), saved(), told], ['100·4', '100·4', ['늦게 저장된 변경이 있어 루틴을 다시 맞췄어요']])
  })

  test('로그인이 풀리면 남은 것을 보내지 않고 한 번만 알린다', async () => {
    const { edits, sent, what, told, shown } = await opened()
    const results = [edits.changeSets(BENCH, 4), edits.swap(SQUAT, 201), edits.changeSets(SQUAT, 5)]
    await sent[0].refuse('다시 로그인해주세요', 401)
    assert.deepEqual(await Promise.all(results), [false, false, false])
    assert.deepEqual([what(), told], [['벤치 4'], ['다시 로그인해주세요']])
    assert.deepEqual([shown(), shown(SQUAT)], ['100·3', '200·3'])
  })
})

describe('저장됐는지 모를 때', () => {
  test('저장되고 답만 잃었으면 다시 읽어 확인하고, 실패했다고 하지 않는다', async () => {
    const { edits, sent, told, shown } = await opened()
    const swap = edits.swap(BENCH, 101)
    await sent[0].lose()
    assert.equal(shown(), '100·3')
    await sent[1].ok()
    assert.equal(await swap, true)
    assert.deepEqual([shown(), told], ['101·3', []])
  })

  test('뒤에 보낸 것의 답으로 알면 다시 읽지 않는다', async () => {
    const { edits, sent, what, told, shown } = await opened()
    const removed = edits.remove(BENCH, 100)
    void edits.changeSets(SQUAT, 5)
    await sent[0].lose()
    await sent[1].ok()
    assert.equal(await removed, true)
    assert.deepEqual([what(), told, shown()], [['벤치 빼기', '스쿼트 5'], [], '뺌'])
  })

  test('다시 읽지도 못하면 마지막으로 확인한 것을 보이고, 더 묻지 않는다', async () => {
    const { edits, sent, what, told, shown, saved } = await opened()
    const sets = edits.changeSets(BENCH, 4)
    await sent[0].lose()
    await sent[1].cut()
    assert.equal(await sets, false)
    assert.deepEqual([what(), told, shown()], [['벤치 4', '읽기'], [OFFLINE], '100·3'])
    // 화면은 3이지만 실은 4다. 다시 눌러 돌아온 3도 보낸다
    void edits.changeSets(BENCH, 4)
    void edits.changeSets(BENCH, 3)
    await sent[2].cut()
    await sent[3].ok()
    assert.deepEqual([shown(), saved()], ['100·3', '100·3'])
  })

  test('다시 읽는 사이 새로 고치면 읽던 것은 버린다. 늦게 온 답이 새로 고친 것을 되돌리지 않는다', async () => {
    const { edits, sent, what, shown, saved } = await opened()
    void edits.swap(BENCH, 101)
    await sent[0].cut()
    sent[1].land()
    void edits.changeSets(BENCH, 5)
    await settle()
    assert.deepEqual(what(), ['벤치 →101', '읽기', '벤치 5'])
    await sent[2].ok()
    await sent[1].answer()
    assert.deepEqual([shown(), saved()], ['100·5', '100·5'])
    assert.equal(sent.length, 3)
  })
})

describe('빼기는 확인한 종목만', () => {
  test('기다리는 사이 앞의 교체가 저장됐으면 빼지 않고 알린다', async () => {
    const { edits, sent, what, told, shown, saved } = await opened()
    void edits.swap(BENCH, 101)
    const removed = edits.remove(BENCH, 100)
    await sent[0].ok()
    assert.deepEqual([what(), told, shown(), saved()], [['벤치 →101'], [NOT_THAT_ONE], '101·3', '101·3'])
    assert.equal(await removed, false)
    // 바뀐 종목을 보고 다시 확인하면 뺀다
    const again = edits.remove(BENCH, 101)
    await sent[1].ok()
    assert.deepEqual([await again, saved(), told.length], [true, '뺌', 1])
  })

  test('두 번 바꿔도 마찬가지다. 처음 종목으로 되돌아왔으면 뺀다', async () => {
    const twice = await opened()
    void twice.edits.swap(BENCH, 101)
    void twice.edits.swap(BENCH, 102)
    const removed = twice.edits.remove(BENCH, 100)
    for (let i = 0; i < 2; i++) await twice.sent[i].ok()
    assert.deepEqual([twice.saved(), twice.told], ['102·3', [NOT_THAT_ONE]])
    assert.equal(await removed, false)

    const back = await opened()
    void back.edits.swap(BENCH, 101)
    void back.edits.swap(BENCH, 100)
    const asked = back.edits.remove(BENCH, 100)
    for (let i = 0; i < 3; i++) await back.sent[i].ok()
    assert.deepEqual([await asked, back.saved(), back.told], [true, '뺌', []])
  })

  test('앞의 교체가 거절됐으면 그 종목 그대로다. 더 읽지 않고 뺀다', async () => {
    const { edits, sent, what, told, saved } = await opened()
    void edits.swap(BENCH, 101)
    const removed = edits.remove(BENCH, 100)
    await sent[0].refuse('바꿀 수 없는 종목이에요')
    await sent[1].ok()
    // 뺀 종목이면 못 바꾼 것은 알리지 않는다
    assert.deepEqual([await removed, what(), saved(), told], [true, ['벤치 →101', '벤치 빼기'], '뺌', []])
  })

  test('교체가 저장되고 답만 잃었으면 읽어 보고, 빼지 않는다', async () => {
    const { edits, sent, what, told, saved } = await opened()
    const swap = edits.swap(BENCH, 101)
    const removed = edits.remove(BENCH, 100)
    await sent[0].lose()
    assert.deepEqual(what(), ['벤치 →101', '읽기'])
    await sent[1].ok()
    assert.deepEqual([await swap, await removed, what().length], [true, false, 2])
    assert.deepEqual([told, saved()], [[NOT_THAT_ONE], '101·3'])
  })

  test('교체가 저장되지 않은 것을 읽어서 알았으면 뺀다', async () => {
    const { edits, sent, what, told, saved } = await opened()
    const swap = edits.swap(BENCH, 101)
    const removed = edits.remove(BENCH, 100)
    await sent[0].refuse('서버 오류', 503)
    await sent[1].ok()
    await sent[2].ok()
    assert.deepEqual([await swap, await removed], [false, true])
    assert.deepEqual([what(), told, saved()], [['벤치 →101', '읽기', '벤치 빼기'], ['서버 오류'], '뺌'])
  })

  test('교체가 닿지 못했는데, 뺀 뒤에 늦게 저장됐다고 하지 않는다', async () => {
    const { edits, sent, what, told, saved } = await opened()
    void edits.swap(BENCH, 101)
    const removed = edits.remove(BENCH, 100)
    await sent[0].cut()
    await sent[1].ok()
    await sent[2].ok()
    assert.deepEqual([what(), told, saved()], [['벤치 →101', '읽기', '벤치 빼기'], [OFFLINE], '뺌'])
    assert.equal(await removed, true)
    // 한 번 더 읽어 봐도 조용하다
    await pass(20_000)
    await sent[3].ok()
    assert.deepEqual(told, [OFFLINE])
  })

  test('읽지도 못하면 빼지 않는다. 다시 빼도 읽기부터 한다', async () => {
    const { edits, sent, what, told, saved } = await opened()
    void edits.swap(BENCH, 101)
    const removed = edits.remove(BENCH, 100)
    await sent[0].lose()
    await sent[1].cut()
    assert.deepEqual([what(), told, edits.idle], [['벤치 →101', '읽기'], [OFFLINE], true])
    assert.equal(await removed, false)
    // 화면은 아직 100이라 또 100을 뺀다고 확인한다
    const again = edits.remove(BENCH, 100)
    await sent[2].ok()
    assert.deepEqual([await again, what(), saved()], [false, ['벤치 →101', '읽기', '읽기'], '101·3'])
    assert.deepEqual([told[0], told.at(-1)], [OFFLINE, NOT_THAT_ONE])
  })

  test('교체를 모르는 채로 다른 답이 와서 알았으면 더 읽지 않는다', async () => {
    const { edits, sent, what, saved } = await opened()
    void edits.swap(BENCH, 101)
    void edits.changeSets(SQUAT, 5)
    const removed = edits.remove(BENCH, 100)
    await sent[0].lose()
    await sent[1].ok()
    assert.deepEqual([what(), saved(), saved(SQUAT)], [['벤치 →101', '스쿼트 5'], '101·3', '200·5'])
    assert.equal(await removed, false)
  })

  test('읽는 사이 다른 것을 고쳐도 읽던 것을 버리지 않고, 이어서 보낸다', async () => {
    const { edits, sent, what, told, saved } = await opened()
    void edits.swap(BENCH, 101)
    const removed = edits.remove(BENCH, 100)
    await sent[0].lose()
    for (const n of [4, 5]) void edits.changeSets(SQUAT, n)
    await sent[1].ok()
    await sent[2].ok()
    assert.deepEqual([await removed, what()], [false, ['벤치 →101', '읽기', '스쿼트 5']])
    assert.deepEqual([saved(), saved(SQUAT), told], ['101·3', '200·5', [NOT_THAT_ONE]])
  })

  test('다른 종목의 교체는 기다리지도 가리지도 않는다', async () => {
    const { edits, sent, what, told, saved } = await opened()
    void edits.swap(SQUAT, 201)
    const removed = edits.remove(BENCH, 100)
    await sent[0].lose()
    await sent[1].ok()
    assert.deepEqual([await removed, what(), told], [true, ['스쿼트 →201', '벤치 빼기'], []])
    assert.deepEqual([saved(), saved(SQUAT)], ['뺌', '201·3'])
  })

  test('세트 수가 섞여 있어도 마지막 값만 보내고, 빼지 않는다', async () => {
    const { edits, sent, what, saved, most } = await opened()
    void edits.changeSets(BENCH, 4)
    void edits.swap(BENCH, 101)
    void edits.changeSets(BENCH, 5)
    void edits.changeSets(BENCH, 6)
    const removed = edits.remove(BENCH, 100)
    for (let i = 0; i < 3; i++) await sent[i].ok()
    assert.deepEqual([what(), saved(), most()], [['벤치 4', '벤치 →101', '벤치 6'], '101·6', 1])
    assert.equal(await removed, false)
  })

  test('화면을 닫을 때 앞의 교체를 모르면 빼기는 보내지 않는다. 나머지는 보낸다', async () => {
    const { all, edits, sent, what, told, saved } = await opened()
    void edits.swap(BENCH, 101)
    const removed = edits.remove(BENCH, 100)
    void edits.changeSets(SQUAT, 5)
    all.sendNow()
    assert.deepEqual(what(), ['벤치 →101', '스쿼트 5'])
    // 닫히지 않고 돌아왔다
    await sent[1].ok()
    await sent[0].ok()
    await sent[2].ok()
    await sent[3].ok()
    assert.deepEqual([await removed, what()], [false, ['벤치 →101', '스쿼트 5', '읽기', '읽기']])
    assert.deepEqual([saved(), saved(SQUAT), told], ['101·3', '200·5', [NOT_THAT_ONE]])
  })

  test('화면을 닫을 때 교체와 상관없는 빼기는 보낸다', async () => {
    const { all, edits, what } = await opened()
    void edits.changeSets(BENCH, 4)
    void edits.swap(SQUAT, 201)
    void edits.remove(BENCH, 100)
    void edits.remove(SQUAT, 200)
    all.sendNow()
    assert.deepEqual(what(), ['벤치 4', '스쿼트 →201', '벤치 빼기'])
  })

  test('뒤에 선 교체가 닫히며 먼저 나갔으면 빼지 않는다', async () => {
    const { all, edits, sent, what, saved } = await opened()
    void edits.swap(BENCH, 101)
    void edits.remove(BENCH, 100)
    void edits.swap(BENCH, 102)
    all.sendNow()
    assert.deepEqual(what(), ['벤치 →101', '벤치 →102'])
    // 읽은 것은 둘 다 저장되기 전이다
    await sent[0].cut()
    await sent[2].ok()
    await sent[1].ok()
    await sent[3].ok()
    assert.deepEqual([what().includes('벤치 빼기'), saved()], [false, '102·3'])
  })
})

/** 서버는 뺀 종목도 removed로 남겨 늘 모든 항목을 준다. 그래서 이런 답은 우리 서버의 것이 아니다 */
describe('답에 있어야 할 항목이 없을 때', () => {
  type Edits = Awaited<ReturnType<typeof opened>>['edits']
  const KINDS: [string, (edits: Edits) => Promise<boolean>, string][] = [
    ['교체', (edits) => edits.swap(BENCH, 101), '101·3'],
    ['세트', (edits) => edits.changeSets(BENCH, 5), '100·5'],
    ['빼기', (edits) => edits.remove(BENCH, 100), '뺌'],
  ]
  const MISSING: [string, number[]][] = [
    ['항목이 하나도 없음', []],
    ['고친 항목만 없음', [SQUAT]],
    ['다른 항목이 없음', [BENCH]],
  ]
  for (const [kind, edit, after] of KINDS)
    for (const [missing, left] of MISSING) {
      test(`${kind}, ${missing} — 저장됐으면 읽어서 맞춘다`, async () => {
        const { edits, sent, what, told, shown } = await opened()
        const done = edit(edits)
        sent[0].land()
        await sent[0].only(left)
        assert.deepEqual([what().slice(1), shown(SQUAT)], [['읽기'], '200·3'])
        await sent[1].ok()
        assert.deepEqual([await done, shown(), shown(SQUAT), told], [true, after, '200·3', []])
      })

      test(`${kind}, ${missing} — 저장되지 않았으면 저장됐다고 하지 않는다`, async () => {
        const { edits, sent, told, shown } = await opened()
        const done = edit(edits)
        await sent[0].only(left)
        await sent[1].ok()
        assert.deepEqual([await done, shown(), shown(SQUAT), told], [false, '100·3', '200·3', [UNREADABLE]])
      })
    }

  test('다시 읽은 것도 그러면 마지막으로 확인한 것을 그대로 보인다', async () => {
    const { edits, sent, what, told, shown } = await opened()
    const done = edits.changeSets(BENCH, 5)
    sent[0].land()
    await sent[0].only([])
    await sent[1].only([])
    assert.deepEqual([await done, what(), told], [false, ['벤치 5', '읽기'], [UNREADABLE]])
    assert.deepEqual([shown(), shown(SQUAT)], ['100·3', '200·3'])
  })

  test('기다리던 것은 차례대로 나가고, 뒤의 답으로 앞의 것이 저장됐는지 안다', async () => {
    const { edits, sent, what, told, shown } = await opened()
    const done = [edits.changeSets(BENCH, 5), edits.swap(SQUAT, 201), edits.changeSets(SQUAT, 4)]
    sent[0].land()
    await sent[0].only([])
    assert.deepEqual([shown(), shown(SQUAT)], ['100·5', '200·4'])
    await sent[1].ok()
    await sent[2].ok()
    assert.deepEqual([await Promise.all(done), what()], [[true, true, true], ['벤치 5', '스쿼트 →201', '스쿼트 4']])
    assert.deepEqual([shown(), shown(SQUAT), told], ['100·5', '201·4', []])
  })

  test('교체의 답이 그러면 뒤의 빼기는 읽어 보고 정한다', async () => {
    const { edits, sent, what, saved } = await opened()
    void edits.swap(BENCH, 101)
    const removed = edits.remove(BENCH, 100)
    sent[0].land()
    await sent[0].only([SQUAT])
    await sent[1].ok()
    assert.deepEqual([await removed, what(), saved()], [false, ['벤치 →101', '읽기'], '101·3'])
  })

  test('새로 읽은 것이 그러면 부른 쪽이 알고, 보던 것은 그대로다', async () => {
    const { edits, sent, shown } = await opened()
    const read = assert.rejects(edits.refresh(), { message: UNREADABLE })
    await sent[0].only([SQUAT])
    await read
    assert.deepEqual([shown(), shown(SQUAT)], ['100·3', '200·3'])
  })

  test('처음부터 빈 루틴은 그대로 읽는다. 항목이 늘어도 된다', async () => {
    const r = rig()
    r.edits.watch(r.view)
    for (const items of [[], [], [BENCH, SQUAT]]) {
      const read = r.edits.refresh()
      await r.last().only(items)
      await read
      assert.equal(r.screen.routine?.items.length, items.length)
    }
    assert.deepEqual(r.told, [])
  })

  test('모두 뺀 루틴은 뺀 종목이 들어 있어 그대로 읽는다', async () => {
    const { edits, sent, told, shown } = await opened()
    const done = [edits.remove(BENCH, 100), edits.remove(SQUAT, 200)]
    await sent[0].ok()
    await sent[1].ok()
    const read = edits.refresh()
    await sent[2].ok()
    await read
    assert.deepEqual([await Promise.all(done), shown(), shown(SQUAT), told], [[true, true], '뺌', '뺌', []])
  })

  test('다른 기기에서 뺀 종목이면 더 고칠 것이 없다', async () => {
    const { edits, sent, what, told, shown } = await opened()
    const done = edits.changeSets(BENCH, 5)
    void edits.remove(BENCH, 100)
    sent[0].land()
    await sent[0].lose()
    await sent[1].ok()
    assert.deepEqual([await done, what(), told, shown()], [true, ['벤치 5', '벤치 빼기'], [], '뺌'])
  })
})

describe('시간 제한', () => {
  test('10초 안에 답이 없으면 다음 것을 보낸다', async () => {
    const { edits, sent, what, told, shown } = await opened()
    void edits.changeSets(BENCH, 4)
    void edits.changeSets(SQUAT, 5)
    await pass(9_999)
    assert.deepEqual(what(), ['벤치 4'])
    await pass(1)
    assert.deepEqual(what(), ['벤치 4', '스쿼트 5'])
    // 서버는 처리하고 있었다. 저장된 것이 보이고 실패했다고 하지 않는다
    sent[0].land()
    await sent[1].ok()
    assert.deepEqual([shown(), shown(SQUAT), told], ['100·4', '200·5', []])
  })

  test('예전 서버는 늦게 닿은 옛 요청을 막지 못한다. 알아채고 서버의 것을 보인다', async () => {
    const { edits, server, sent, what, told, shown, saved } = await opened()
    server.old = true
    void edits.changeSets(BENCH, 4)
    await pass(10_000)
    await sent[1].ok()
    assert.deepEqual([shown(), told], ['100·3', [OFFLINE]])
    await pass(1_000)
    void edits.changeSets(BENCH, 5)
    await sent[2].ok()
    await sent[3].ok()
    // 15초에 4가 닿는다. 화면은 아직 모른다
    await pass(4_000)
    sent[0].land()
    assert.deepEqual([shown(), saved()], ['100·5', '100·4'])
    await pass(16_000)
    await sent[4].ok()
    assert.deepEqual(what(), ['벤치 4', '읽기', '벤치 5', '읽기', '읽기'])
    assert.deepEqual([shown(), told[1]], ['100·4', '늦게 저장된 변경이 있어 루틴을 다시 맞췄어요'])
    await pass(600_000)
    assert.equal(sent.length, 5)
  })

  test('늦게 닿지 않았으면 조용하고, 그 확인은 못 읽어도 한 번뿐이다', async () => {
    for (const end of ['ok', 'cut'] as const) {
      const { edits, sent, told, shown } = await opened()
      void edits.changeSets(BENCH, 4)
      await sent[0].cut()
      await sent[1].ok()
      await pass(20_000)
      assert.equal(sent.length, 3)
      await sent[2][end]()
      await pass(600_000)
      assert.deepEqual([sent.length, shown(), told], [3, '100·3', [OFFLINE]])
    }
  })

  test('거절된 것은 늦게 닿을 일이 없어 더 읽지 않는다', async () => {
    const { edits, sent } = await opened()
    void edits.changeSets(BENCH, 4)
    await sent[0].refuse('안 돼요')
    await sent[1].ok()
    await pass(600_000)
    assert.equal(sent.length, 2)
  })

  test('처음 여는 것은 제한하지 않는다', async () => {
    const { edits, view, sent, shown } = rig()
    edits.watch(view)
    void edits.refresh()
    await pass(60_000)
    await sent[0].ok()
    assert.equal(shown(), '100·3')
  })
})

describe('화면 옮기기', () => {
  test('떠나도 이어서 보내고, 돌아오면 고친 모습부터 보인다', async () => {
    const { all, edits, view, leave, sent, what, shown, screen } = await opened()
    void edits.changeSets(BENCH, 4)
    void edits.changeSets(SQUAT, 5)
    leave()
    screen.routine = null
    await sent[0].ok()
    assert.equal(screen.routine, null)
    assert.equal(all.of(TODAY), edits)
    assert.equal(all.of(TODAY).now!.items[1].plannedSets, 5)
    edits.watch(view)
    void edits.refresh()
    assert.deepEqual([shown(), shown(SQUAT)], ['100·4', '200·5'])
    // 고치는 중인 답으로 이미 알았으니 읽지 않는다
    await sent[1].ok()
    assert.deepEqual(what(), ['벤치 4', '스쿼트 5'])
  })

  test('다 끝난 줄은 버린다. 다시 열면 새로 읽는다', async () => {
    const { all, edits, leave, sent } = await opened()
    void edits.changeSets(BENCH, 4)
    leave()
    await sent[0].ok()
    assert.notEqual(all.of(TODAY), edits)
    assert.equal(all.of(TODAY).now, undefined)
  })

  test('떠난 뒤 실패하면 무엇을 못 했는지 말한다. 늦게 닿았는지는 보지 않는다', async () => {
    const { edits, leave, sent, told } = await opened()
    void edits.changeSets(BENCH, 4)
    void edits.swap(SQUAT, 100)
    leave()
    await sent[0].cut()
    await sent[1].refuse('이미 오늘 루틴에 있는 종목입니다.')
    await sent[2].ok()
    assert.deepEqual(told, ['바꾼 루틴을 저장하지 못했어요', '이미 오늘 루틴에 있는 종목입니다.'])
    await pass(600_000)
    assert.equal(sent.length, 3)
  })

  test('저장이 끝나길 기다린다. 넘으면 그만 기다리고, 읽기만 하는 중이면 기다리지 않는다', async () => {
    const { all, edits, sent } = await opened()
    assert.equal(await all.settled(3_000), true)
    void edits.refresh()
    assert.equal(await all.settled(3_000), true)

    void edits.changeSets(BENCH, 4)
    void edits.changeSets(SQUAT, 5)
    const early = all.settled(3_000)
    let saved = false
    void all.settled().then(() => (saved = true))
    await pass(3_000)
    assert.equal(await early, false)
    await sent[1].ok()
    assert.equal(saved, false)
    await sent[2].ok()
    assert.equal(saved, true)
  })

  test('저장됐는지 모르는 동안에도 기다린다', async () => {
    const { all, edits, sent } = await opened()
    void edits.changeSets(BENCH, 4)
    let saved = false
    void all.settled().then(() => (saved = true))
    await sent[0].lose()
    assert.equal(saved, false)
    await sent[1].ok()
    assert.equal(saved, true)
  })

  test('차례를 기다리느라 보내지 않은 것이 있는지 안다. 보낸 것은 세지 않는다', async () => {
    const { all, edits, sent } = await opened()
    assert.equal(all.hasUnsent, false)
    void edits.changeSets(BENCH, 4)
    assert.equal(all.hasUnsent, false)
    void edits.swap(SQUAT, 201)
    assert.equal(all.hasUnsent, true)
    await sent[0].ok()
    assert.equal(all.hasUnsent, false)
    await sent[1].ok()
    assert.equal(all.hasUnsent, false)
  })

  test('못 읽으면 부른 쪽이 안다', async () => {
    const { edits, view, sent } = rig()
    edits.watch(view)
    const reading = edits.refresh()
    const failed = assert.rejects(reading, (err) => err instanceof ApiError && err.status === 404)
    await sent[0].refuse('루틴을 찾을 수 없습니다.', 404)
    await failed
  })
})

describe('화면 닫기', () => {
  test('기다리던 것을 한 번씩만 보낸다', async () => {
    const { all, edits, sent, what, shown, saved, told } = await opened()
    void edits.changeSets(BENCH, 4)
    void edits.changeSets(BENCH, 5)
    void edits.swap(SQUAT, 201)
    all.sendNow()
    all.sendNow()
    assert.deepEqual(what(), ['벤치 4', '벤치 5', '스쿼트 →201'])
    // 차례대로 보낸 것은 시간이 다 되면 그만둘 수 있어야 한다
    assert.deepEqual(sent.map((it) => it.keepalive), [false, true, true])
    // 닫히지 않고 돌아왔다. 차례 없이 보냈으니 읽어서 맞춘다
    for (let i = 0; i < 3; i++) await sent[i].ok()
    await sent[3].ok()
    assert.equal(sent.length, 4)
    assert.deepEqual([shown(), shown(SQUAT), saved(), told], ['100·5', '201·3', '100·5', []])
  })

  test('예전 서버에 먼저 보낸 것이 나중에 저장됐으면 저장된 것을 보이고 알린다', async () => {
    const { all, edits, server, sent, shown, saved, told } = await opened()
    server.old = true
    void edits.changeSets(BENCH, 4)
    void edits.changeSets(BENCH, 5)
    all.sendNow()
    sent[1].land()
    sent[0].land()
    await sent[0].answer()
    await sent[1].answer()
    await sent[2].ok()
    assert.deepEqual([shown(), saved(), told], ['100·4', '100·4', ['바꾼 루틴을 저장하지 못했어요']])
  })

  test('보낸 것만 있으면 하던 대로다', async () => {
    const { all, edits, sent } = await opened()
    void edits.changeSets(BENCH, 4)
    all.sendNow()
    await sent[0].ok()
    assert.equal(sent.length, 1)
  })
})

describe('다른 계정', () => {
  test('보내지 않은 것은 버리고, 보낸 것의 답도 쓰지 않는다', async () => {
    const { all, edits, sent, what, told, shown } = await opened()
    void edits.changeSets(BENCH, 4)
    void edits.changeSets(SQUAT, 5)
    let saved = false
    void all.settled().then(() => (saved = true))
    all.drop()
    await settle()
    assert.equal(saved, true)
    await sent[0].cut()
    await pass(600_000)
    assert.deepEqual([what(), told, shown()], [['벤치 4'], [], '100·4'])
    assert.notEqual(all.of(TODAY), edits)
  })
})

/** 결정 기록 D-43. 다른 창·기기에서 바꾼 것과 늦게 닿은 옛 요청을 서버가 가린다 */
describe('고칠 때 보던 값', () => {
  const expected = (sent: Sent[]) => sent.filter((it) => !it.what.startsWith('읽기')).map((it) => `${it.what} (${it.expected})`)

  test('확인한 값과 함께 보낸다. 세트는 종목도, 교체·빼기는 종목만', async () => {
    const { edits, sent } = await opened()
    void edits.changeSets(BENCH, 4)
    void edits.swap(BENCH, 101)
    void edits.changeSets(BENCH, 5)
    void edits.remove(SQUAT, 200)
    for (let i = 0; i < 4; i++) await sent[i].ok()
    assert.deepEqual(expected(sent), ['벤치 4 (100/3)', '벤치 →101 (100)', '벤치 5 (101/4)', '스쿼트 빼기 (200)'])
  })

  test('저장됐는지 모르는 내 값도 받아들이고, 알게 되면 잊는다', async () => {
    const { edits, sent, shown, saved, told } = await opened()
    void edits.changeSets(BENCH, 4)
    void edits.changeSets(BENCH, 5)
    await sent[0].cut()
    // 4가 뒤늦게 저장됐어도 5는 거절되지 않는다
    sent[0].land()
    await sent[1].ok()
    await sent[2].ok()
    assert.deepEqual([shown(), saved(), told], ['100·5', '100·5', []])
    void edits.changeSets(BENCH, 6)
    await sent[3].ok()
    assert.deepEqual(expected(sent), ['벤치 4 (100/3)', '벤치 5 (100/3,4)', '벤치 6 (100/5)'])
  })

  test('여럿이 저장됐는지 모르면 모두 받아들인다. 거절된 것은 넣지 않는다', async () => {
    const { edits, sent } = await opened()
    void edits.changeSets(BENCH, 4)
    void edits.changeSets(BENCH, 5)
    await sent[0].cut()
    void edits.changeSets(BENCH, 6)
    await sent[1].cut()
    void edits.changeSets(BENCH, 7)
    await sent[2].refuse('안 돼요')
    await sent[3].ok()
    assert.deepEqual(expected(sent), ['벤치 4 (100/3)', '벤치 5 (100/3,4)', '벤치 6 (100/3,5,4)', '벤치 7 (100/3,5,4)'])
  })

  test('늦게 닿은 옛 요청은 새로 고친 것을 덮지 못한다', async () => {
    const { edits, sent, told, shown, saved } = await opened()
    void edits.changeSets(BENCH, 4)
    await pass(10_000)
    await sent[1].ok()
    void edits.changeSets(BENCH, 5)
    await sent[2].ok()
    await sent[3].ok()
    sent[0].land()
    await pass(20_000)
    await sent[4].ok()
    assert.deepEqual([shown(), saved(), told], ['100·5', '100·5', [OFFLINE]])
  })

  test('못 보낸 교체와 세트가 어떤 조합으로 저장됐든 다음 것은 받아들인다', async () => {
    for (const [swapped, sets, state] of [[0, 0, '102·6'], [1, 0, '102·6'], [0, 1, '102·6'], [1, 1, '102·6']] as const) {
      const { edits, sent, saved, told } = await opened()
      void edits.swap(BENCH, 101)
      void edits.changeSets(BENCH, 5)
      await sent[0].cut()
      await sent[1].cut()
      void edits.swap(BENCH, 102)
      void edits.changeSets(BENCH, 6)
      if (swapped) sent[0].land()
      if (sets) sent[1].land()
      await settle()
      const [swap, set] = sent.slice(3)
      assert.equal(swap.expected, '100,101')
      await swap.ok()
      await (set ?? sent[4]).ok()
      assert.deepEqual([saved(), told], [state, []])
    }
  })

  test('남이 바꾼 것을 읽고 나면 앞의 종목이나 세트 수와 섞어 받아들이지 않는다', async () => {
    const { edits, elsewhere, sent } = await opened()
    elsewhere({ exercise: 150, sets: 8 })
    void edits.refresh()
    await sent[0].ok()
    void edits.changeSets(BENCH, 5)
    assert.equal(sent[1].expected, '150/8')
  })

  test('다른 종목과 다른 루틴의 값은 섞이지 않는다', async () => {
    const { all, edits, sent } = await opened()
    const other = all.of(2)
    other.watch({ show: () => undefined, tell: () => undefined })
    void other.refresh()
    await sent[0].ok()
    void edits.changeSets(BENCH, 4)
    void edits.swap(SQUAT, 201)
    await sent[1].cut()
    void other.changeSets(BENCH, 6)
    void edits.changeSets(SQUAT, 7)
    await sent[2].cut()
    assert.deepEqual(expected(sent), ['벤치 4 (100/3)', '스쿼트 →201 (200)', '벤치 6 (100/3)', '스쿼트 7 (200,201/3)'])
  })

  test('못 보낸 것이 아무리 많아도 열 개까지만 보낸다. 확인한 값은 늘 들어간다', async () => {
    const { edits, sent, what, last } = await opened()
    for (let i = 1; i <= 12; i++) {
      void edits.swap(BENCH, 100 + i)
      await last().cut()
      assert.equal(what().at(-1), '읽기')
      await last().ok()
    }
    const lists = sent.filter((it) => it.expected).map((it) => it.expected.split(','))
    assert.deepEqual(lists.map((it) => it[0]), Array(12).fill('100'))
    assert.deepEqual(lists.at(-1), ['100', '111', '110', '109', '108', '107', '106', '105', '104', '103'])
  })
})

describe('그사이 남이 바꾼 것', () => {
  test('세트와 교체는 저장하지 않고, 한 번 읽어 맞춘다. 다시 보내지 않는다', async () => {
    for (const [theirs, after] of [[{ sets: 8 }, '100·8'], [{ exercise: 150 }, '150·3'], [{ removed: true }, '뺌']] as const) {
      const { edits, elsewhere, sent, what, told, shown, saved } = await opened()
      elsewhere(theirs)
      const done = edits.changeSets(BENCH, 4)
      await sent[0].ok()
      await sent[1].ok()
      assert.deepEqual([await done, what(), told], [false, ['벤치 4', '읽기'], [CHANGED_AND_READ]])
      assert.deepEqual([shown(), saved(), edits.idle], [after, after, true])
    }
    const { edits, elsewhere, sent, told, saved } = await opened()
    elsewhere({ exercise: 150 })
    const done = edits.swap(BENCH, 101)
    await sent[0].ok()
    await sent[1].ok()
    assert.deepEqual([await done, saved(), told], [false, '150·3', [CHANGED_AND_READ]])
    // 바뀐 것을 보고 다시 고치면 저장된다
    void edits.swap(BENCH, 101)
    await sent[2].ok()
    assert.deepEqual([saved(), sent.length], ['101·3', 3])
  })

  test('빼기는 확인한 종목일 때만. 세트 수만 바뀌었으면 뺀다', async () => {
    const { edits, elsewhere, sent, what, told, shown, saved } = await opened()
    elsewhere({ exercise: 150 })
    const removed = edits.remove(BENCH, 100)
    await sent[0].ok()
    await sent[1].ok()
    assert.deepEqual([await removed, what(), told], [false, ['벤치 빼기', '읽기'], [NOT_THAT_ONE]])
    assert.deepEqual([shown(), saved()], ['150·3', '150·3'])
    elsewhere({ sets: 8 })
    const again = edits.remove(BENCH, 150)
    await sent[2].ok()
    assert.deepEqual([await again, saved(), told.length], [true, '뺌', 1])
  })

  test('다른 종목을 고친 답으로 알게 돼도, 보던 것이 아니면 보내지 않는다', async () => {
    const edits: [string, (edits: Awaited<ReturnType<typeof opened>>['edits']) => Promise<boolean>, string][] = [
      ['세트', (it) => it.changeSets(BENCH, 5), CHANGED_AND_READ],
      ['교체', (it) => it.swap(BENCH, 101), CHANGED_AND_READ],
      ['빼기', (it) => it.remove(BENCH, 100), NOT_THAT_ONE],
    ]
    for (const [, edit, notice] of edits) {
      const { edits, elsewhere, sent, what, told, shown, saved } = await opened()
      void edits.changeSets(SQUAT, 4)
      const done = edit(edits)
      elsewhere({ exercise: 150, sets: 8 })
      await sent[0].ok()
      assert.deepEqual([await done, what(), told], [false, ['스쿼트 4'], [notice]])
      assert.deepEqual([shown(), saved(), saved(SQUAT)], ['150·8', '150·8', '200·4'])
    }
  })

  test('누른 세트 수를 그사이 바뀐 다른 종목에 보이지 않는다', async () => {
    const { edits, elsewhere, sent, shown, screen } = await opened()
    void edits.changeSets(SQUAT, 4)
    void edits.swap(SQUAT, 201)
    void edits.changeSets(BENCH, 5)
    assert.equal(shown(), '100·5')
    elsewhere({ exercise: 150 })
    await sent[0].ok()
    // 스쿼트 교체를 기다리는 중이다
    assert.deepEqual([sent.length, shown(), screen.routine!.totalSets], [2, '150·3', 7])
  })

  test('세트 수가 우연히 같아도 다른 종목이면 저장됐다고 하지 않는다', async () => {
    const { edits, elsewhere, sent, told, shown } = await opened()
    const done = edits.changeSets(BENCH, 5)
    await sent[0].cut()
    elsewhere({ exercise: 150, sets: 5 })
    await sent[1].ok()
    assert.deepEqual([await done, shown(), told], [false, '150·5', [OFFLINE]])
  })

  test('이미 바라던 대로면 조용하다', async () => {
    const { edits, elsewhere, sent, told, shown } = await opened()
    elsewhere({ sets: 5 })
    const sets = edits.changeSets(BENCH, 5)
    await sent[0].ok()
    elsewhere({ exercise: 150 }, SQUAT)
    const swap = edits.swap(SQUAT, 201)
    sent[1].land()
    elsewhere({ exercise: 201 }, SQUAT)
    await sent[1].answer()
    await sent[2].ok()
    assert.deepEqual([await sets, await swap, shown(), shown(SQUAT), told], [true, true, '100·5', '201·3', []])
  })

  test('저장되고 답을 잃은 사이 남이 또 바꿨으면 그것을 보인다', async () => {
    const { edits, elsewhere, sent, told, shown } = await opened()
    void edits.changeSets(BENCH, 5)
    await sent[0].lose()
    elsewhere({ sets: 8 })
    await sent[1].ok()
    assert.deepEqual([shown(), told], ['100·8', [OFFLINE]])
  })

  test('읽지 못했으면 다시 불러왔다고 하지 않는다. 떠난 화면도 마찬가지다', async () => {
    for (const left of [false, true]) {
      const { edits, elsewhere, leave, sent, told, shown } = await opened()
      elsewhere({ sets: 8 })
      void edits.changeSets(BENCH, 5)
      if (left) leave()
      await sent[0].ok()
      await sent[1][left ? 'ok' : 'cut']()
      assert.deepEqual([told, edits.idle], [[CHANGED], true])
      if (left) continue
      // 화면은 옛것이라 다시 눌러도 덮지 못한다
      assert.equal(shown(), '100·3')
      void edits.changeSets(BENCH, 4)
      await sent[2].ok()
      await sent[3].ok()
      assert.deepEqual([shown(), told], ['100·8', [CHANGED, CHANGED_AND_READ]])
    }
  })

  test('떠난 뒤 답도 못 받고 읽지도 못하면, 저장됐는지 모른다고 한다', async () => {
    const { edits, leave, sent, told } = await opened()
    void edits.changeSets(BENCH, 5)
    leave()
    await sent[0].lose()
    await sent[1].cut()
    assert.deepEqual(told, [NOT_SURE])
  })
})

describe('그사이 바뀐 것을 다시 읽는 동안', () => {
  /** 남이 벤치를 바꿔 {@code edit}가 거절되고, 다시 읽는 중이다 */
  async function refused(edit: (edits: Awaited<ReturnType<typeof opened>>['edits']) => void, theirs = { exercise: 100, sets: 8 }) {
    const r = await opened()
    r.elsewhere(theirs)
    edit(r.edits)
    await r.sent[0].ok()
    assert.equal(r.last().what, '읽기')
    return r
  }

  test('다른 종목을 고치면 그 답으로 알고, 둘 다 맞게 끝난다', async () => {
    const { edits, sent, what, told, shown, saved } = await refused((it) => void it.changeSets(BENCH, 4))
    const other = edits.changeSets(SQUAT, 6)
    await settle()
    await sent[2].ok()
    assert.deepEqual([await other, what()], [true, ['벤치 4', '읽기', '스쿼트 6']])
    assert.deepEqual([shown(), shown(SQUAT), saved(SQUAT), told], ['100·8', '200·6', '200·6', [CHANGED_AND_READ]])
    assert.equal(edits.idle, true)
  })

  test('같은 종목을 또 누르면 그것도 거절되고 한 번만 알린다. 읽기를 되풀이하지 않는다', async () => {
    const { edits, sent, what, told, shown } = await refused((it) => void it.changeSets(BENCH, 4))
    void edits.changeSets(BENCH, 5)
    void edits.changeSets(BENCH, 6)
    await settle()
    await sent[2].ok()
    await settle()
    for (let i = 3; i < sent.length; i++) await sent[i].ok()
    await pass(600_000)
    assert.deepEqual(what(), ['벤치 4', '읽기', '벤치 6', '읽기'])
    assert.deepEqual([shown(), told, edits.idle], ['100·8', [CHANGED_AND_READ], true])
    void edits.changeSets(BENCH, 9)
    await sent[4].ok()
    assert.equal(shown(), '100·9')
  })

  test('세트가 거절된 뒤 바꾼 종목은 저장된다', async () => {
    const { edits, sent, told, saved } = await refused((it) => void it.changeSets(BENCH, 4))
    void edits.swap(BENCH, 101)
    await settle()
    await sent[2].ok()
    // 바꾼 것은 저장됐지만 세트 수는 남이 바꾼 그대로다
    assert.deepEqual([saved(), told], ['101·8', [CHANGED_AND_READ]])
  })

  test('교체가 거절된 뒤 원래 종목을 빼면 빼지 않고, 그것만 알린다', async () => {
    const { edits, sent, told, saved } = await refused((it) => void it.swap(BENCH, 101), { exercise: 150, sets: 3 })
    const removed = edits.remove(BENCH, 100)
    await settle()
    await sent[2].ok()
    await sent[3].ok()
    assert.deepEqual([await removed, saved(), told], [false, '150·3', [NOT_THAT_ONE]])
  })

  test('세트가 거절된 뒤 빼면 뺀다. 못 바꾼 세트 수는 말하지 않는다', async () => {
    const { edits, sent, told, saved } = await refused((it) => void it.changeSets(BENCH, 4))
    const removed = edits.remove(BENCH, 100)
    await settle()
    await sent[2].ok()
    assert.deepEqual([await removed, saved(), told], [true, '뺌', []])
  })

  test('다른 루틴으로 가도 이어서 읽고 끝낸다. 다른 계정이 되면 알리지 않는다', async () => {
    const left = await refused((it) => void it.changeSets(BENCH, 4))
    left.leave()
    await left.last().ok()
    assert.deepEqual([left.told, left.edits.idle, left.all.of(TODAY) === left.edits], [[CHANGED], true, false])

    const out = await refused((it) => void it.changeSets(BENCH, 4))
    out.all.drop()
    await settle()
    await pass(600_000)
    assert.deepEqual([out.told, out.sent.length], [[], 2])
    // 앞 사람이 못 보낸 값은 남지 않는다
    const next = out.all.of(TODAY)
    next.watch({ show: () => undefined, tell: () => undefined })
    void next.refresh()
    await out.last().ok()
    void next.changeSets(BENCH, 5)
    assert.equal(out.last().expected, '100/8')
  })

  test('그 읽기로 내 것이 늦게 저장된 것까지 알아도 한 번만 알린다', async () => {
    const { edits, elsewhere, sent, told, shown } = await opened()
    void edits.changeSets(BENCH, 4)
    await sent[0].cut()
    await sent[1].ok()
    sent[0].land()
    elsewhere({ sets: 8 }, SQUAT)
    void edits.changeSets(SQUAT, 5)
    await sent[2].ok()
    await sent[3].ok()
    assert.deepEqual([shown(), shown(SQUAT), told], ['100·4', '200·8', [OFFLINE, CHANGED_AND_READ]])
  })
})

describe('남이 뺀 종목', () => {
  test('고친 것이 저장되지 않았다고 알린다. 나도 뺀 것이면 조용하다', async () => {
    const theirs = await opened()
    theirs.elsewhere({ removed: true })
    void theirs.edits.changeSets(SQUAT, 4)
    const done = theirs.edits.changeSets(BENCH, 5)
    await theirs.sent[0].ok()
    assert.deepEqual([await done, theirs.told, theirs.sent.length], [false, [CHANGED_AND_READ], 1])

    const both = await opened()
    both.elsewhere({ removed: true })
    const removed = both.edits.remove(BENCH, 100)
    await both.sent[0].ok()
    assert.deepEqual([await removed, both.told, both.sent.length], [true, [], 1])
  })

  test('뺀 답을 잃은 뒤 다른 답도 못 받아도, 뺀 종목을 두고 바뀌었다고 하지 않는다', async () => {
    const { edits, sent, what, told } = await opened()
    void edits.remove(BENCH, 100)
    void edits.changeSets(SQUAT, 4)
    const again = edits.remove(BENCH, 100)
    const sets = edits.changeSets(BENCH, 5)
    await sent[0].ok()
    await sent[1].lose()
    await sent[2].ok()
    assert.deepEqual([await again, await sets, what(), told], [true, true, ['벤치 빼기', '스쿼트 4', '읽기'], []])
  })
})

test('어느 종목일 수 있는지 — 보이는 종목과, 저장됐는지 모르는 내 교체', async () => {
  const { edits, elsewhere, sent } = await opened()
  assert.deepEqual(edits.exercisesOf(BENCH), [100])
  void edits.swap(BENCH, 101)
  assert.deepEqual([edits.exercisesOf(BENCH), edits.exercisesOf(SQUAT)], [[100, 101], [200]])
  await sent[0].ok()
  assert.deepEqual(edits.exercisesOf(BENCH), [101])
  elsewhere({ exercise: 150 })
  void edits.refresh()
  await sent[1].ok()
  assert.deepEqual(edits.exercisesOf(BENCH), [150])
})

describe('닫으며 한꺼번에 보낸 것', () => {
  test('어느 순서로 저장돼도 마지막에 고친 대로다', async () => {
    const orders = [[0, 1, 2, 3], [3, 2, 1, 0], [0, 3, 2, 1], [2, 0, 3, 1]]
    for (const order of orders) {
      const { all, edits, sent, what, saved } = await opened()
      void edits.changeSets(SQUAT, 9)
      void edits.changeSets(BENCH, 4)
      void edits.swap(BENCH, 101)
      void edits.swap(BENCH, 102)
      all.sendNow()
      assert.deepEqual(what(), ['스쿼트 9', '벤치 4', '벤치 →101', '벤치 →102'])
      for (const i of order) sent[i].land()
      assert.deepEqual([saved(), saved(SQUAT)], ['102·4', '200·9'], `${order}`)
    }
  })

  test('빼기도 확인한 종목과 함께 보낸다. 남이 바꿨으면 빼지 않는다', async () => {
    const { all, edits, elsewhere, sent, saved } = await opened()
    void edits.changeSets(SQUAT, 9)
    void edits.remove(BENCH, 100)
    elsewhere({ exercise: 150 })
    all.sendNow()
    assert.deepEqual([sent[1].what, sent[1].expected, sent[1].keepalive], ['벤치 빼기', '100', true])
    sent[1].land()
    assert.equal(saved(), '150·3')
  })
})

/**
 * 순서를 손으로 정하지 않고 섞는다. 값이 모두 달라 어디서 온 값인지 알 수 있다 — 남이 바꾼 종목은 300번대, 세트 수는 1000번대다. 남의 값이
 * 화면에 보인 적 없는데 그 위에 저장되면 안 된다.
 */
test('아무렇게나 섞여도 못 본 남의 것을 덮거나 빼지 않고, 끝나면 화면과 서버가 같다', async () => {
  for (let seed = 1; seed <= 300; seed++) {
    let state = seed
    const pick = (n: number) => ((state = (state * 48271) % 2147483647), state % n)
    const r = await opened()
    const items = [BENCH, SQUAT]
    /** 고칠 때 그 항목에서 본 적 있는 남의 값 */
    const seenBy = new Map<string, Set<number>>()
    const seen = new Map(items.map((id) => [id, new Set<number>()]))
    const show = r.view.show
    r.view.show = (routine) => {
      show(routine)
      for (const it of routine.items) seen.get(it.id)!.add(it.exerciseId).add(it.plannedSets)
    }
    r.view.show(r.edits.now!)
    const landed = new Set<Sent>()
    const open = new Set<Sent>()
    let known = 0
    const land = (it: Sent) => {
      if (landed.has(it)) return
      landed.add(it)
      const itemId = it.what.startsWith('벤치') ? BENCH : SQUAT
      const before = r.saved(itemId)
      it.land()
      if (r.saved(itemId) === before || it.what === '읽기') return
      const [exercise, sets] = before.split('·').map(Number)
      const was = seenBy.get(it.what)
      const note = `${seed}: ${before}에 ${it.what} (${it.expected})`
      if (it.what.endsWith('빼기')) assert.equal(`${exercise}`, it.expected, note)
      else {
        assert.ok(exercise < 300 || exercise >= 400 || was!.has(exercise), note)
        assert.ok(it.what.includes('→') || sets < 1000 || was!.has(sets), note)
      }
    }
    for (let step = 1; step <= 14; step++) {
      const itemId = items[pick(2)]
      const now = r.edits.now!.items.find((it) => it.id === itemId)!
      const act = pick(10)
      const mark = (what: string) => seenBy.set(`${name(itemId)} ${what}`, new Set(seen.get(itemId)))
      if (act < 3 && !now.removed) {
        mark(`${10 + step}`)
        void r.edits.changeSets(itemId, 10 + step)
      } else if (act === 3 && !now.removed) {
        mark(`→${500 + step}`)
        void r.edits.swap(itemId, 500 + step)
      } else if (act === 4 && !now.removed && pick(3) === 0) void r.edits.remove(itemId, now.exerciseId)
      else if (act === 5) r.elsewhere(pick(2) ? { exercise: 300 + step } : { sets: 1000 + step }, itemId)
      else if (act === 6 && pick(4) === 0) r.all.sendNow()
      else if (act === 7) await pass(10_000)
      for (; known < r.sent.length; known++) open.add(r.sent[known])
      const waiting = [...open]
      if (waiting.length === 0) continue
      const it = waiting[pick(waiting.length)]
      const end = pick(5)
      if (end < 3) land(it)
      if (end === 0 || end === 3) continue
      open.delete(it)
      await (end === 4 || end === 2 ? it.cut() : it.answer())
    }
    // 연결이 돌아왔다. 남은 것이 모두 닿고 답도 온다
    for (let i = 0; i < r.sent.length; i++) {
      assert.ok(i < 100, `${seed}: 요청이 끝없이 나간다`)
      land(r.sent[i])
      await r.sent[i].answer()
    }
    void r.edits.refresh()
    await r.last().ok()
    for (const id of items) assert.equal(r.shown(id), r.saved(id), `${seed}`)
    assert.ok(r.edits.idle, `${seed}`)
    r.all.drop()
  }
})
