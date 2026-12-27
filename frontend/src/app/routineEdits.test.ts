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

/** 걸려 있는 답이 모두 화면에 닿을 때까지 */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve))
const pass = async (ms: number) => (mock.timers.tick(ms), settle())

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'] }))
afterEach(() => mock.timers.reset())

/** 서버가 처리하는 때와 답이 닿는 때를 시험이 따로 정하는 요청 */
interface Sent {
  what: string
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
  let open = 0
  let most = 0
  const ask = (what: string, routineId: number, signal: AbortSignal | undefined, change: () => void, keepalive = false) =>
    new Promise<Routine>((resolve, reject) => {
      const isEdit = !what.startsWith('읽기')
      if (isEdit) most = Math.max(most, ++open)
      const end = async (finish: () => void) => {
        if (isEdit) open--
        finish()
        await settle()
      }
      let result: Routine
      const land = () => {
        change()
        result = read(routineId)
      }
      const offline = () => reject(new ApiError(0, 'NETWORK_ERROR', OFFLINE))
      // 그만 기다려도 요청은 서버에 닿을 수 있다. land는 그 뒤에도 된다
      signal?.addEventListener('abort', () => void end(offline))
      sent.push({
        what,
        keepalive,
        land,
        answer: () => end(() => resolve(result)),
        ok: () => (land(), end(() => resolve(result))),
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
    get: (id, signal) => ask('읽기', id, signal, () => undefined),
    updateItem: (id, itemId, body, { signal, keepalive }) => {
      const save = () => {
        const item = db.get(id)!.get(itemId)!
        item.exercise = body.exerciseId ?? item.exercise
        item.sets = body.plannedSets ?? item.sets
      }
      return ask(`${name(itemId)} ${body.plannedSets ?? `→${body.exerciseId}`}`, id, signal, save, keepalive)
    },
    removeItem: (id, itemId, { signal, keepalive }) =>
      ask(`${name(itemId)} 빼기`, id, signal, () => void (db.get(id)!.get(itemId)!.removed = true), keepalive),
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
    const { all, edits, what } = await opened()
    void edits.changeSets(BENCH, 4)
    void all.of(2).changeSets(BENCH, 5)
    assert.deepEqual(what(), ['벤치 4', '벤치 5'])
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
    const { edits, sent, what, told, shown, saved } = await opened()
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

  test('늦게 닿은 옛 요청은 막지 못한다. 알아채고 서버의 것을 보인다', async () => {
    const { edits, sent, what, told, shown, saved } = await opened()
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

  test('먼저 보낸 것이 나중에 저장됐으면 저장된 것을 보이고 알린다', async () => {
    const { all, edits, sent, shown, saved, told } = await opened()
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
