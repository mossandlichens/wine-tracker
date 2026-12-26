import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: import.meta.dirname,
  // Relative addresses, so the app runs under any path, such as /wine-tracker/.
  base: './',
  plugins: [react()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    // Parts loaded after sign-in go to members/, which the server only sends to members.
    rollupOptions: { output: { chunkFileNames: 'members/[name]-[hash].js' } },
  },
  server: { proxy: { '/api': 'http://localhost:3000' } },
})
