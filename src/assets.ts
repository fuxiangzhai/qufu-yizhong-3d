// Shared by Vite (for byte totals) and the browser (for parallel loading).
export function firstView(walk: boolean) {
  return [
    'campus.glb',
    ...(walk ? ['b1_0_0.glb'] : []),
    'green-trees.webp',
    'green-reflect.webp',
    'green-low.webp',
    'green-ao.webp',
    'green.json',
    'walk.png',
    'campus.json',
    'stone-far.glb',
    'cars-far.glb',
    'canopies.glb',
  ]
}
