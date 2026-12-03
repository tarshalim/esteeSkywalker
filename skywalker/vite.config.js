import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(),],
  build: {
    rollupOptions: {
      output: {
        // MapLibre (~1 MB) in its own long-lived chunk: still only loaded by
        // the lazy globe/Places code, and cached across releases that don't
        // upgrade it.
        manualChunks(id) {
          if (id.includes('node_modules/maplibre-gl/')) return 'maplibre'
        },
      },
    },
  },
})
