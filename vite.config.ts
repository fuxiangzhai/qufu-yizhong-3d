import { defineConfig } from 'vite'
import { statSync } from 'node:fs'
import { firstView } from './src/assets.ts'

function openingBytes(walk: boolean) {
  return firstView(walk).reduce((total, name) => total + statSync('public/models/v47/' + name).size, 0)
}

export default defineConfig({
  base: '/qufu-yizhong-3d/',
  define: {
    __OPENING_BYTES__: JSON.stringify({ walk: openingBytes(true), orbit: openingBytes(false) }),
  },
  build: {
    chunkSizeWarningLimit: 650,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules\/three\/build\// },
            { name: 'geometry', test: /node_modules\/(meshoptimizer|three\/examples)\// },
          ],
        },
      },
    },
  },
})
