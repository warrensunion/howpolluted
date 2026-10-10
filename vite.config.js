import { defineConfig } from 'vite';
import { apiPlugin } from './server/vite.js';

export default defineConfig({
  plugins: [apiPlugin()],
  server: { port: Number(process.env.PORT) || 5173 },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
