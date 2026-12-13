import { brand } from '@repo/config/brand';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { handleSession } from './worker/session.ts';

export default defineConfig({
  server: { port: 5281, strictPort: true },
  build: { manifest: true },
  plugins: [
    {
      // The same /session endpoint as the Cloudflare worker, for dev and the browser tests.
      name: 'imprint-session',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (!req.url?.startsWith('/session')) {
            next();
            return;
          }
          const chunks: Buffer[] = [];
          req.on('data', (c: Buffer) => chunks.push(c));
          req.on('end', () => {
            const headers = new Headers();
            for (const [k, v] of Object.entries(req.headers)) {
              if (typeof v === 'string') headers.set(k, v);
            }
            const body = chunks.length ? Buffer.concat(chunks) : null;
            const request = new Request(
              `http://${req.headers.host ?? 'localhost'}${req.url ?? ''}`,
              {
                method: req.method ?? 'GET',
                headers,
                ...(body && req.method !== 'GET' ? { body } : {}),
              },
            );
            void handleSession(request).then(async (answer) => {
              if (!answer) {
                next();
                return;
              }
              res.statusCode = answer.status;
              answer.headers.forEach((v, k) => {
                res.setHeader(k, v);
              });
              res.end(Buffer.from(await answer.arrayBuffer()));
            });
          });
        });
      },
    },
    {
      name: 'brand-title',
      transformIndexHtml: (html) => html.replace('%APP_TITLE%', brand.loyalty.name),
    },
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      workbox: {
        // Customers' phones keep only the card offline. The merchant console and the counter
        // display (and the full Supabase client they share, the one large chunk) load when opened.
        manifestTransforms: [
          (entries) =>
            Promise.resolve({
              manifest: entries.filter(
                (e) => e.size < 300 * 1024 && !/assets\/(merchant|display)/.test(e.url),
              ),
              warnings: [],
            }),
        ],
      },
      manifest: {
        name: brand.loyalty.name,
        short_name: brand.loyalty.name,
        description: 'Your stamp card',
        lang: 'en-IN',
        display: 'standalone',
        start_url: '/',
        background_color: '#f6f1e8',
        theme_color: '#1f1a17',
      },
    }),
  ],
});
