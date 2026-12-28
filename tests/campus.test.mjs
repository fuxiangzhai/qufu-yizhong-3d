import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { firstView } from '../src/assets.ts'
import { PNG } from 'pngjs'
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import { cell, floorAt, advance, places, flightSpots, width, height } from '../src/stage.ts'

const models = 'public/models/v68/'
const read = (name) => JSON.parse(readFileSync(models + name + '.json', 'utf8'))
const manifest = read('campus')
const terrain = PNG.sync.read(readFileSync(models + 'walk.png'))
const grid = new Uint8Array(width * height)
for (let i = 0; i < grid.length; i++) grid[i] = terrain.data[4 * i]
const exists = (name) => assert.ok(existsSync(models + name), name)

test('the gallery and seasonal lighting resources ship with the site', () => {
  for (const shot of ['front', 'gate', 'plinth', 'campus', 'avenue', 'terrace']) {
    for (const suffix of ['', '-sm', '-thumb'])
      assert.ok(existsSync('public/art/' + shot + suffix + '.webp'))
  }
  for (const season of ['green', 'winter']) {
    for (const map of ['ao', 'low', 'sun', 'reflect', 'trees']) exists(season + '-' + map + '.webp')
  }
  assert.deepEqual(manifest.winterGrass, [81, 64, 55])
  assert.deepEqual(manifest.winterHolly, [41, 64, 41])
  for (const walk of [false, true]) {
    const names = firstView(walk)
    names.forEach(exists)
    assert.ok(!names.some((file) => /^(crowd|ceremony|meet-)/.test(file)))
    assert.equal(names.includes('b1_0_0.glb'), walk)
    assert.equal(names.length, new Set(names).size)
  }
  assert.equal(manifest.brick.length, 28)
  assert.ok(manifest.tiles.some((t) => t[0] === 'b1_0_0'))
  for (const [name, tier, variant, x, y, z, a, b, c] of manifest.tiles) {
    assert.match(name, /^[bgw][12]_-?\d+_-?\d+(?:_\d+)?$/)
    assert.ok(tier === 1 || tier === 2)
    assert.ok(['green', 'winter', 'both'].includes(variant))
    assert.ok(x <= a && y <= b && z <= c)
    exists(name + '.glb')
  }
})

test('every meshopt buffer decodes, indices fit, and both seasons reference valid geometry', async () => {
  await MeshoptDecoder.ready
  const stock = new Map()
  const triangleCount = new Map()
  for (const file of readdirSync(models).filter((f) => f.endsWith('.glb'))) {
    const name = file.slice(0, -4)
    const bytes = readFileSync(models + file)
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF', file)
    assert.equal(bytes.readUInt32LE(4), 2)
    assert.equal(bytes.readUInt32LE(8), bytes.length)
    const end = 20 + bytes.readUInt32LE(12)
    const data = JSON.parse(bytes.toString('utf8', 20, end))
    stock.set(name, new Set(data.nodes.map((node) => node.extras.stock)))
    const decoded = data.bufferViews.map((view) => {
      const e = view.extensions.EXT_meshopt_compression
      const start = end + 8 + e.byteOffset
      const out = new Uint8Array(view.byteLength)
      MeshoptDecoder.decodeGltfBuffer(
        out,
        e.count,
        e.byteStride,
        bytes.subarray(start, start + e.byteLength),
        e.mode,
        e.filter,
      )
      return out.buffer
    })
    let triangles = 0
    for (const mesh of data.meshes) {
      const prim = mesh.primitives[0]
      const positions = data.accessors[prim.attributes.POSITION]
      const surface = data.accessors[prim.attributes._SURFACE]
      const indices = data.accessors[prim.indices]
      assert.equal(positions.count, surface.count, file)
      assert.equal(indices.count % 3, 0)
      for (const value of new Float32Array(decoded[positions.bufferView])) {
        if (!Number.isFinite(value)) assert.fail('Nonfinite vertex in ' + file)
      }
      const ArrayType = indices.componentType === 5123 ? Uint16Array : Uint32Array
      for (const index of new ArrayType(decoded[indices.bufferView])) {
        if (index >= positions.count) assert.fail('Invalid index in ' + file)
      }
      triangles += indices.count / 3
    }
    triangleCount.set(name, triangles)
  }
  assert.equal(triangleCount.get('stone'), 224624)
  assert.ok(triangleCount.get('stone-far') < triangleCount.get('stone'))
  const people = read('crowd')
  assert.equal(people.length, 24)
  assert.equal(
    people.reduce((count, group) => count + group.at.length, 0),
    2640,
  )
  for (const group of people) {
    for (const lod of ['crowd', 'crowd-far']) assert.ok(stock.get(lod).has(group.id))
    assert.ok(group.at.every((m) => m.length === 12 && m.every(Number.isFinite)))
  }
  assert.equal(triangleCount.get('ceremony'), 31648)
  assert.ok(triangleCount.get('crowd-far') < triangleCount.get('crowd') / 3)
  exists('meet-sun.webp')
  let vehicles = 0
  for (const car of manifest.cars) {
    for (const name of ['cars', 'cars-far']) assert.ok(stock.get(name).has(car.id))
    vehicles += car.at.length
  }
  assert.equal(vehicles, 263)
  // The updated fleet includes separately positioned wheel sets.
  const spots = manifest.cars.flatMap((car) => car.at.map((m) => [m[3], m[7], m[11]].join(',')))
  assert.equal(new Set(spots).size, vehicles)
  for (const [season, total, faces] of [
    ['green', 5765, 20342270],
    ['winter', 5761, 19591232],
  ]) {
    const forest = read(season)
    assert.ok(forest.cols * forest.rows >= forest.stock.length * 3)
    let trees = 0
    for (const s of forest.stock) {
      assert.ok(stock.get(s.file).has(s.stock))
      assert.ok(s.at.every((m) => m.length === 12 && m.every(Number.isFinite)))
      trees += s.at.length
    }
    assert.equal(trees, total)
    const tiles = manifest.tiles.filter((t) => t[2] === 'both' || t[2] === season).map((t) => t[0])
    assert.equal(
      ['campus', 'canopies', 'stone', ...tiles].reduce((n, name) => n + triangleCount.get(name), 0),
      faces,
    )
  }
})

