// Route coordinates are east, north in metres in the original Blender scene.
export const places = [
  ['明德广场', 0, 12.8, 0, 47, 0.136],
  ['学校南门', 0, -25, 0, 3, 0.116],
  ['弘毅楼', 3, 111, 0, 148, 0.225],
  ['圣贤廊', 20, 116.8, 45, 116.8, 0.06],
  ['教学楼', -43, 173.5, 0, 162, 0.12],
  ['东院', 197, 57.55, 211.5, 72.9, 0.16],
  ['学生公寓', -145, 321, -128, 351, 0.11],
  ['见贤厅', 40.36, 304.38, 49.26, 353.57, 0.1],
  ['蓝顶圆楼', 19.5, 296, 19.5, 325, 0.337],
  ['田径场', 195, 306, 172, 371, 0.055],
  ['篮球场', 92, 398, 104, 424, 0.04],
  ['明德石桥', 0.04757, 35.02535, -2.0856, 84.98, 0.106],
  ['西场路', -81.07, 178.95, -79.46, 214, -0.01],
  ['西操场', -103.8, 155.86, -113.78, 246.52, 0.038],
  ['西看台', 208, 366.4, 155, 366.4, 0.095],
] as const
export const width = 2440,
  height = 2890
export const eye = 1.66
export function cell(x: number, z: number) {
  const u = Math.floor((x + 196) * 5),
    v = Math.floor((32 - z) * 5)
  return u < 0 || u >= width || v < 0 || v >= height ? -1 : v * width + u
}
export function floorAt(grid: Uint8Array, x: number, z: number) {
  const value = grid[cell(x, z)]
  return value ? (value - 32) * 0.01 : -Infinity
}

export async function readGrid(url: string) {
  const img = new Image()
  img.src = url
  await img.decode()
  if (img.naturalWidth !== width || img.naturalHeight !== height)
    throw new Error('校园步行地图尺寸不匹配')
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  const grid = new Uint8Array(width * height)
  const rgba = ctx.getImageData(0, 0, width, height).data
  for (let i = 0; i < grid.length; i++) grid[i] = rgba[4 * i]
  canvas.width = canvas.height = 1
  return grid
}

// Sample more frequently than the 20 cm grid, sliding alongside blocked cells.
export function advance(grid: Uint8Array, position: { x: number; z: number }, dx: number, dz: number) {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.13))
  let ground = floorAt(grid, position.x, position.z)
  for (let i = 0; i < steps; i++) {
    const x = position.x + dx / steps,
      z = position.z + dz / steps
    let level = floorAt(grid, x, position.z)
    if (Math.abs(level - ground) < 0.39) {
      position.x = x
      ground = level
    }
    level = floorAt(grid, position.x, z)
    if (Math.abs(level - ground) < 0.39) {
      position.z = z
      ground = level
    }
  }
  return ground
}
