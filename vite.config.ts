import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  const isClientOnly = (process.env.CABINETORA_APP || '').trim().toLowerCase() === 'client';

  const rollupInput: Record<string, string> = isClientOnly
    ? { main: path.resolve(import.meta.dirname, 'index.html') }
    : {
        main: path.resolve(import.meta.dirname, 'index.html'),
        admin: path.resolve(import.meta.dirname, 'admin.html'),
        support: path.resolve(import.meta.dirname, 'support.html'),
      };

  return {
    build: {
      outDir: 'dist',
      rollupOptions: {
        input: rollupInput,
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'safe-pwa-dev-sw-hmr',
        apply: 'serve',
        enforce: 'pre',
        load(id: string) {
          if (
            id === '\0/@vite-plugin-pwa/pwa-entry-point-loaded' ||
            id === '/@vite-plugin-pwa/pwa-entry-point-loaded'
          ) {
            // SW registration in dev is handled directly by virtual:pwa-register in main.tsx;
            // skip import.meta.hot.send() which throws when HMR WebSocket is disabled/closed.
            return 'export default function registerDevSW() {}\n';
          }
          return undefined;
        },
      },
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon-v2.png', 'apple-touch-icon-v2.png', 'pwa-192x192-v2.png', 'pwa-512x512-v2.png', 'pwa-maskable-512x512-v2.png'],
        manifest: {
          id: '/',
          name: 'CabinetOra',
          short_name: 'CabinetOra',
          description: 'Cabinet Design & Manufacturing Software — 2D/3D cabinet design, cutting lists, material calculations & board optimisation.',
          theme_color: '#082D5B',
          background_color: '#F5F7FA',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192-v2.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512-v2.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512-v2.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,json}'],
          maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
          navigateFallbackDenylist: [/^\/api\//, /^\/admin/, /^\/support/, /^\/_cloudshell(?:\/|$)/],
          runtimeCaching: [
            {
              urlPattern: /^\/api\//,
              handler: 'NetworkOnly',
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      allowedHosts: true as const,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
