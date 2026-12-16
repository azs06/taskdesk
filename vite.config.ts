import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Compress once per build, off the request path. Keep the originals for file: loads and older clients.
function compressedAssets(): Plugin {
  return {
    name: 'taskdesk-compressed-assets',
    apply: 'build',
    enforce: 'post',
    writeBundle({ dir }, bundle) {
      if (!dir) return;
      // Vite still rewrites preload links during generateBundle. Compress the final bytes on disk.
      for (const name of Object.keys(bundle)) {
        if (!/^assets\/.*\.(js|css)$/.test(name)) continue;
        const file = join(dir, name);
        const data = readFileSync(file);
        if (data.length < 4096) continue;
        const save = (suffix: string, bytes: Buffer) => {
          // A running watch build must never serve a partial stream under an immutable URL.
          writeFileSync(file + suffix + '.tmp', bytes);
          renameSync(file + suffix + '.tmp', file + suffix);
        };
        save('.br', brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }));
        save('.gz', gzipSync(data));
      }
    },
  };
}

export default defineConfig({
  root: 'web',
  plugins: [react(), tailwindcss(), compressedAssets()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    // where.html: the desktop app's own first screen where it has no service (Windows, web/where.tsx); demo.html: the
    // demo with sample tasks, answered in the page (web/demo.tsx).
    rollupOptions: { input: { main: fileURLToPath(new URL('web/index.html', import.meta.url)), where: fileURLToPath(new URL('web/where.html', import.meta.url)), demo: fileURLToPath(new URL('web/demo.html', import.meta.url)) } },
  },
  server: {
    port: 5271,
    proxy: {
      '/api': { target: 'http://127.0.0.1:5270', headers: { host: '127.0.0.1:5270' } },
      '/ws': { target: 'ws://127.0.0.1:5270', ws: true },
      '/pty': { target: 'ws://127.0.0.1:5270', ws: true },
    },
  },
});
