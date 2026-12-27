import { test } from 'node:test'
import assert from 'node:assert/strict'
import { retryRead } from '../src/retry.ts'

test('a dropped connection retries the read, permanent failures stop after three attempts', async () => {
  let attempts = 0
  const result = await retryRead(async () => {
    if (++attempts === 1) throw new TypeError('connection closed')
    return 'loaded'
  })
  assert.equal(result, 'loaded')
  assert.equal(attempts, 2)
  attempts = 0
  await assert.rejects(
    retryRead(async () => {
      attempts++
      throw new Error('unavailable')
    }),
    /unavailable/,
  )
  assert.equal(attempts, 3)
})

test('cancelling during backoff prevents a second download', async () => {
  const controller = new AbortController()
  let count = 0
  const task = retryRead(async () => {
    count++
    throw new TypeError('connection closed')
  }, controller.signal)
  await Promise.resolve()
  controller.abort()
  await assert.rejects(task, { name: 'AbortError' })
  assert.equal(count, 1)
})
