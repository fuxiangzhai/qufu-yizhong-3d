// Fetch the first view in parallel with Three.js. These are the only assets
// needed before the visitor can move. Subsequent cells stream from campus.ts.
import { firstView } from './assets'
import { retryRead } from './retry'
declare const __OPENING_BYTES__: { walk: number; orbit: number }
export const root = import.meta.env.BASE_URL + 'models/v47/'
export type Opening = Map<string, ArrayBuffer>

export async function downloadOpening(
  walk: boolean,
  signal: AbortSignal,
  progress: (bytes: number, total: number, complete: boolean) => void,
) {
  const names = firstView(walk)
  const total = walk ? __OPENING_BYTES__.walk : __OPENING_BYTES__.orbit
  const assets: Opening = new Map()
  let bytes = 0
  function update(n: number) {
    bytes += n
    progress(bytes, total, assets.size === names.length)
  }
  update(0)
  await Promise.all(
    names.map(async (name) => {
      let length = 0
      await retryRead(async () => {
        // A retried partial response replaces the bytes of the failed attempt.
        if (length) update(-length)
        length = 0
        const response = await fetch(root + name, { signal })
        if (!response.ok) throw new Error('校园资源下载失败，请稍后重试。')
        if (!response.body) {
          const data = await response.arrayBuffer()
          assets.set(name, data)
          update(data.byteLength)
          return
        }
        const reader = response.body.getReader()
        const chunks: Uint8Array[] = []
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          length += value.length
          chunks.push(value)
          update(value.length)
        }
        const result = new Uint8Array(length)
        let offset = 0
        for (const chunk of chunks) {
          result.set(chunk, offset)
          offset += chunk.length
        }
        assets.set(name, result.buffer)
        update(0)
      }, signal)
    }),
  )
  return assets
}
