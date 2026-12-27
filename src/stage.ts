// Metres, Y up. [minX, minZ, maxX, maxZ] are ground-plane rectangles.
export type Rectangle = [number, number, number, number]
type Point3 = [number, number, number]
export interface Stage {
  model: string | null
  spawn: Point3
  yaw: number
  focus: Point3
  orbit: Point3
  bounds: Rectangle
  obstacles: Rectangle[]
}

const preview: Stage = {
  model: null,
  spawn: [0, 1.65, 29],
  yaw: 0,
  focus: [0, 2, -5],
  orbit: [44, 55, 82],
  bounds: [-43, -46, 43, 39],
  obstacles: [],
}

function tuple(value: unknown, size: number) {
  return Array.isArray(value) && value.length === size && value.every(Number.isFinite)
}
function validRect(r: Rectangle) {
  return tuple(r, 4) && r[0] < r[2] && r[1] < r[3]
}
export function readStage(data: unknown): Stage {
  const s = data as Stage
  if (s?.model === null) return { ...preview, obstacles: [] }
  if (
    !s ||
    typeof s.model !== 'string' ||
    !/^models\/([\w-]+\/)*[\w.-]+\.glb$/.test(s.model) ||
    !tuple(s.spawn, 3) ||
    !tuple(s.focus, 3) ||
    !tuple(s.orbit, 3) ||
    !Number.isFinite(s.yaw) ||
    !validRect(s.bounds) ||
    !Array.isArray(s.obstacles) ||
    !s.obstacles.every(validRect) ||
    !canStand(s, s.spawn[0], s.spawn[2])
  ) {
    throw new Error('校园模型配置无效')
  }
  return s
}

const radius = 0.34
function canStand(stage: Stage, x: number, z: number) {
  const [a, b, c, d] = stage.bounds
  return (
    x >= a + radius &&
    x <= c - radius &&
    z >= b + radius &&
    z <= d - radius &&
    !stage.obstacles.some(
      ([l, t, r, b]) => x > l - radius && x < r + radius && z > t - radius && z < b + radius,
    )
  )
}

// Resolve axes independently so the visitor slides alongside a wall.
export function advance(stage: Stage, position: { x: number; z: number }, dx: number, dz: number) {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / radius))
  for (let i = 0; i < steps; i++) {
    if (canStand(stage, position.x + dx / steps, position.z)) position.x += dx / steps
    if (canStand(stage, position.x, position.z + dz / steps)) position.z += dz / steps
  }
}
