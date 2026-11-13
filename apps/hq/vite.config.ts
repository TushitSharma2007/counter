import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { hqApi } from './server/api.ts';
import { hqConfig, HQ_PORT } from './server/config.ts';

// Counter HQ runs only on this PC: bound to 127.0.0.1, never built or deployed.
export default defineConfig(({ mode }) => {
  const config = hqConfig(mode, fileURLToPath(new URL('.', import.meta.url)));
  const api: Plugin = {
    name: 'counter-hq-api',
    configureServer(server) {
      const handle = hqApi(config);
      server.middlewares.use((req, res, next) => {
        void handle(req, res, next);
      });
    },
  };
  return {
    // HQ_ variables are read by the server above; none of them reach the page.
    envPrefix: 'VITE_',
    server: { host: '127.0.0.1', port: HQ_PORT, strictPort: true },
    plugins: [api, react(), tailwindcss()],
  };
});
