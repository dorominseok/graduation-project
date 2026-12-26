import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { RoutineEdits } from './routineEdits.ts'

/** 종목과 세트 수만 있는 루틴 */
interface Plan {
  exercise: string
  sets: number
}

const START: Plan = { exercise: '벤치', sets: 3 }
/** 걸려 있는 답이 모두 화면에 닿을 때까지 */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

/** 답이 오는 때를 시험이 정하는 가짜 서버와 화면 */
function rig() {
  const server = { ...START }
  const screen = { ...START }
  const reads: { answer: () => Promise<void>; lose: () => Promise<void> }[] = []
  const errors: string[] = []
  let sent = 0

  const show = (plan: Plan) => void Object.assign(screen, plan)
  const edits = new RoutineEdits<Plan>(() => {
    // 서버는 물은 때의 값을 읽는다. 답이 늦으면 옛값이다
    const read = { ...server }
    return new Promise((resolve, reject) => {
      reads.push({
        answer: async () => (resolve(read), settle()),
        lose: async () => (reject(new Error('끊김')), settle()),
      })
    })
  }, show, (err) => (err as Error).message === '로그인 풀림')
  edits.open({ ...START })

  /** 고치기를 보낸다. 돌려준 것으로 서버가 처리하고 답이 오는 때를 정한다 */
  const edit = (change: Partial<Plan>) => {
    sent++
    let done!: { resolve: (plan: Plan) => void; reject: (err: Error) => void }
    const answer = new Promise<Plan>((resolve, reject) => (done = { resolve, reject }))
    edits.send(() => answer).then(show, (err: Error) => errors.push(err.message))
    return {
      ok: async () => (Object.assign(server, change), done.resolve({ ...server }), settle()),
      /** 거절됐거나 서버에 닿지 못했다 */
      refused: async () => (done.reject(new Error('거절')), settle()),
      signedOut: async () => (done.reject(new Error('로그인 풀림')), settle()),
      /** 저장됐는데 답을 잃었다 */
      lost: async () => (Object.assign(server, change), done.reject(new Error('끊김')), settle()),
    }
  }
  return { edits, server, screen, reads, errors, edit, sent: () => sent }
}

