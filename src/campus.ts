import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import { root, type Opening } from './opening'
import { lighting } from './light'
import { retryRead } from './retry'
import { readGrid } from './stage.ts'

type Season = 'green' | 'winter'
type Stock = { id: number; at: number[][] }
type Tree = Stock & { stock: number; file: string; low: number[]; high: number[] }
type Forest = { cols: number; rows: number; stock: Tree[] }
type Tile = [string, number, Season | 'both', number, number, number, number, number, number]
type Manifest = {
  winterGrass: number[]
  winterHolly: number[]
  tiles: Tile[]
  brick: number[][]
  cars: Stock[]
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const textureLoader = new T.TextureLoader()
async function json<T>(file: string, assets?: Opening): Promise<T> {
  const buffer = assets?.get(file + '.json')
  if (buffer) return JSON.parse(new TextDecoder().decode(buffer))
  return retryRead(async () => {
    const response = await fetch(root + file + '.json')
    if (!response.ok) throw new Error('无法加载校园场景数据，请稍后重试。')
    return response.json()
  })
}
async function imageResource<T>(
  file: string,
  assets: Opening | undefined,
  load: (url: string) => Promise<T>,
) {
  const buffer = assets?.get(file)
  if (!buffer) return retryRead(() => load(root + file))
  const url = URL.createObjectURL(
    new Blob([buffer], { type: file.endsWith('.png') ? 'image/png' : 'image/webp' }),
  )
  try {
    return await load(url)
  } finally {
    URL.revokeObjectURL(url)
  }
}
async function texture(file: string, mono = false, depth = false, assets?: Opening) {
  const tex = await imageResource(file, assets, (url) => textureLoader.loadAsync(url))
  tex.flipY = false
  tex.generateMipmaps = !depth
  if (mono) tex.format = T.RedFormat
  if (depth) tex.magFilter = tex.minFilter = T.NearestFilter
  tex.needsUpdate = true
  return tex
}
async function load(name: string, assets?: Opening) {
  const packet = assets?.get(name + '.glb')
  const model = packet
    ? await loader.parseAsync(packet, root)
    : await retryRead(() => loader.loadAsync(root + name + '.glb'))
  const objects: T.Mesh[] = []
  model.scene.traverse((node) => {
    if (node instanceof T.Mesh) {
      objects.push(node)
      node.material.dispose()
    }
  })
  return objects
}
function matrix(v: number[]) {
  // Apply the Blender -> Y-up rotation on both sides of every instance transform.
  return new T.Matrix4().set(
    v[0],
    v[2],
    -v[1],
    v[3],
    v[8],
    v[10],
    -v[9],
    v[11],
    -v[4],
    -v[6],
    v[5],
    -v[7],
    0,
    0,
    0,
    1,
  )
}

type Item = {
  id: number
  file: string
  at: T.Matrix4
  offset: number
  center: T.Vector3
  range: number
  d: number
}
function plant(data: Forest, material: T.Material) {
  const planes: number[] = [],
    points: number[] = [],
    uv: number[] = [],
    indices: number[] = [],
    items: Item[] = []
  const local = new T.Vector3()
  for (const [i, stock] of data.stock.entries()) {
    const { low, high } = stock
    const w = high.map((v, j) => v - low[j])
    for (const at of stock.at) {
      const m = matrix(at)
      const center = new T.Vector3(0, 0, 0).applyMatrix4(m)
      const size = w[2] * at[10]
      const item = {
        id: stock.stock,
        file: stock.file,
        at: m,
        offset: indices.length,
        center,
        range: Math.min(35, Math.max(14, 3.1 * size)),
        d: Infinity,
      }
      items.push(item)
      for (let k = 0; k < 3; k++) {
        const j = i * 3 + k
        const start = points.length / 3
        for (const [u, v] of [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ]) {
          const x = k === 1 ? 0.5 : u,
            y = k === 0 ? 0.5 : k === 1 ? u : v,
            z = k === 2 ? 0.655 : v
          local.set(low[0] + w[0] * x, low[2] + w[2] * z, -low[1] - w[1] * y).applyMatrix4(m)
          planes.push(k)
          points.push(local.x, local.y, local.z)
          uv.push(((j % data.cols) + u) / data.cols, (Math.floor(j / data.cols) + 1 - v) / data.rows)
        }
        indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('plane', new T.Float32BufferAttribute(planes, 1))
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  const cards = new T.Mesh(geometry, material)
  cards.renderOrder = 4
  const original = geometry.index!.array.slice()
  let last = ''
  function mask(selected: Item[]) {
    const key = selected.map((o) => o.offset).join('.')
    if (last === key) return
    const index = geometry.index!
    index.array.set(original)
    for (const item of selected) index.array.fill(0, item.offset, item.offset + 18)
    index.needsUpdate = true
    last = key
  }
  return { cards, items, mask }
}

function library(mat: T.Material, limit: number) {
  const group = new T.Group()
  const byId = new Map<number, T.InstancedMesh>()
  function add(objects: T.Mesh[], capacity?: Map<number, number>) {
    for (const node of objects) {
      const instances = new T.InstancedMesh(
        node.geometry,
        mat,
        capacity?.get(node.userData.stock) ?? limit,
      )
      instances.frustumCulled = false
      instances.visible = false
      instances.count = 0
      instances.instanceMatrix.setUsage(T.DynamicDrawUsage)
      byId.set(node.userData.stock, instances)
      group.add(instances)
    }
  }
  function use(current: Item[]) {
    for (const mesh of byId.values()) mesh.count = 0
    for (const item of current) {
      const mesh = byId.get(item.id)!
      mesh.setMatrixAt(mesh.count++, item.at)
    }
    for (const mesh of byId.values()) {
      mesh.visible = mesh.count > 0
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true
    }
  }
  return { group, use, add, has: (id: number) => byId.has(id) }
}

export async function createCampus(
  scene: T.Scene,
  touch: boolean,
  redraw: () => void,
  progress: (text: string) => void,
  assets: Opening,
  signal: AbortSignal,
) {
  if (typeof Worker !== 'undefined') {
    try {
      MeshoptDecoder.useWorkers(Math.min(2, navigator.hardwareConcurrency || 1))
    } catch {
      MeshoptDecoder.useWorkers(0)
    }
  }
  progress('正在解码校园建筑与步行地图…')
  const landscapeFiles = (key: Season, first?: Opening) =>
    Promise.all([
      json<Forest>(key, first),
      texture(key + '-trees.webp', false, false, first),
      texture(key + '-ao.webp', true, false, first),
      texture(key + '-reflect.webp', false, false, first),
      texture(key + '-low.webp', true, true, first),
    ])
  const [manifest, grid, base, initial, [farStone], farCars, [roof], entrance] = await Promise.all([
    json<Manifest>('campus', assets),
    imageResource('walk.png', assets, readGrid),
    load('campus', assets),
    landscapeFiles('green', assets),
    load('stone-far', assets),
    load('cars-far', assets),
    load('canopies', assets),
    assets.has('b1_0_0.glb') ? load('b1_0_0', assets) : null,
  ])
  assets.clear()
  signal.throwIfAborted()
  const { uniforms, sky, buildings, stone, leaves } = lighting(
    manifest.brick,
    manifest.winterGrass,
    manifest.winterHolly,
  )
  scene.add(sky)
  for (const mesh of base) {
    mesh.material = buildings
    scene.add(mesh)
  }
  farStone.material = stone
  farStone.geometry.computeVertexNormals()
  roof.material = new T.MeshBasicMaterial({
    color: 0xa6d3d7,
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
    side: T.DoubleSide,
  })
  scene.add(farStone, roof)
  let season: Season = 'green'
  async function landscape(key: Season) {
    const [data, atlas, ao, reflection, sun] = key === 'green' ? initial : await landscapeFiles(key)
    return { ...plant(data, leaves), atlas, ao, reflection, sun }
  }
  type SeasonData = Awaited<ReturnType<typeof landscape>>
  const seasons: Partial<Record<Season, SeasonData>> = {}
  let current: SeasonData
  const maxTrees = touch ? 12 : 26
  const cars = manifest.cars.flatMap((stock) =>
    stock.at.map((transform) => {
      const at = matrix(transform)
      return {
        id: stock.id,
        file: 'cars',
        at,
        offset: 0,
        center: new T.Vector3().setFromMatrixPosition(at),
        range: 100,
        d: Infinity,
      }
    }),
  )
  const vehicles = library(buildings, cars.length),
    distantCars = library(buildings, cars.length)
  const trees = library(buildings, maxTrees)
  distantCars.add(farCars)
  scene.add(vehicles.group, distantCars.group, trees.group)
  const requested = new Set<string>()
  let statue: T.Mesh | undefined
  const statueCenter = new T.Vector3(0, 4, -47)

  const last = new T.Vector3(Infinity, 0, 0)
  let pending = 0
  let active = false
  const tiles = manifest.tiles.map(([name, tier, variant, x, y, z, a, b, c]) => ({
    name,
    tier,
    variant,
    // Window groups on the northern skyline stay readable across the track.
    skyline: variant !== 'both' && tier === 1 && c < -500,
    box: new T.Box3(new T.Vector3(x, y, z), new T.Vector3(a, b, c)),
    wanted: false,
    loading: false,
    priority: 0,
    last: 0,
    retry: 0,
    pieces: null as T.Mesh[] | null,
  }))
  function attach(tile: (typeof tiles)[number], pieces: T.Mesh[]) {
    for (const mesh of pieces) {
      mesh.material = buildings
      mesh.visible = false
      scene.add(mesh)
    }
    tile.pieces = pieces
  }
  if (entrance)
    attach(
      tiles.find((t) => t.name === 'b1_0_0')!,
      entrance,
    )
  let warning = false
  function failed(err: unknown) {
    console.warn('校园细节载入失败', err)
    if (!warning) {
      warning = true
      progress('部分细节暂未载入，请检查网络后刷新。')
    }
  }
  function stream() {
    if (!active) return
    const available = tiles
      .filter((t) => t.wanted && !t.loading && !t.pieces && t.retry < Date.now())
      .sort((a, b) => a.priority - b.priority)
    while (pending < (touch ? 2 : 3) && available.length) {
      const t = available.shift()!
      pending++
      t.loading = true
      load(t.name)
        .then((pieces) => {
          attach(t, pieces)
          refresh()
        })
        .catch((e) => {
          t.retry = Date.now() + 12000
          failed(e)
        })
        .finally(() => {
          pending--
          t.loading = false
          stream()
        })
    }
  }
  const stand = new T.Box3(new T.Vector3(115, -1, -428), new T.Vector3(173, 25, -306))
  // Choose only nearby instances and maintain a bounded cache of detail cells.
  function nearby(cam: T.Vector3) {
    const cache = []
    const now = performance.now()
    for (const t of tiles) {
      const d = t.box.distanceToPoint(cam)
      // Include the west stand's small lettering across the infield.
      const stadium = ceremony.visible && t.box.intersectsBox(stand)
      const range = t.skyline ? 425 : stadium ? 136 : t.tier === 1 ? (touch ? 70 : 78) : touch ? 34 : 47
      t.wanted =
        (t.variant === 'both' || t.variant === (ceremony.visible ? 'green' : season)) &&
        d < range + (t.wanted ? 9 : 0)
      t.priority = d + (t.tier - 1) * 29 - (stadium ? 90 : 0)
      if (t.wanted) t.last = now
      if (t.pieces) {
        for (const p of t.pieces)
          p.visible = t.wanted && p.geometry.boundingBox!.distanceToPoint(cam) < range + 3
        if (!t.wanted) cache.push(t)
      }
    }
    for (const t of cache.sort((a, b) => b.last - a.last).slice(touch ? 5 : 16)) {
      for (const mesh of t.pieces!) {
        scene.remove(mesh)
        mesh.geometry.dispose()
      }
      t.pieces = null
    }
    stream()
    if (ceremony.visible) positionCrowd(cam)
    const stoneDistance = cam.distanceTo(statueCenter)
    if (stoneDistance < 24)
      request('stone', ([mesh]) => {
        statue = mesh
        mesh.geometry.computeVertexNormals()
        mesh.material = stone
        scene.add(mesh)
      })
    if (statue) statue.visible = stoneDistance < 22
    farStone.visible = !statue?.visible
    const near: Item[] = []
    for (const item of current.items) {
      item.d = item.center.distanceToSquared(cam)
      if (item.d < item.range * item.range) near.push(item)
    }
    const candidates = near.sort((a, b) => a.d - b.d).slice(0, maxTrees)
    for (const item of candidates) request(item.file, trees.add)
    const kept = candidates.filter((item) => trees.has(item.id))
    current.mask(kept)
    trees.use(kept)
    const close = [],
      far = []
    for (const car of cars) {
      const d = car.center.distanceTo(cam)
      if (d < 28) request('cars', vehicles.add)
      if (d < 24 && vehicles.has(car.id)) close.push(car)
      else if (d < 120) far.push(car)
    }
    vehicles.use(close)
    distantCars.use(far)
  }
  function request(name: string, add: (nodes: T.Mesh[]) => void) {
    if (!active || requested.has(name)) return
    requested.add(name)
    load(name)
      .then((nodes) => {
        add(nodes)
        refresh()
      })
      .catch((err) => {
        failed(err)
        window.setTimeout(() => requested.delete(name), 12000)
      })
  }
  function refresh() {
    last.set(Infinity, 0, 0)
    redraw()
  }
  // The ceremony is an independent, opt-in layer on the leafy scene.
  // Keep the visitor's actual season so leaving the event restores it.
  const ceremony = new T.Group()
  const farCrowd = library(buildings, 0)
  const closeCrowd = library(buildings, touch ? 48 : 180)
  const people: Item[] = []
  ceremony.add(farCrowd.group, closeCrowd.group)
  ceremony.visible = false
  scene.add(ceremony)
  let preparation: Promise<void> | undefined
  let loadingShadow = false
  function prepareMeet() {
    // Morning shadows can be large on slow connections. The formation is
    // interactive with the normal seasonal light while this map streams.
    if (!loadingShadow && !uniforms.meetShadow.value) {
      loadingShadow = true
      texture('meet-sun.webp', true, true)
        .then((map) => {
          uniforms.meetShadow.value = map
          if (ceremony.visible) display(true)
        })
        .catch(() => console.warn('开幕式暂用有叶季光照'))
        .finally(() => {
          loadingShadow = false
        })
    }
    preparation ??= Promise.all([json<Stock[]>('crowd'), load('crowd-far'), load('ceremony')])
      .then(([stock, crowd, flags]) => {
        farCrowd.add(crowd, new Map(stock.map((row) => [row.id, row.at.length])))
        for (const mesh of flags) {
          mesh.material = buildings
          ceremony.add(mesh)
        }
        for (const row of stock) {
          for (const transform of row.at) {
            const at = matrix(transform)
            people.push({
              id: row.id,
              file: 'crowd',
              offset: 0,
              at,
              center: new T.Vector3().setFromMatrixPosition(at),
              range: 0,
              d: 0,
            })
          }
        }
      })
      .catch((error) => {
        preparation = undefined
        throw error
      })
    return preparation
  }

  function positionCrowd(cam: T.Vector3) {
    const near = [],
      far = []
    const limit = touch ? 48 : 180
    for (const item of people) {
      item.d = item.center.distanceToSquared(cam)
      if (item.d < 39 * 39) request('crowd', closeCrowd.add)
      if (item.d < 36 * 36 && closeCrowd.has(item.id)) near.push(item)
      else far.push(item)
    }
    if (near.length > limit) {
      near.sort((a, b) => a.d - b.d)
      far.push(...near.splice(limit))
    }
    farCrowd.use(far)
    closeCrowd.use(near)
  }
  const highRes = new WeakSet<SeasonData>()
  function display(meet: boolean) {
    ceremony.visible = meet
    const morning = meet && uniforms.meetShadow.value !== null
    uniforms.meeting.value = Number(morning)
    const key = meet ? 'green' : season
    if (current) scene.remove(current.cards)
    const data = seasons[key]!
    current = data
    scene.add(data.cards)
    uniforms.atlas.value = data.atlas
    uniforms.reflectMap.value = data.reflection
    uniforms.occlusion.value = data.ao
    uniforms.winter.value = key === 'winter' ? 1 : 0
    if (morning) uniforms.sunDir.value.set(1.14 / 0.474, 1, 0.356 / 0.474)
    else if (key === 'winter') uniforms.sunDir.value.set(0.91 / 0.9, 1, 1.42 / 0.9)
    else uniforms.sunDir.value.set(1.12 / 1.197, 1, 0.882 / 1.197)
    uniforms.sunMap.value = current.sun
    if (active && !meet && !highRes.has(data)) {
      highRes.add(data)
      texture(key + '-sun.webp', true, true)
        .then((map) => {
          data.sun.dispose()
          data.sun = map
          if (data !== current) return
          uniforms.sunMap.value = map
          redraw()
        })
        .catch(() => {
          highRes.delete(data)
          console.warn('暂用低分辨率日照图')
        })
    }
    refresh()
  }
  async function change(key: Season) {
    seasons[key] ??= await landscape(key)
    season = key
    display(ceremony.visible)
  }
  function update(camera: T.PerspectiveCamera) {
    const cam = camera.position
    sky.position.copy(cam)
    if (cam.distanceToSquared(last) < 0.38) return
    last.copy(cam)
    nearby(cam)
  }
  progress('正在准备校园光照…')
  await change('green')
  function play() {
    active = true
    last.set(Infinity, 0, 0)
  }
  return {
    grid,
    update,
    change,
    prepareMeet,
    display,
    play,
    stop() {
      active = false
    },
  }
}
