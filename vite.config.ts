import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'autoUpdate',
        injectRegister: null,
        manifestFilename: 'manifest.webmanifest',
        includeAssets: [
          'ah-apple-touch-icon.png',
          'ah-icon-192.png',
          'ah-icon-512.png',
          'ah-icon-maskable-512.png',
          'assets/aistudio/bb7ffd80-87a5-4868-baee-d3d115e7e4c8_f20e21b0.png',
          'offline-packs/medical-ar-en-v1.json',
        ],
        manifest: {
          id: '/',
          name: 'Pharmacology – Drug Encyclopedia',
          short_name: 'Pharmacology',
          description:
            'موسوعة دوائية شخصية شاملة للصيدلي مع إدارة التصنيفات الهرمية، البدائل الذكية، والعمل دون إنترنت.',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          dir: 'rtl',
          lang: 'ar',
          theme_color: '#0284C7',
          background_color: '#FFFFFF',
          icons: [
            {
              src: '/ah-icon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/ah-icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/ah-icon-maskable-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        injectManifest: {
          rollupFormat: 'iife',
          dontCacheBustURLsMatching: /\.[0-9a-f]{8}\./,
          maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
          globPatterns: [
            'index.html',
            'assets/*.{js,mjs,css,woff,woff2,svg,png}',
            'assets/**/*.{js,mjs,css,woff,woff2,svg}',
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
          navigateFallback: '/',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'idb',
        'dompurify',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
        '@zxing/library',
        'pdfjs-dist',
        'xlsx',
        'workbox-window',
      ],
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
