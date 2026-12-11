import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

import runtimeErrorOverlay from '@replit/vite-plugin-runtime-error-modal';

const rawPort = process.env.PORT ?? '5173';

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH ?? '/';

// Where /api requests are forwarded in dev and preview. Defaults to the API
// server's default port. Override with API_PROXY_TARGET if the API runs elsewhere.
const apiProxyTarget = process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:5000';
const apiProxyUrl = new URL(apiProxyTarget);
const apiProxyPort = Number(
  apiProxyUrl.port || (apiProxyUrl.protocol === 'https:' ? 443 : 80),
);
if (
  ['127.0.0.1', 'localhost', '0.0.0.0'].includes(apiProxyUrl.hostname) &&
  apiProxyPort === port
) {
  throw new Error(
    `The web server is set to port ${port}, which is also where /api is proxied ` +
      `(${apiProxyTarget}). Requests would loop back into this server. ` +
      `Run the web app on another port (for example PORT=5173) or set API_PROXY_TARGET.`,
  );
}

const apiProxy = {
  '/api': {
    target: apiProxyTarget,
    changeOrigin: true,
  },
};

export default defineConfig({
  base: basePath,
  plugins: [
    react(),
    tailwindcss(),
    runtimeErrorOverlay(),
    ...(process.env.NODE_ENV !== 'production' &&
    process.env.REPL_ID !== undefined
      ? [
          await import('@replit/vite-plugin-cartographer').then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, '..'),
            }),
          ),
          await import('@replit/vite-plugin-dev-banner').then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@assets': path.resolve(
        import.meta.dirname,
        '..',
        '..',
        'attached_assets',
      ),
    },
    dedupe: ['react', 'react-dom'],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist/public'),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replaceAll('\\', '/');
          if (normalized.includes('/artifacts/orkiva-grid/src/pages/')) return 'product-pages';
          if (normalized.includes('/artifacts/orkiva-grid/src/components/ui/')) return 'ui-components';
          if (normalized.includes('/lib/api-client-react/')) return 'api-client';
          if (normalized.includes('/maplibre-gl/') || normalized.includes('/@mapbox/')) return 'map-engine';
          if (normalized.includes('/node_modules/')) return 'vendor';
          return undefined;
        },
      },
    },
  },
  server: {
    port,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: true,
    fs: {
      strict: true,
    },
    proxy: apiProxy,
  },
  preview: {
    port,
    host: '0.0.0.0',
    allowedHosts: true,
    proxy: apiProxy,
  },
});
