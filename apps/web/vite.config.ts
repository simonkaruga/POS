import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'path';
import fs from 'fs';

/**
 * The public landing page lives in apps/landing (plain HTML, also deployable on its own). This publishes it inside the
 * app at /welcome/, the page a first-time browser visitor sees before signing in (src/lib/landingGate.ts decides who).
 * Links to the app's own origin become same-site links, so "Log in" and "Start free" stay on this deployment.
 */
function landingSite(): Plugin {
  const dir = path.resolve(import.meta.dirname, '../landing');
  const skip = /\.(md|mjs)$/;
  const origins = ['https://faida-pos.vercel.app', process.env.FAIDA_WEB_ORIGIN].filter((o): o is string => !!o);
  const types: Record<string, string> = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
    '.png': 'image/png', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  };
  const sameSite = (html: string) => origins.reduce(
    // A bare origin link meant "open the app": that is the sign-in screen (/ would send a new visitor back here).
    (out, o) => out.split(`"${o}"`).join('"/login"').split(`${o}//`).join('/').split(`${o}/`).join('/'),
    html,
  );
  let outDir = 'dist';
  return {
    name: 'faida-landing-site',
    configResolved(config) { outDir = path.resolve(config.root, config.build.outDir); },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0];
        if (url === '/welcome') { res.statusCode = 302; res.setHeader('Location', '/welcome/'); res.end(); return; }
        if (!url.startsWith('/welcome/')) return next();
        const rel = decodeURIComponent(url.slice('/welcome/'.length)) || 'index.html';
        const file = path.resolve(dir, rel);
        if (!file.startsWith(dir + path.sep) || skip.test(file) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return next();
        const ext = path.extname(file);
        res.setHeader('Content-Type', types[ext] ?? 'application/octet-stream');
        res.end(ext === '.html' ? sameSite(fs.readFileSync(file, 'utf8')) : fs.readFileSync(file));
      });
    },
    writeBundle() {
      const dest = path.join(outDir, 'welcome');
      fs.mkdirSync(dest, { recursive: true });
      // Top-level pages and assets, plus one level of asset folders (img/ holds the site's photographs).
      const copyDir = (from: string, to: string, depth: number) => {
        fs.mkdirSync(to, { recursive: true });
        for (const name of fs.readdirSync(from)) {
          const src = path.join(from, name);
          if (skip.test(name) || name === 'node_modules') continue;
          if (fs.statSync(src).isDirectory()) { if (depth < 1) copyDir(src, path.join(to, name), depth + 1); continue; }
          if (name.endsWith('.html')) fs.writeFileSync(path.join(to, name), sameSite(fs.readFileSync(src, 'utf8')));
          else fs.copyFileSync(src, path.join(to, name));
        }
      };
      copyDir(dir, dest, 0);
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    landingSite(),
    VitePWA({
      registerType: 'autoUpdate',
      // main.tsx registers the worker itself (the same call the plugin would inject), because the desktop app must not.
      injectRegister: null,
      includeAssets: ['favicon.png', 'logo.png', 'icons/*.png'],
      manifest: {
        name: 'Faida POS',
        short_name: 'Faida POS',
        description: 'Modern Point of Sale system for Kenyan businesses',
        theme_color: '#01275C',
        background_color: '#F3F6FC',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        categories: ['business', 'finance', 'productivity'],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // The landing page is for visitors, not tills: keep it out of the offline copy.
        globIgnores: ['welcome/**'],
        navigateFallback: '/index.html',
        // Links we hand to customers and suppliers must always fetch a fresh shell.
        // navigateFallback answers every navigation from the precache, so a device
        // that has the app cached can open /track/... on a months-old bundle — which
        // is how a public page ends up showing the staff login instead. First-time
        // visitors have no service worker and were never affected; the operator's
        // own browser was.
        navigateFallbackDenylist: [
          /^\/api\//,
          /^\/offline\.html$/,
          /^\/track\//,
          /^\/quote\//,
          /^\/shop\//,
          /^\/pay\//,
          /^\/menu\//,
          /^\/order\//,
          /^\/portal/,
          /^\/affiliate/,
          /^\/welcome/,
        ],
        runtimeCaching: [
          {
            urlPattern: /^\/api\/v1\/(items|customers)/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-data-cache',
              // NetworkFirst only serves this when the network fails, so keeping it for a week costs nothing while
              // online and lets a till reloaded during a long outage still show its items and customers.
              expiration: { maxEntries: 100, maxAgeSeconds: 7 * 24 * 3600 },
              networkTimeoutSeconds: 5,
            },
          },
          {
            urlPattern: /^\/api\/v1\/(sales|loyalty|etims|payments|gift-cards|notifications)/,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^\/api\//,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-cache',
              expiration: { maxEntries: 200, maxAgeSeconds: 3600 },
              networkTimeoutSeconds: 10,
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
      // Resolve the shared package locally — no workspace install needed
      '@pos/shared': path.resolve(import.meta.dirname, '../../packages/shared/index.ts'),
      '@pos/print-core': path.resolve(import.meta.dirname, '../../packages/print-core/src/index.ts'),
    },
  },
  server: {
    port: 3005,
    proxy: {
      '/api': {
        // The API's dev port; override with VITE_API_PROXY when it runs elsewhere (a second API, a remote one).
        target: process.env.VITE_API_PROXY ?? 'http://localhost:3010',
        changeOrigin: true,
      },
    },
    // Use polling to avoid ENOSPC inotify watcher limit on Linux
    watch: {
      usePolling: true,
      interval: 500,
    },
  },
});
