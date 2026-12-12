import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In development the website calls the API on port 8000. In production it calls VITE_API_URL
// (the Hugging Face Space), or its own origin when one container serves both.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:8000' } },
})
