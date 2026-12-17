import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'fs';
import { defineConfig, type Plugin } from 'vite';

import runtimeErrorOverlay from '@replit/vite-plugin-runtime-error-modal';

const rawPort = process.env.PORT ?? '5173';

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH ?? '/';


// The site's security policy must allow the API and map servers, which can live on
// other hosts (or inside a government network for an on-premises install).
function originOf(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

function securityHeadersForThisBuild(): Plugin {
  let outDir = '';
  return {
    name: 'orkiva-security-headers',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      const file = path.join(outDir, '_headers');
      if (!fs.existsSync(file)) return;
      const extra = [
        originOf(process.env.VITE_API_ORIGIN),
        originOf(process.env.VITE_MAP_STYLE_URL),
        ...(process.env.VITE_EXTRA_CONNECT_ORIGINS ?? '').split(/[\s,]+/).map(originOf),
      ].filter((origin): origin is string => Boolean(origin) && origin !== 'null');
      if (extra.length === 0) return;
      const unique = [...new Set(extra)];
      const text = fs.readFileSync(file, 'utf8').replace(
        /(connect-src|img-src)([^;]*);/g,
        (_match, directive: string, sources: string) => {
          const have = new Set(sources.trim().split(/\s+/));
          const add = unique.filter((origin) => !have.has(origin));
          return `${directive}${sources}${add.length ? ' ' + add.join(' ') : ''};`;
        },
      );
      fs.writeFileSync(file, text);
    },
  };
}

export default defineConfig({
  base: basePath,
  plugins: [
    react(),
    tailwindcss(),
    securityHeadersForThisBuild(),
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
          if (normalized.includes('/artifacts/orkiva-vision/src/components/ui/')) return 'ui-components';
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
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port,
    host: '0.0.0.0',
    allowedHosts: true,
  },
});
