import { advance, eye, floorAt } from './stage.ts'

type Position = { x: number; y: number; z: number }
type Direction = { x: number; z: number; up: number }
const gravity = 9.81
const impulse = 4.2
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(x, hi))

// Keyboard and touch use the same local axes. Pitch never changes altitude.
function move(direction: Direction, yaw: number, distance: number) {
  const { x, z, up } = direction
  const scale = distance / Math.max(1, Math.hypot(x, z, up))
  return {
    x: (x * Math.cos(yaw) + z * Math.sin(yaw)) * scale,
    y: up * scale,
    z: (z * Math.cos(yaw) - x * Math.sin(yaw)) * scale,
  }
}

export function fly(position: Position, direction: Direction, yaw: number, fast: boolean, dt: number) {
  // A bird's-eye camera can start hundreds of metres up. Scale its speed
  // gradually so both high-altitude travel and precise indoor moves work.
  const speed = (fast ? 42 : 13) * clamp(position.y / 32, 1, 6)
  const delta = move(direction, yaw, speed * dt)
  position.x = clamp(position.x + delta.x, -1800, 1900)
  position.z = clamp(position.z + delta.z, -2100, 1700)
  position.y = clamp(position.y + delta.y, 0.6, 1550)
}

export class Walker {
  private velocity: number | null = null

  jump() {
    if (this.velocity === null) this.velocity = impulse
  }

  reset() {
    this.velocity = null
  }

  // Horizontal collision stays active for the entire jump. Integrate the
  // vertical arc in world coordinates so landing follows the actual stairs.
  step(
    grid: Uint8Array,
    position: Position,
    direction: Direction,
    yaw: number,
    fast: boolean,
    dt: number,
  ) {
    const d = move(direction, yaw, dt * (fast ? 6.2 : 3.25))
    const floor = advance(grid, position, d.x, d.z) + eye
    if (this.velocity !== null) {
      if (dt === 0) return true
      if (this.velocity === impulse) position.y = Math.max(position.y, floor)
      position.y += (this.velocity - 0.5 * gravity * dt) * dt
      this.velocity -= gravity * dt
      if (position.y > floor) return true
      this.velocity = null
      position.y = floor
    } else {
      position.y += (floor - position.y) * (1 - Math.exp(-dt * 16))
    }
    return Math.abs(position.y - floor) > 0.002
  }
}

// The baked grid has 20 cm cells and excludes disconnected building interiors.
// Only search on landing or after a season change, never during normal motion.
export function landing(grid: Uint8Array, x: number, z: number) {
  const y = floorAt(grid, x, z)
  if (Number.isFinite(y)) return { x, y: y + eye, z }
  let closest: Position | undefined
  const radius = 64
  let best = radius * radius
  const cx = Math.floor(x * 5)
  const cz = Math.floor(z * 5)
  for (let i = cx - radius * 5; i <= cx + radius * 5; i++) {
    const u = (i + 0.5) / 5
    const dx2 = (u - x) ** 2
    if (dx2 >= best) continue
    for (let j = cz - radius * 5; j <= cz + radius * 5; j++) {
      const v = (j + 0.5) / 5
      const distance = dx2 + (v - z) ** 2
      if (distance >= best) continue
      const ground = floorAt(grid, u, v)
      if (!Number.isFinite(ground)) continue
      best = distance
      closest = { x: u, y: ground + eye, z: v }
    }
  }
  return closest
}
