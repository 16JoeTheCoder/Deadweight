import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  resolve: {
    alias: { '@shared': fileURLToPath(new URL('../shared', import.meta.url)) },
  },
  server: {
    // Rooms while developing: `npm run serve` in a second terminal.
    proxy: { '/health': 'http://localhost:2567', '/ws': { target: 'ws://localhost:2567', ws: true } },
    fs: {
      allow: ['..'],
    },
  },
});
