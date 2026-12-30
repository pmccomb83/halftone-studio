import { fileURLToPath, URL } from 'node:url';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const previewHost = process.env.PREVIEW_HOST;
const packageJson = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string; repository: string };
const packageVersion = packageJson.version;
const repoUrl = packageJson.repository;

export default defineConfig(({ mode }) => {
  // The desktop build runs inside Electron and serves its own files, so it
  // does not need the service worker or the web app manifest.
  const desktop = mode === 'desktop';

  return {
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    define: {
      __APP_VERSION__: JSON.stringify(packageVersion),
      __REPO_URL__: JSON.stringify(repoUrl),
    },
    plugins: [
      react(),
      tailwindcss(),
      ...(desktop
        ? []
        : [
            VitePWA({
              registerType: 'autoUpdate',
              injectRegister: 'auto',
              useCredentials: true,
              includeAssets: ['icon.svg', 'apple-touch-icon.png', 'favicon.ico'],
              manifest: {
                name: 'Halftone Studio',
                short_name: 'Halftone',
                description:
                  'A warm, focused studio for recording takes and finishing your music with a mastering chain.',
                theme_color: '#1c1b18',
                background_color: '#f2eee6',
                display: 'standalone',
                orientation: 'any',
                start_url: '/',
                scope: '/',
                categories: ['music', 'productivity'],
                icons: [
                  {
                    src: '/pwa-192x192.png',
                    sizes: '192x192',
                    type: 'image/png',
                  },
                  {
                    src: '/pwa-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                  },
                  {
                    src: '/pwa-maskable-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'maskable',
                  },
                ],
              },
              workbox: {
                globPatterns: ['**/*.{js,css,html,svg,png,ico,woff,woff2,bin}'],
                maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
                navigateFallback: 'index.html',
                cleanupOutdatedCaches: true,
                clientsClaim: true,
                skipWaiting: true,
              },
            }),
          ]),
    ],
    server: {
      host: '0.0.0.0',
      port: 3000,
      headers: { 'Cache-Control': 'no-store' },
    },
    preview: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: previewHost ? [previewHost] : [],
      headers: { 'Cache-Control': 'no-store' },
    },
  };
});
