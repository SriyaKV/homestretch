import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Builds the website as one JavaScript module and one stylesheet for web/streamlit_app.py.
// Run `npm run build:streamlit` and commit web/streamlit-build/: Streamlit Community Cloud does not run npm.
export default defineConfig({
  plugins: [react()],
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: 'streamlit-build',
    emptyOutDir: true,
    copyPublicDir: false,
    minify: true,
    cssCodeSplit: false,
    rolldownOptions: { output: { minify: true } },
    lib: { entry: 'src/streamlit-entry.tsx', formats: ['es'], fileName: () => 'homestretch.js', cssFileName: 'homestretch' },
  },
})
