// Budowanie interfejsu: `npm run build` zapisuje pliki do app/static/ (serwuje je FastAPI pod /ui/).
// Tryb deweloperski: `npm run dev` (http://127.0.0.1:5173/ui/) – żądania /api przekazywane do `python -m app` na porcie 8000.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: '/ui/',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: '../app/static',
    emptyOutDir: true,
    chunkSizeWarningLimit: 800,
  },
  server: {
    host: '127.0.0.1',
    proxy: { '/api': 'http://127.0.0.1:8000', '/docs': 'http://127.0.0.1:8000', '/openapi.json': 'http://127.0.0.1:8000' },
  },
});
