// Write GLB 2.0, with one shared opaque surface shader selected by _SURFACE.
// The placeholder buffer follows the EXT_meshopt_compression fallback rules.
import { MeshoptEncoder as encoder } from 'meshoptimizer/encoder'
import { readFileSync, writeFileSync } from 'node:fs'
import { MeshoptSimplifier as simplifier } from 'meshoptimizer/simplifier'
await simplifier.ready
const work = '.checks/v68/geo'
const batches = JSON.parse(readFileSync(work + '/batches.json'))
await encoder.ready
function pack(name, meshes) {
  const ext = 'EXT_meshopt_compression'
  const gltf = {
    asset: { version: '2.0', generator: 'Qufu campus · Blender / meshoptimizer' },
    extensionsUsed: [ext],
    extensionsRequired: [ext],
    scene: 0,
    scenes: [{ nodes: [] }],
    nodes: [],
    meshes: [],
    buffers: [],
    bufferViews: [],
    accessors: [],
  }
  let offset = 0,
    virtual = 0
  const parts = []
  const pad = (n) => (4 - (n % 4)) % 4
  function attr(array, size, componentType, type, extras = {}) {
    const mode = type === 'SCALAR' ? 'TRIANGLES' : 'ATTRIBUTES'
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength)
    const count = bytes.length / size
    const packed = encoder.encodeGltfBuffer(bytes, count, size, mode)
    const view = {
      buffer: 1,
      byteOffset: virtual,
      byteLength: bytes.length,
      extensions: {
        [ext]: {
          buffer: 0,
          byteOffset: offset,
          byteLength: packed.length,
          count,
          byteStride: size,
          mode,
        },
      },
    }
    if (mode === 'ATTRIBUTES') view.byteStride = size
    virtual += bytes.length + pad(bytes.length)
    parts.push(packed, Buffer.alloc(pad(packed.length)))
    offset += packed.length + pad(packed.length)
    const bufferView = gltf.bufferViews.push(view) - 1
    return gltf.accessors.push({ bufferView, componentType, count, type, ...extras }) - 1
  }
  let total = 0
  for (const { i, n, id } of meshes) {
    const buffer = readFileSync(work + '/' + i + '.raw')
    const positions = new Float32Array(buffer.buffer, buffer.byteOffset, n * 3)
    const colors = new Uint32Array(buffer.buffer, buffer.byteOffset + n * 12, n)
    let indices = new Uint32Array(
      buffer.buffer,
      buffer.byteOffset + n * 16,
      (buffer.length - n * 16) / 4,
    )
    // Preserve the outlines of the terrain, tiled court and sand pits
    // while collapsing their almost coplanar Blender subdivisions.
    if ((name === 'campus' || name.startsWith('b1_')) && indices.length > 15000) {
      ;[indices] = simplifier.simplify(
        indices,
        positions,
        3,
        3 * Math.floor(indices.length / 12),
        name === 'campus' ? 0.026 : 0.006,
        ['ErrorAbsolute', 'Prune'],
      )
    }
    if (name === 'cars-far' || name === 'stone-far' || name === 'crowd-far') {
      const stone = name === 'stone-far'
      const crowd = name === 'crowd-far'
      ;[indices] = simplifier.simplify(
        indices,
        positions,
        3,
        3 * (stone ? 13200 : crowd ? 320 : 2200),
        stone ? 0.003 : crowd ? 0.045 : 0.025,
        ['Prune', 'Permissive'],
      )
    }
    const [remap, count] = encoder.reorderMesh(indices, true, true)
    const p = new Float32Array(count * 3),
      c = new Uint32Array(count)
    const max = [-Infinity, -Infinity, -Infinity],
      min = [Infinity, Infinity, Infinity]
    const scale = name.startsWith('tree-') ? 32768 : 2048
    for (let j = 0; j < n; j++) {
      const k = remap[j]
      if (k >= count) continue
      c[k] = colors[j]
      for (let a = 0; a < 3; a++) {
        const v = Math.round(positions[j * 3 + a] * scale) / scale
        min[a] = Math.min(min[a], v)
        max[a] = Math.max(max[a], v)
        p[k * 3 + a] = v
      }
    }
    if (count < 65535) indices = new Uint16Array(indices)
    const attributes = {
      POSITION: attr(p, 12, 5126, 'VEC3', { min, max }),
      _SURFACE: attr(c, 4, 5121, 'VEC4', { normalized: true }),
    }
    const mesh =
      gltf.meshes.push({
        primitives: [
          {
            attributes,
            indices: attr(indices, indices.BYTES_PER_ELEMENT, count < 65535 ? 5123 : 5125, 'SCALAR'),
          },
        ],
      }) - 1
    gltf.scenes[0].nodes.push(
      gltf.nodes.push({ mesh, name: name + '_' + id, extras: { stock: id } }) - 1,
    )
    total += indices.length / 3
  }
  gltf.buffers = [
    { byteLength: offset },
    { byteLength: virtual, extensions: { [ext]: { fallback: true } } },
  ]
  const json = Buffer.from(JSON.stringify(gltf))
  const jsonLen = json.length + pad(json.length)
  const header = new Uint32Array([0x46546c67, 2, 28 + jsonLen + offset, jsonLen, 0x4e4f534a])
  const bin = new Uint32Array([offset, 0x004e4942])
  writeFileSync(
    'public/models/v68/' + name + '.glb',
    Buffer.concat([
      Buffer.from(header.buffer),
      json,
      Buffer.alloc(pad(json.length), 32),
      Buffer.from(bin.buffer),
      ...parts,
    ]),
  )
  console.log(name, meshes.length, total, Math.round(offset / 1024))
}
batches['crowd-far'] = batches.crowd
batches['cars-far'] = batches.cars
batches['stone-far'] = batches.stone
for (const [name, meshes] of Object.entries(batches)) pack(name, meshes)