describe('고치지 못했을 때', () => {
  test('저장되고 답만 잃었으면 다시 읽어 맞춘다', async () => {
    const { screen, reads, errors, edit } = rig()
    await edit({ exercise: '덤벨' }).lost()
    assert.equal(screen.exercise, '벤치')
    assert.equal(reads.length, 1)
    await reads[0].answer()
    assert.equal(screen.exercise, '덤벨')
    assert.deepEqual(errors, ['끊김'])
  })

  test('고쳤으면 다시 읽지 않는다', async () => {
    const { screen, reads, edit } = rig()
    await edit({ exercise: '덤벨' }).ok()
    assert.equal(screen.exercise, '덤벨')
    assert.equal(reads.length, 0)
  })

  test('사례 A — 다시 읽는 사이 새로 고친 것을 늦게 온 답이 되돌리지 않는다', async () => {
    const { server, screen, reads, edit } = rig()
    await edit({ exercise: '덤벨' }).refused()
    await edit({ exercise: '머신' }).ok()
    await reads[0].answer()
    assert.deepEqual(screen, { exercise: '머신', sets: 3 })
    assert.deepEqual(screen, server)
    assert.equal(reads.length, 1)
  })

  test('늦게 온 답이 아직 답을 기다리는 수정도 되돌리지 않는다', async () => {
    const { screen, reads, edit } = rig()
    await edit({ exercise: '덤벨' }).refused()
    // 화면은 답을 기다리지 않고 먼저 바뀐다
    screen.sets = 4
    const sets = edit({ sets: 4 })
    await reads[0].answer()
    assert.equal(screen.sets, 4)
    await sets.ok()
    assert.deepEqual(screen, { exercise: '벤치', sets: 4 })
    assert.equal(reads.length, 1)
  })

  test('새로 고친 것도 실패하면 그 뒤에 다시 읽은 것만 쓴다', async () => {
    const { server, screen, reads, edit } = rig()
    await edit({ exercise: '덤벨' }).refused()
    await edit({ exercise: '머신' }).lost()
    assert.equal(reads.length, 2)
    await reads[1].answer()
    await reads[0].answer()
    assert.deepEqual(screen, { exercise: '머신', sets: 3 })
    assert.deepEqual(screen, server)
  })

  test('사례 B — 종목을 뺀 답을 잃어도 다시 읽은 답이 언제 오든 반영한다', async () => {
    const { screen, reads, edit } = rig()
    await edit({ exercise: '(뺌)' }).lost()
    await settle()
    await reads[0].answer()
    assert.equal(screen.exercise, '(뺌)')
  })

  test('사례 C — 보낸 것이 모두 끝난 뒤에 한 번만 읽는다', async () => {
    const { server, screen, reads, edit } = rig()
    screen.sets = 4
    const sets = edit({ sets: 4 })
    const swap = edit({ exercise: '덤벨' })
    await swap.lost()
    // 세트 수의 답이 아직이다. 지금 읽으면 세트가 옛값인 답이 나중에 온다
    assert.equal(reads.length, 0)
    await sets.ok()
    assert.equal(reads.length, 1)
    await reads[0].answer()
    assert.deepEqual(screen, { exercise: '덤벨', sets: 4 })
    assert.deepEqual(screen, server)
  })

  test('사례 C — 앞서 보낸 것이 뒤에 실패해도 한 번만 읽는다', async () => {
    const { server, screen, reads, edit } = rig()
    screen.sets = 4
    const sets = edit({ sets: 4 })
    await edit({ exercise: '덤벨' }).ok()
    await sets.refused()
    assert.equal(reads.length, 1)
    await reads[0].answer()
    assert.deepEqual(screen, { exercise: '덤벨', sets: 3 })
    assert.deepEqual(screen, server)
  })

  test('사례 D — 다시 읽지도 못하면 서버가 마지막으로 준 것을 보이고, 더 묻지 않는다', async () => {
    const { server, screen, reads, edit, sent } = rig()
    await edit({ sets: 4 }).ok()
    screen.sets = 5
    const first = edit({ sets: 5 })
    screen.sets = 6
    const second = edit({ sets: 6 })
    await first.refused()
    await second.refused()
    await reads[0].lose()
    // 5는 저장된 적이 없다
    assert.equal(screen.sets, 4)
    await settle()
    assert.equal(reads.length, 1)
    assert.equal(sent(), 3)
    // 연결이 돌아와 다시 고치면 그 답으로 맞는다
    await edit({ sets: 5 }).ok()
    assert.deepEqual(screen, server)
    assert.equal(reads.length, 1)
  })

  test('늦게 온 앞선 답은 되돌릴 값이 되지 않는다', async () => {
    const { edits, screen, reads, edit } = rig()
    let late!: (plan: Plan) => void
    const first = edits.send(() => new Promise<Plan>((resolve) => (late = resolve)))
    await edit({ sets: 5 }).ok()
    late({ exercise: '벤치', sets: 4 })
    await first
    await edit({ exercise: '덤벨' }).refused()
    await reads[0].lose()
    assert.equal(screen.sets, 5)
  })

  test('로그인이 풀렸으면 다시 읽지 않는다', async () => {
    const { reads, errors, edit } = rig()
    await edit({ exercise: '덤벨' }).signedOut()
    assert.equal(reads.length, 0)
    assert.deepEqual(errors, ['로그인 풀림'])
  })

  test('화면을 떠나면 다시 읽지 않고, 읽던 답도 버린다', async () => {
    const { edits, screen, reads, edit } = rig()
    const swap = edit({ exercise: '덤벨' })
    edits.close()
    await swap.lost()
    assert.equal(reads.length, 0)

    const other = rig()
    await other.edit({ exercise: '덤벨' }).lost()
    other.edits.close()
    await other.reads[0].answer()
    assert.equal(other.screen.exercise, '벤치')
    assert.equal(screen.exercise, '벤치')
  })
})
