import * as T from 'three'
import type { Stage } from './stage.ts'

// Independent placeholder geometry. The GLB path never loads this module.
export function createPlaza(stage: Stage) {
  let state = 518
  const random = () => (state = (1664525 * state + 1013904223) >>> 0) / 4294967296
  const between = (a: number, b: number) => a + random() * (b - a)
  const group = new T.Group()
  type Ctx = CanvasRenderingContext2D
  function paint(w: number, h: number, draw: (ctx: Ctx) => void) {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    draw(c.getContext('2d')!)
    const texture = new T.CanvasTexture(c)
    texture.colorSpace = T.SRGBColorSpace
    texture.anisotropy = 4
    return texture
  }
  function grain(ctx: Ctx, strength: number) {
    const img = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height)
    for (let j = 0; j < img.data.length; j += 4) {
      const n = between(-strength, strength)
      for (let i = 0; i < 3; i++) img.data[j + i] += n
    }
    ctx.putImageData(img, 0, 0)
  }
  function pavement() {
    const texture = paint(1024, 1024, (ctx) => {
      ctx.fillStyle = '#8e8377'
      ctx.fillRect(0, 0, 1024, 1024)
      for (let i = 0; i < 8; i++)
        for (let j = 0; j < 16; j++) {
          const grey = Math.round(between(174, 198))
          ctx.fillStyle = 'rgb(' + grey + ',' + (grey - 10) + ',' + (grey - 18) + ')'
          ctx.fillRect(128 * i + 1, 64 * j + 1, 126, 62)
          ctx.fillStyle = '#fff4d758'
          ctx.fillRect(128 * i + 2, 64 * j + 1, 125, 1)
        }
      grain(ctx, 13)
    })
    texture.wrapS = texture.wrapT = T.RepeatWrapping
    texture.repeat.set(24, 24)
    const floor = new T.Mesh(new T.PlaneGeometry(144, 144), new T.MeshLambertMaterial({ map: texture }))
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    group.add(floor)
  }

  const cube = new T.BoxGeometry()
  const plane = new T.PlaneGeometry()
  const stem = new T.CylinderGeometry(0.37, 0.5, 1, 7)
  const batches = new Map<
    T.BufferGeometry,
    Map<T.Material, { matrices: T.Matrix4[]; colors: T.Color[] }>
  >()
  const matte = new T.MeshLambertMaterial()
  const metal = new T.MeshStandardMaterial({ metalness: 0.25, roughness: 0.49 })
  const glass = new T.MeshPhongMaterial({ specular: 0xb6d8ed, shininess: 41 })
  const up = new T.Vector3(0, 1, 0)
  const item = new T.Object3D()
  function add(geo: T.BufferGeometry, mat: T.Material, color: T.ColorRepresentation) {
    if (!batches.has(geo)) batches.set(geo, new Map())
    const materials = batches.get(geo)!
    if (!materials.has(mat)) materials.set(mat, { matrices: [], colors: [] })
    const batch = materials.get(mat)!
    item.updateMatrix()
    batch.matrices.push(item.matrix.clone())
    batch.colors.push(new T.Color(color))
  }
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: T.ColorRepresentation,
    a = 0,
    mat: T.Material = matte,
  ) {
    item.position.set(x, y, z)
    item.rotation.set(0, a, 0)
    item.scale.set(w, h, d)
    add(cube, mat, c)
  }
  function pole(
    x: number,
    y: number,
    z: number,
    xx: number,
    yy: number,
    zz: number,
    d: number,
    color: string,
  ) {
    const dir = new T.Vector3(xx - x, yy - y, zz - z)
    item.position.set((x + xx) / 2, (y + yy) / 2, (z + zz) / 2)
    item.scale.set(d, dir.length(), d)
    item.quaternion.setFromUnitVectors(up, dir.normalize())
    add(stem, matte, color)
  }
  function wall(x: number, z: number, w: number, d: number) {
    stage.obstacles.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2])
  }
  function sign(
    text: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    color: string,
    angle = 0,
  ) {
    const width = text.length * 256
    const tex = paint(width, 256, (ctx) => {
      ctx.font = 'bold 220px "Songti SC","SimSun",serif'
      ctx.fillStyle = color
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      for (const [i, s] of [...text].entries()) ctx.fillText(s, (i + 0.5) * 256, 132, 244)
    })
    const m = new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ map: tex, alphaTest: 0.28, side: T.DoubleSide }),
    )
    m.position.set(x, y, z)
    m.rotation.y = angle
    group.add(m)
  }

  // Measured in metres, each bay has a deep sill, transom, reveal and mullions.
  function bay(x: number, z: number, a: number, width: number, hall = false, corner = false) {
    const floors = hall ? 5 : 6,
      height = floors * 3.35
    const s = Math.sin(a),
      c = Math.cos(a)
    const put = (
      u: number,
      y: number,
      v: number,
      w: number,
      h: number,
      d: number,
      color: T.ColorRepresentation,
      mat?: T.Material,
    ) => box(x + u * c + v * s, y, z - u * s + v * c, w, h, d, color, a, mat)
    const wallColor = hall ? '#b46349' : '#998e7e'
    const trim = hall ? '#f2e4c9' : '#d1c8b6'
    put(0, height / 2, -5.1, width + 0.13, height, 10, wallColor)
    wall(x, z, width * Math.abs(c) + 0.1, Math.abs(s) * width + 0.4)
    wall(
      x - 4.9 * s,
      z - 4.9 * c,
      width * Math.abs(c) + 9 * Math.abs(s),
      width * Math.abs(s) + 9.4 * Math.abs(c),
    )
    // Keep the curve continuous at the outer (longer) edge of each wing.
    if (!hall) put(0, height / 2, -7.1, width + 1.19, height, 5.98, wallColor)
    put(0, height + 0.14, -5, width + 0.35, 0.36, 10.52, trim)
    if (!hall) put(0, height + 0.15, -7.4, width + 1.38, 0.36, 5.75, trim)
    put(0, height + 0.327, -5.1, width + (hall ? 0 : 1.33), 0.045, 9.3, '#9e9a92')
    for (let f = 0; f < floors; f++) {
      put(0, f * 3.35 + 1.9, -10.115, width - 0.28, 1.67, 0.18, '#546f7b')
      put(0, f * 3.35 + 3.1, -10.166, width + (hall ? 0.04 : 1.32), 0.18, 0.28, trim)
      for (let j = -1; j <= 1; j++)
        put(j * width * 0.23, f * 3.35 + 1.9, -10.225, 0.082, 1.7, 0.13, trim)
    }
    put(0, height + 0.46, -0.11, width + 0.28, 0.48, 0.25, '#aaa9a2')
    put(0, height + 0.75, -0.08, width + 0.34, 0.115, 0.48, trim)
    put(0, 0.45, 0, width, 0.88, 0.24, '#75655a')
    const frames = hall ? '#d0cdc2' : '#899596'
    if (corner) {
      put(0, height / 2, 0.03, width * 0.64, height + 0.24, 0.34, '#5f5750')
      for (let j = 1; j <= 5; j++) put(0, 3.35 * j, 0.22, width * 0.64, 0.048, 0.055, '#bab2a1')
    } else
      for (let i = 0; i < floors; i++) {
        const y = i * 3.35
        put(0, y + 3.28, 0.12, width + 0.16, 0.18, 0.7, trim)
        put(0, y + 0.85, 0.01, width + 0.08, 0.16, 0.38, trim)
        put(0, y + 2, -0.014, width - 0.1, 2.18, 0.18, '#243943')
        const count = hall ? 5 : 4
        const unit = (width - 0.16) / count
        const base = between(0.7, 1.06)
        for (let k = 0; k < count; k++) {
          const u = -width / 2 + 0.08 + unit * (k + 0.5)
          const brightness = between(0.78, 1.04) * base
          const reflection = new T.Color(
            i === 0 ? '#40504c' : i < 2 ? '#436474' : '#5a8099',
          ).multiplyScalar(brightness)
          put(u, y + 1.965, 0.095, unit - 0.02, 2, 0.054, reflection, glass)
          put(
            u,
            y + 2.69,
            0.129,
            unit - 0.04,
            0.54,
            0.01,
            new T.Color('#7493a6').multiplyScalar(brightness),
            glass,
          )
          if (random() < 0.26)
            put(
              u,
              y + 1.7,
              0.131,
              unit - 0.08,
              1.44,
              0.016,
              new T.Color('#99a5a4').multiplyScalar(brightness),
              glass,
            )
          put(u - unit / 2, y + 1.98, 0.13, 0.048, 2.12, 0.085, frames, metal)
        }
        put(0, y + 2.4, 0.16, width, 0.054, 0.085, frames)
        if (hall && i > 0 && random() < 0.6) {
          put(width * 0.24, y + 0.45, 0.19, 0.77, 0.5, 0.46, '#e9e5d8')
          for (let k = 0; k < 6; k++)
            put(width * 0.24, y + 0.284 + k * 0.056, 0.43, 0.64, 0.027, 0.05, '#7c8688')
        }
      }
    if (hall || corner) {
      put(-width / 2, 0.5 * height, 0.125, 0.29, height, 0.42, trim)
      put(width / 2, 0.5 * height, 0.125, 0.29, height, 0.42, trim)
    }
  }
  function school() {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 9; i++) {
        const t = 0.09 + i * 0.123
        bay(side * (8 + 32 * Math.sin(t)), -10 + 32 * (1 - Math.cos(t)), -t * side, 4.16, false, i === 8)
      }
      const a = -1.074 * side
      const x = side * (8 + 32 * Math.sin(1.074)),
        z = -10 + 32 * (1 - Math.cos(1.074))
      const text = side < 0 ? '弘毅致用' : '明德笃学'
      for (let i = 0; i < 4; i++)
        sign(
          text[i],
          x + 0.251 * Math.sin(a),
          16 - i * 3.36,
          z + 0.251 * Math.cos(a),
          1.8,
          1.82,
          '#f2bd56',
          a,
        )
      for (const i of [0, 1]) {
        const t = 0.32 + i * 0.225
        const xx = side * (8 + 32 * Math.sin(t)),
          zz = -10 + 32 * (1 - Math.cos(t))
        const ch = (side < 0 ? '阜曲' : '一中')[i]
        sign(ch, xx, 22.1, zz, 3, 3, '#bf261d', -t * side)
        for (const signSide of [-1, 1]) box(xx + signSide, 21.22, zz - 0.82, 0.07, 2.4, 0.07, '#493f38')
      }
      // Stone colonnades at the ends facing the plaza
      const px = side * 11.4
      box(px, 3.84, -7.96, 7.42, 0.41, 4.36, '#d4c5ae')
      box(px, 4.14, -7.96, 7.53, 0.23, 4.47, '#fbedd7')
      for (let i = 0; i < 4; i++) {
        const u = px - 3.2 + i * 2.1
        pole(u, 0, -6.27, u, 3.7, -6.27, 0.45, '#dad1bd')
        wall(u, -6.27, 0.45, 0.45)
      }
    }
    for (let i = -6; i <= 6; i++) bay(i * 4, -32, 0, 4, true)
    box(0, 8.6, -31.1, 7.5, 17.2, 1.6, '#d7d3c6')
    box(0, 9, -30.23, 6.1, 13.8, 0.23, '#385565', 0, glass)
    for (let i = 0; i < 7; i++) box(-3 + i, 8, -30.05, 0.12, 14, 0.2, '#e5d8c8')
    for (let i = 0; i < 5; i++) box(0, i * 3.35 + 0.1, -30.05, 6.3, 0.17, 0.2, '#efeadc')
    box(0, 3.64, -28.5, 9.2, 0.41, 4.4, '#e7dec7')
    box(0, 17, -31.3, 9, 0.5, 2.8, '#efe9da')
    box(0, 15.52, -29.77, 7.5, 2.4, 0.52, '#dedbd2')
    sign('弘毅楼', 0, 15.5, -29.49, 5.4, 1.6, '#926820')
    for (const side of [-1, 1]) {
      pole(side * 4, 0, -26.7, side * 4, 3.45, -26.7, 0.51, '#ddd6cc')
      wall(side * 4, -26.7, 0.56, 0.56)
      box(side * 37, 7, -37, 15, 14, 10, '#bfb9a9')
      wall(side * 37, -37, 15, 10)
    }
    wall(0, -31.2, 7.5, 3.5)
  }
  function planting() {
    // Alpha cutout crowns use meshes through the entire canopy, including overhead views.
    const leaf = paint(256, 256, (ctx) => {
      for (let n = 0; n < 53; n++) {
        const angle = between(-3.15, 3.15),
          r = Math.sqrt(random()) * 98
        const x = 127 + Math.cos(angle) * r,
          y = 127 + Math.sin(angle) * r * 0.86
        for (let j = 0; j < 130; j++) {
          const a = between(-3.15, 3.15),
            size = Math.sqrt(random()) * 30
          const lx = x + Math.cos(a) * size,
            ly = y + Math.sin(a) * size
          ctx.fillStyle =
            'hsl(' + between(71, 103) + ' 49% ' + (50 - ly * 0.119 + between(-13, 11)) + '%)'
          ctx.beginPath()
          ctx.ellipse(lx, ly, between(1, 4.6), between(1, 2.3), a, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      grain(ctx, 10)
    })
    const canopy = new T.MeshLambertMaterial({ map: leaf, side: T.DoubleSide, alphaTest: 0.36 })
    function tree(x: number, z: number, h: number) {
      const trunk = '#5d4635',
        tilt = between(-0.21, 0.21)
      pole(x, 0, z, x + tilt, h * 0.84, z, 0.36, trunk)
      wall(x, z, 0.48, 0.48)
      const tint = new T.Color().setHSL(between(0.17, 0.26), 0.28, between(0.75, 0.93))
      for (let i = 0; i < 10; i++) {
        const angle = i * 2.4
        const reach = i < 8 ? h * between(0.14, 0.235) : 0.31
        const xx = x + Math.cos(angle) * reach,
          zz = z + Math.sin(angle) * reach
        const y = (i < 8 ? between(0.59, 0.87) : 0.93) * h
        pole(x + tilt * 0.6, h * between(0.33, 0.56), z, xx, y, zz, 0.119, trunk)
        for (let k = 0; k < 4; k++) {
          item.position.set(xx + between(-0.3, 0.3), y + between(-0.6, 0.6), zz + between(-0.3, 0.3))
          item.scale.set(h * 0.45, h * 0.438, 1)
          item.rotation.set(
            k === 0 ? -1.32 : between(-0.7, 0.7),
            angle + k * 2.13,
            between(-1, 1),
            'YXZ',
          )
          add(plane, canopy, tint)
        }
      }
    }
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const x = side * (10 + i * 4.53),
          z = 2 + i ** 2 * 0.55
        tree(x, z, between(6.2, 8.5))
      }
      for (let i = 0; i < 5; i++) {
        tree(side * 12, 12 + i * 6, between(6, 9))
        tree(side * 33, 13 + i * 6, between(7, 10))
      }
      for (let i = 0; i < 4; i++) tree(side * 6.5, -12 - i * 4.3, between(5, 7.3))
      for (let i = 0; i < 10; i++) tree(side * 45, -27 + 7 * i, between(8, 13))
      for (let i = 0; i < 9; i++) tree(side * (5 + i * 5), 43, between(7, 12))
    }
  }
  function grounds() {
    for (let i = -3; i <= 3; i++) box(0, 0.006, i * 10.5, 76, 0.012, 0.25, '#b88668')
    for (const side of [-1, 1]) {
      const x = side * 16
      for (const [z, length] of [
        [0, 10],
        [18, 12],
        [33, 10],
      ]) {
        box(x, 0.12, z, 16, 0.24, length, '#cfc9b7')
        box(x, 0.24, z, 15.5, 0.07, length - 0.55, '#729349')
        wall(x, z, 16, length)
        // A mass planting of low clipped shrubs.
        for (const dz of [-1, 1]) {
          for (let i = 0; i < 18; i++) {
            box(
              x - 7.1 + i * 0.825,
              0.48,
              z + dz * (length * 0.5 - 0.8),
              0.87,
              between(0.39, 0.53),
              0.86,
              new T.Color('#5c7f36').multiplyScalar(between(0.85, 1.18)),
              between(-0.076, 0.076),
            )
          }
        }
      }
      for (const x of [4.4, 7.3, 25.6, 28.5]) box(side * x, 0.007, 0, 0.27, 0.014, 92, '#915841')

      for (let n = 0; n < 4; n++) {
        const x = side * 7.34,
          z = n * 10.5
        wall(x, z, 0.39, 0.39)
        pole(x, 0, z, x, 4.4, z, 0.129, '#494341')
        pole(x, 0, z, x, 0.78, z, 0.28, '#383639')
        for (const k of [-1, 0, 1]) {
          pole(x, 3.4, z, x + k * 0.38, 4.2 - 0.33 * Math.abs(k), z, 0.06, '#a7874b')
          box(x + k * 0.38, 4.33 - 0.33 * Math.abs(k), z, 0.22, 0.4, 0.22, '#fff5d8')
          box(x + k * 0.38, 4.55 - 0.33 * Math.abs(k), z, 0.29, 0.06, 0.29, '#74664f')
        }
      }
      for (const z of [7.9, 9.9, 25.6, 27.2]) {
        const x = side * 11
        for (let i = 0; i < 4; i++) box(x, 0.5, z + i * 0.13, 3.2, 0.065, 0.12, '#a96941')
        for (const leg of [-1, 1]) box(x + leg * 1.3, 0.235, z + 0.18, 0.14, 0.47, 0.5, '#423a32')
        wall(x, z + 0.2, 3.15, 0.64)
      }
    }
    // Low distant massing, beyond the walking area.
    box(0, -0.37, 0, 600, 0.58, 600, '#778463')
    for (let i = 0; i < 60; i++) {
      const t = i * 2.4,
        r = between(78, 116),
        h = between(7, 25)
      const x = r * Math.cos(t),
        z = r * Math.sin(t),
        w = between(10, 19)
      const a = -t - Math.PI / 2
      box(x, h / 2 - 0.5, z, w, h, 14, '#bebcaf', a)
      for (let y = 2.2; y < h - 1; y += 3)
        box(x - 7 * Math.cos(t), y, z - 7 * Math.sin(t), w - 1.45, 1.5, 0.3, '#87939a', a)
    }
  }
  pavement()
  school()
  grounds()
  planting()
  for (const [geo, materials] of batches)
    for (const [material, { matrices, colors }] of materials) {
      const instances = new T.InstancedMesh(geo, material, matrices.length)
      matrices.forEach((matrix, i) => {
        instances.setMatrixAt(i, matrix)
        instances.setColorAt(i, colors[i])
      })
      instances.receiveShadow = true
      instances.castShadow = material !== glass
      group.add(instances)
    }
  return group
}
