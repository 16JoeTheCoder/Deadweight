import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  resolve: {
    alias: { '@shared': fileURLToPath(new URL('../shared', import.meta.url)) },
  },
  optimizeDeps: {
    exclude: ['@babylonjs/havok'],
  },
  server: {
    fs: {
      allow: ['..'],
    },
  },
});
