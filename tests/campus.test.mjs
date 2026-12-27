import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { readStage, advance } from '../src/stage.ts'

test('published scene configuration and assets are usable', () => {
  const stage = readStage(JSON.parse(readFileSync('public/campus.json', 'utf8')))
  if (stage.model) assert.ok(existsSync('public/' + stage.model))
  for (const image of ['front', 'hall', 'walk', 'track', 'plaza', 'science']) {
    for (const suffix of ['', '-sm', '-thumb'])
      assert.ok(existsSync('public/art/' + image + suffix + '.webp'))
  }
})

test('walk bounds, wall sliding and long steps', () => {
  const stage = readStage({ model: null })
  stage.obstacles.push([-4, 1, 4, 1.05])
  const p = { x: 0, z: 6 }
  advance(stage, p, 1, -20)
  assert.ok(p.x > 0.99 && p.z >= 1.39)
  advance(stage, p, 81, 0)
  assert.ok(p.x > 41 && p.x <= stage.bounds[2] - 0.34)
})

test('the GLB entry accepts local files and refuses an obstructed start', () => {
  const stage = { ...readStage({ model: null }), model: 'models/central.glb' }
  assert.deepEqual(readStage(stage), stage)
  assert.throws(() => readStage({ ...stage, model: 'https://example.com/central.glb' }))
  assert.throws(() => readStage({ ...stage, model: 'models/../central.glb' }))
  assert.throws(() => readStage({ ...stage, obstacles: [[-1, 26, 2, 30]] }))
})
