import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

// 화면에서 도는 파일이라 형식은 tsconfig.app.json이 본다. 여기서는 그림을 바꾸는 부분만 브라우저 없이 돌린다
const { embedPictures } = (await import(new URL('./journalImage.ts', import.meta.url).href)) as {
  embedPictures: (node: { querySelectorAll: () => FakeImage[] }, load: (url: string) => Promise<string>) => Promise<void>
}

/** 브라우저의 img — 그림이 아닌 것을 넣으면 열리지 않는다 */
class FakeImage {
  loading = 'lazy'
  style = { visibility: '' }
  src: string
  constructor(src: string) {
    this.src = src
  }
  decode = () => (this.src.startsWith('data:image/') ? Promise.resolve() : Promise.reject(new Error('EncodingError')))
}

const BENCH = '/exercises/bench-1.webp'
/** 그림이 없는 종목 — 서버가 화면 파일을 200으로 준다 */
const MISSING = '/exercises/missing-1.webp'
const OFFLINE = '/exercises/offline-1.webp'

const load = async (url: string) => {
  if (url === OFFLINE) throw new TypeError('Failed to fetch')
  return url === MISSING ? 'data:text/html;base64,PCFkb2N0eXBl' : `data:image/webp;base64,${url}`
}
const embed = async (urls: string[], from = load) => {
  const images = urls.map((url) => new FakeImage(url))
  await embedPictures({ querySelectorAll: () => images }, from)
  return images.map((image) => [image.src.slice(0, 15), image.style.visibility, image.loading])
}
const SHOWN = ['data:image/webp', '', 'eager']

describe('일지 이미지의 종목 그림', () => {
  test('모두 열리면 전부 넣는다', async () => {
    assert.deepEqual(await embed([BENCH, BENCH]), [SHOWN, SHOWN])
  })

  test('받지 못한 그림과 그림이 아닌 응답은 그 자리만 비우고, 나머지는 그대로 넣는다', async () => {
    const drawn = await embed([BENCH, MISSING, OFFLINE, BENCH])
    assert.deepEqual([drawn[0], drawn[3]], [SHOWN, SHOWN])
    // 깨진 그림 대신 투명 그림을 두고 숨긴다 — 자리(폭·높이)는 스타일이 지킨다
    for (const empty of [drawn[1], drawn[2]]) assert.deepEqual(empty.slice(0, 2), ['data:image/gif;', 'hidden'])
  })

  test('하나도 열리지 않아도 실패하지 않는다', async () => {
    assert.deepEqual((await embed([MISSING, OFFLINE])).map((it) => it[1]), ['hidden', 'hidden'])
  })

  test('한 번 받지 못한 그림도 다음에 저장할 때 다시 받는다', async () => {
    assert.equal((await embed([OFFLINE]))[0][1], 'hidden')
    assert.deepEqual(await embed([OFFLINE], async (url) => `data:image/webp;base64,${url}`), [SHOWN])
  })
})
