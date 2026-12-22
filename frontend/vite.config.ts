import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Backend base URL: defaults to the local FastAPI on 7374. Override with
// DASHBOARD_API_URL when the API runs on another port/host.
const API_TARGET = process.env.DASHBOARD_API_URL || 'http://127.0.0.1:7374'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    host: true,
    allowedHosts: true,
    // Proxy /api requests to FastAPI backend (live_api.py)
    proxy: {
      '/api': {
        target: API_TARGET,
        changeOrigin: true,
        secure: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
})