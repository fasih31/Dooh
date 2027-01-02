import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'fs';
import { createHash } from 'crypto';
import { defineConfig, type Plugin } from 'vite';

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

/** Gives the service worker's cache the name of this build, so a new version never mixes with files of the one before. */
function serviceWorkerStamp(): Plugin {
  let outDir = '';
  let stamp = '';
  return {
    name: 'orkiva-sw-stamp',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    writeBundle(_options, bundle) {
      // The names hold a hash of each file's content, so the same code always gives the same stamp.
      stamp = createHash('sha256').update(Object.keys(bundle).sort().join('\n')).digest('hex').slice(0, 12);
    },
    closeBundle() {
      const file = path.join(outDir, 'sw.js');
      if (!stamp || !fs.existsSync(file)) return;
      const text = fs.readFileSync(file, 'utf8');
      if (!text.includes('orkiva-grid-shell-dev')) throw new Error('public/sw.js no longer has the cache name this build stamps');
      fs.writeFileSync(file, text.replace('orkiva-grid-shell-dev', `orkiva-grid-shell-${stamp}`));
    },
  };
}

/**
 * Each icon is its own tiny file, and dozens of tiny downloads are slower than one. The ones the website shows are
 * one download, and the rest come together with the signed-in app.
 */
function websiteIcons(): Set<string> {
  const src = path.resolve(import.meta.dirname, 'src');
  const onWebsite = /^(pages\/(site-|public-|premium-public|auth|account-pages)|components\/(site-|join-link|motion|legal-details|language-switch|demo-role-picker|rows))/;
  const names = new Set<string>();
  for (const dir of ['pages', 'components'])
    for (const file of fs.readdirSync(path.join(src, dir))) {
      if (!onWebsite.test(`${dir}/${file}`) || !file.endsWith('.tsx')) continue;
      const found = /import \{([^}]*)\} from ["']lucide-react["']/.exec(fs.readFileSync(path.join(src, dir, file), 'utf8'));
      for (const name of found?.[1].split(',') ?? []) names.add(name.replace(/ as .*/, '').replace(/^\s*type /, '').trim());
    }
  const list = fs.readFileSync(path.resolve(import.meta.dirname, 'node_modules/lucide-react/dist/esm/lucide-react.js'), 'utf8');
  const files = new Set<string>();
  for (const [, exported, file] of list.matchAll(/export \{([^}]*)\} from '\.\/icons\/([\w-]+)\.js'/g))
    if (exported.split(',').some((name) => names.has(name.replace('default as', '').trim()))) files.add(file);
  return files;
}
const siteIcons = websiteIcons();
const CORE = new Set(['site-lang', 'date-text', 'api-url', 'error-boundary', 'wake-retry', 'wake-notice', 'pwa']);
const SHARED = new Set([
  'workspace-context', 'session-cache', 'drafts', 'device-preferences', 'space', 'analytics', 'lazy-page', 'countries', 'cities', 'place-names', 'dates',
  'site-country', 'site-count', 'site-theme', 'signup-open', 'demo-link', 'join-link', 'language-switch', 'photo', 'motion-pref', 'return-path',
]);

export default defineConfig({
  base: basePath,
  plugins: [
    react(),
    tailwindcss(),
    securityHeadersForThisBuild(),
    serviceWorkerStamp(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
    },
    dedupe: ['react', 'react-dom'],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist/public'),
    emptyOutDir: true,
    // Read and then removed by scripts/generate-orkiva-seo.mjs, which names each page's files in its first HTML.
    manifest: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replaceAll('\\', '/');
          // The app's Arabic is many small files, one per part of the app. The reader needs them together: one download.
          if (normalized.includes('/src/lib/app-ar/')) return 'app-arabic';
          if (normalized.includes('/maplibre-gl/') || normalized.includes('/@mapbox/')) return 'map-engine';
          const icon = /\/lucide-react\/dist\/esm\/icons\/([\w-]+)\.js/.exec(normalized)?.[1];
          if (icon) return siteIcons.has(icon) ? 'icons' : 'app-icons';
          if (normalized.includes('/node_modules/lucide-react/')) return 'icons';
          // What every page needs. Any other library goes with the pages that use it.
          if (/\/node_modules\/(react|react-dom|scheduler|wouter|regexparam|mitt|use-sync-external-store|@fontsource-variable)\//.test(normalized)) return 'vendor';
          // Small files that nearly every page shares, kept together for the same reason as the icons. A file placed
          // here brings along what it imports, so "core" names what the screen player needs too.
          const lib = /\/src\/(?:lib|components)\/([\w-]+)\.tsx?$/.exec(normalized)?.[1];
          if (lib && CORE.has(lib)) return 'core';
          if (lib && SHARED.has(lib)) return 'shared';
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
