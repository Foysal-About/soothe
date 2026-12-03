/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    chunkSizeWarningLimit: 900,
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'three', test: /node_modules[\\/]three[\\/]/, priority: 20 }] } } }, // three.js caches separately from the game code
  },
  test: { include: ['src/**/*.test.ts'] }, // supabase/sql.test.mjs runs under node --test (npm run test:sql)
})
