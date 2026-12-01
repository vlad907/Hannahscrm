import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const api = 'http://localhost:3001';
export default defineConfig({
  // GitHub Pages serves the site from /<repo>/
  base: process.env.VITE_DEMO === '1' ? '/Hannahscrm/' : '/',
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': api, '/t/': api, '/u/': api } },
});
