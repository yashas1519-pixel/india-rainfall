/// <reference types="vitest/config" />
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, type Connect, type Plugin } from 'vite';
import { createReadStream, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA_DIR = resolve(fileURLToPath(new URL('.', import.meta.url)), '../data');

/**
 * Serve /data/* from ../data/* as raw bytes in dev and preview: no transforms, no
 * Content-Encoding (the shards are gzip *inside*; the browser unzips them itself).
 */
function serveData(): Plugin {
  const handler: Connect.NextHandleFunction = (req, res, next) => {
    let rel: string;
    try {
      rel = decodeURIComponent((req.url ?? '/').split('?')[0]);
    } catch {
      res.statusCode = 400;
      return res.end();
    }
    const file = resolve(DATA_DIR, '.' + rel);
    if (!file.startsWith(DATA_DIR + sep)) {
      res.statusCode = 403;
      return res.end();
    }
    let size: number;
    try {
      const st = statSync(file);
      if (!st.isFile()) throw new Error('not a file');
      size = st.size;
    } catch {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain');
      return res.end('not found');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    res.statusCode = 200;
    res.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : 'application/octet-stream');
    res.setHeader('Content-Length', String(size));
    res.setHeader('Cache-Control', 'no-cache');
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  };
  return {
    name: 'serve-data',
    configureServer(server) {
      server.middlewares.use('/data', handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/data', handler);
    },
  };
}

/** Preload the two hot font files so text doesn't reflow after first paint. */
function preloadFonts(): Plugin {
  return {
    name: 'preload-fonts',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        if (!ctx.bundle) return [];
        return Object.keys(ctx.bundle)
          .filter((f) => /plus-jakarta-sans-latin-(500|700)-normal.*\.woff2$/.test(f))
          .map((f) => ({
            tag: 'link',
            attrs: { rel: 'preload', href: `./${f}`, as: 'font', type: 'font/woff2', crossorigin: '' },
            injectTo: 'head' as const,
          }));
      },
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [svelte(), serveData(), preloadFonts()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    target: 'es2022',
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
