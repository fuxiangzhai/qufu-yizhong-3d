import { defineConfig } from 'vite'

export default defineConfig({
  base: '/qufu-yizhong-3d/',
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