test('all starting points are connected on the baked walk surface', () => {
  assert.equal(terrain.width, width)
  assert.equal(terrain.height, height)
  const centimetres = (v) => (v <= 160 ? v - 32 : 128 + 4 * (v - 160))
  const seen = new Uint8Array(grid.length)
  const queue = new Uint32Array(grid.length)
  const [, x, n] = places[0]
  queue[0] = cell(x, -n)
  seen[queue[0]] = 1
  let tail = 1
  for (let k = 0; k < tail; k++) {
    const i = queue[k]
    for (const j of [i - 1, i + 1, i - width, i + width]) {
      if (
        !seen[j] &&
        grid[j] &&
        Math.abs((i % width) - (j % width)) <= 1 &&
        Math.abs(centimetres(grid[j]) - centimetres(grid[i])) < 39
      ) {
        seen[j] = 1
        queue[tail++] = j
      }
    }
  }
  assert.equal(places.length, 21)
  assert.equal(flightSpots.length, 5)
  for (const [name, x, n, h, tx, tn, pitch] of flightSpots) {
    assert.ok([x, n, h, tx, tn, pitch].every(Number.isFinite), name)
    assert.ok(h >= 0.6 && Math.hypot(tx - x, tn - n) > 0, name)
  }
  for (let i = 0; i < grid.length; i++)
    if (grid[i] && !seen[i]) assert.fail('Unreachable landing cell ' + i)
  for (const [name, x, n, tx, tn] of places) {
    const p = { x, z: -n }
    const scale = 6 / Math.hypot(tx - x, tn - n)
    advance(grid, p, (tx - x) * scale, (n - tn) * scale)
    assert.ok(Math.hypot(p.x - x, p.z + n) > 5.9, name)
    assert.ok(Number.isFinite(floorAt(grid, x, -n)), name)
    assert.equal(seen[cell(x, -n)], 1, name)
  }
})

test('the central stairs ascend, the statue stops movement and the stone bridge crosses the pond', () => {
  const p = { x: 0, z: -12.8 }
  // Sample the inclined deck as well as both landings.
  const levels = [31, 33, 35, 37, 39].map((n) => floorAt(grid, 0, -n))
  assert.ok(levels.every((z, i) => Number.isFinite(z) && (!i || z > levels[i - 1])))
  const top = advance(grid, p, 0, -36)
  assert.ok(top >= 1 && p.z < -42 && p.z > -46)
  const bridge = { x: 0, z: -112 }
  assert.ok(advance(grid, bridge, 0, -16) > 0.42)
  advance(grid, bridge, 0, -10)
  assert.ok(bridge.z < -137.9)
  const pond = { x: 5, z: -120 }
  advance(grid, pond, 0, -16)
  assert.ok(pond.z > -125)
  const walk = { x: 20, z: -116.8 }
  advance(grid, walk, 22, 0)
  assert.ok(walk.x > 41)
})

test('all five riverside crossings and the 31-step hall entrance can be traversed both ways', () => {
  for (const [x, y, dx, dy] of [
    [58, 174, 12, 0],
    [51.5, 211.4, 12, 0],
    [-29, 268, 14, 0],
    [14, 281, 0, 14],
    [72, 304, 0, 14],
    [99.011, 242.4, 0, 25],
  ]) {
    const p = { x, z: -y }
    const elevation = advance(grid, p, dx, -dy)
    assert.ok(Math.hypot(p.x - x - dx, p.z + y + dy) < 0.01)
    if (x === 99.011) assert.ok(Math.abs(elevation - 4.72) < 0.01)
    advance(grid, p, -dx, dy)
    assert.ok(Math.hypot(p.x - x, p.z + y) < 0.01)
  }
})

test('long moves cannot tunnel through walls or leave the map, diagonal motion slides', () => {
  const wall = new Uint8Array(width * height).fill(32)
  const start = cell(0, 0)
  wall.fill(0, start - 100, start + 100)
  const p = { x: 0, z: 5 }
  advance(wall, p, 3, -15)
  assert.ok(p.x > 2.95 && p.z > 0 && p.z < 0.2)
  advance(wall, p, 500, 0)
  assert.ok(p.x > 291 && p.x < 292)
  assert.equal(cell(292, 0), -1)
})
