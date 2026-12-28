import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Walker, fly, landing } from '../src/motion.ts'
import { cell, width, height, eye } from '../src/stage.ts'

const stay = { x: 0, z: 0, up: 0 }
const forward = { x: 0, z: -1, up: 0 }
const ground = () => ({ x: 0, y: eye, z: 0 })
const flat = () => new Uint8Array(width * height).fill(32)

test('a jump follows the same arc at 30 and 120 fps, with one impulse per landing', () => {
  const grid = flat()
  for (const hz of [30, 120]) {
    const walker = new Walker(),
      p = ground()
    walker.jump()
    for (let i = 0; i < hz * 0.4; i++) {
      if (i === 6) walker.jump()
      assert.ok(walker.step(grid, p, stay, 0, false, 1 / hz))
    }
    assert.ok(Math.abs(p.y - eye - 0.8952) < 1e-6)
    for (let i = 0; i < hz * 0.5; i++) walker.step(grid, p, stay, 0, false, 1 / hz)
    assert.equal(p.y, eye)
    walker.jump()
    assert.ok(walker.step(grid, p, stay, 0, false, 1 / hz))
  }
})

test('jumping respects walls and lands on raised pavement', () => {
  const grid = flat(),
    walker = new Walker(),
    p = ground()
  // Travel along +x over a 15 cm step and towards a blocked column.
  const start = cell(0, 0)
  grid.fill(47, start + 2, start + 10)
  grid[start + 10] = 0
  walker.jump()
  for (let i = 0; i < 60; i++) walker.step(grid, p, forward, -Math.PI / 2, true, 1 / 60)
  assert.ok(p.x > 1.8 && p.x < 2)
  assert.equal(p.y, eye + 0.15)
})

test('flight translates faster than walking, preserves heading, supports independent elevation and boost', () => {
  const p = ground()
  fly(p, forward, Math.PI / 2, false, 1)
  assert.ok(p.x < -6.2)
  assert.ok(Math.abs(p.z) < 0.001)
  assert.equal(p.y, eye)
  const x = p.x
  fly(p, { ...stay, up: 1 }, 0, true, 1)
  assert.ok(p.y - eye > Math.abs(x))
  assert.equal(p.x, x)
  fly(p, { ...stay, up: -1 }, 0, true, 10)
  assert.ok(p.y > 0 && p.y < eye)
  const diagonal = ground()
  fly(diagonal, { ...forward, x: 1, up: 1 }, 0, false, 1)
  assert.ok(Math.abs(Math.hypot(diagonal.x, diagonal.z, diagonal.y - eye) - Math.abs(x)) < 1e-6)
})

test('returning to walk preserves safe positions, finds a nearby open cell or asks for a fallback', () => {
  const grid = new Uint8Array(width * height)
  grid[cell(1.1, 0.1)] = 32
  grid[cell(0.1, -0.7)] = 47
  assert.deepEqual(landing(grid, 0, 0), { x: 0.1, y: eye + 0.15, z: -0.7 })
  assert.deepEqual(landing(grid, 1.09, 0.07), { x: 1.09, y: eye, z: 0.07 })
  assert.equal(landing(grid, 150, 0), undefined)
})

test('a zero-length first frame does not consume a jump on a stair', () => {
  const grid = flat(),
    walker = new Walker(),
    p = ground()
  grid[cell(0, 0)] = 50
  walker.jump()
  assert.ok(walker.step(grid, p, stay, 0, false, 0))
  assert.ok(walker.step(grid, p, stay, 0, false, 1 / 60))
  assert.ok(p.y > eye + 0.18)
})

test('landing uses the active seasonal grid and decodes high stairs', () => {
  const grid = flat()
  const winter = new Uint8Array(width * height)
  winter[cell(0.5, 0.1)] = 183
  assert.deepEqual(landing(grid, 0, 0), ground())
  assert.deepEqual(landing(winter, 0, 0), { x: 0.5, y: eye + 2.2, z: 0.1 })
})
