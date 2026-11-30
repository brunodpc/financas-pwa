import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // Caminhos relativos permitem publicar em qualquer subpasta do GitHub Pages.
  base: './',
  plugins: [react()],
})
