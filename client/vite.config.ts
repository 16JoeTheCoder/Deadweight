import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const shared = fileURLToPath(new URL('../shared', import.meta.url)), src = fileURLToPath(new URL('./src', import.meta.url)), dist = fileURLToPath(new URL('./dist', import.meta.url));
/** The same sources give the same id, so building twice sends nobody away. */
function buildId(): string {
  const h = createHash('sha256');
  for (const dir of [shared, src]) for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()) if (/\.(ts|css)$/.test(f) && !/^(test|train)\b/.test(f)) h.update(f).update(readFileSync(join(dir, f)));
  return h.digest('hex').slice(0, 12);
}

export default defineConfig(({ command }) => {
  const id = command === 'build' ? buildId() : 'dev';
  return {
    define: { __BUILD__: JSON.stringify(id) },
    // The room server reads this and turns away pages of another build.
    plugins: [{ name: 'build-id', apply: 'build', closeBundle() { mkdirSync(dist, { recursive: true }); writeFileSync(join(dist, 'build.txt'), id); } }],
    resolve: {
      alias: { '@shared': shared },
    },
    server: {
      // Rooms while developing: `npm run serve` in a second terminal.
      proxy: { '/health': 'http://localhost:2567', '/ws': { target: 'ws://localhost:2567', ws: true } },
      fs: {
        allow: ['..'],
      },
    },
  };
});
