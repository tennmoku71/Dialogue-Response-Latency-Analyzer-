import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// GitHub Pages project site: https://tennmoku71.github.io/Dialogue-Response-Latency-Analyzer-/
export default defineConfig({
  base: '/Dialogue-Response-Latency-Analyzer-/',
  plugins: [react()],
  optimizeDeps: {
    exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'],
  },
})
