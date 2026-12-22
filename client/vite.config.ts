import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // During development the frontend runs on :5173 and the API on :5000.
    // Every request to /api is forwarded to the API, so the code can always use
    // relative URLs like fetch('/api/tasks') — the same URLs work in production.
    proxy: {
      '/api': 'http://localhost:5000',
    },
  },
})
