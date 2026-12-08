import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(),],
  // The WebP encoder (lib/webCopyEncoder.js) loads its .wasm next to its own
  // file; pre-bundling would move the JS away from it.
  optimizeDeps: { exclude: ['@jsquash/webp'] },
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
