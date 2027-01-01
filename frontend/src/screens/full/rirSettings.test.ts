import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { ApiError } from '../../api/errors.ts'
import type { MeResponse, UpdateMeRequest } from '../../api/types.ts'
import { rirSettingsOf, saveRirSetting } from './rirSettings.ts'

/** 서버. {@code next}는 다음 저장의 결말이다 — lost는 저장됐는데 답을 잃은 것이다 */
function server(next: 'ok' | 'lost' | 'dropped' | '500' | '400' | 'old' = 'ok', isReadable = true) {
  const me = { userId: 7, bodyWeightKg: 70, ...(next === 'old' ? {} : { rirQuickInput: true, rirLastReference: false }) } as MeResponse
  const log: string[] = []
  return {
    log,
    me,
    updateMe: async (body: UpdateMeRequest) => {
      log.push(`PATCH ${JSON.stringify(body)}`)
      if (next === 'dropped') throw new ApiError(0, 'NETWORK_ERROR', '서버에 연결하지 못했어요')
      if (next === '500') throw new ApiError(500, 'UNKNOWN', '요청을 처리하지 못했어요')
      if (next === '400') throw new ApiError(400, 'VALIDATION_ERROR', '값을 확인해 주세요')
      if (next !== 'old') Object.assign(me, body)
      if (next === 'lost') throw new ApiError(0, 'NETWORK_ERROR', '서버에 연결하지 못했어요')
      return { ...me }
    },
    getMe: async () => {
      log.push('GET')
      if (!isReadable) throw new ApiError(0, 'NETWORK_ERROR', '서버에 연결하지 못했어요')
      return { ...me }
    },
  }
}

describe('지금 설정', () => {
  test('정한 적 없는 사용자와 이전 서버는 빠른 입력만 켜져 있다', () => {
    const first = { rirQuickInput: true, rirLastReference: false }
    assert.deepEqual([rirSettingsOf(null), rirSettingsOf({})], [first, first])
  })

  test('두 설정은 서로 상관없다', () => {
    for (const rirQuickInput of [true, false]) {
      for (const rirLastReference of [true, false]) {
        assert.deepEqual(rirSettingsOf({ rirQuickInput, rirLastReference }), { rirQuickInput, rirLastReference })
      }
    }
  })
})

describe('설정을 저장할 때', () => {
  test('고친 것 하나만 보낸다. 다른 설정과 체중을 함께 보내지 않는다', async () => {
    const api = server()
    assert.equal((await saveRirSetting(api, 'rirLastReference', true)).rirLastReference, true)
    assert.deepEqual(api.log, ['PATCH {"rirLastReference":true}'])
    assert.equal(api.me.rirQuickInput, true)
  })

  test('답만 잃었으면 다시 읽어 저장된 것을 안다', async () => {
    const api = server('lost')
    assert.equal((await saveRirSetting(api, 'rirQuickInput', false)).rirQuickInput, false)
    assert.deepEqual(api.log, ['PATCH {"rirQuickInput":false}', 'GET'])
  })

  test('저장되지 않았거나 알 수 없으면 던진다 — 화면은 바뀌지 않는다', async () => {
    for (const [next, isReadable] of [['dropped', true], ['500', true], ['400', true], ['lost', false], ['dropped', false]] as const) {
      await assert.rejects(saveRirSetting(server(next, isReadable), 'rirQuickInput', false), ApiError, next)
    }
    const refused = server('400')
    await assert.rejects(saveRirSetting(refused, 'rirQuickInput', false))
    assert.deepEqual(refused.log, ['PATCH {"rirQuickInput":false}'], '거절당한 것은 다시 읽을 까닭이 없다')
  })

  test('설정을 모르는 이전 서버가 받으면 저장된 것이 아니다', async () => {
    await assert.rejects(saveRirSetting(server('old'), 'rirQuickInput', false), ApiError)
  })
})
