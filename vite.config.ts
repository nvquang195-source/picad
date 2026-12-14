import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath } from 'node:url';

const wasmDir = fileURLToPath(new URL('./node_modules/@mlightcad/libredwg-web/wasm', import.meta.url));

export default defineConfig(({ mode }) => ({
  base: './',
  resolve: { alias: [{ find: /^@libredwg-wasm\//, replacement: wasmDir + '/' }] },
  plugins: [
    preact(),
    VitePWA({
      disable: mode === 'android' || mode === 'desktop',
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,wasm,woff2,webmanifest,dxf}'],
        maximumFileSizeToCacheInBytes: 16 * 1024 * 1024,
      },
      manifest: {
        name: 'PiCAD Pro – Xem, đo và vẽ bản vẽ CAD',
        short_name: 'PiCAD',
        description: 'Xem bản vẽ DWG/DXF, đo khoảng cách, diện tích, góc và vẽ thêm bằng lệnh như AutoCAD trên điện thoại và máy tính. Tác giả: Nguyễn Văn Quang.',
        lang: 'vi',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        background_color: '#16191f',
        theme_color: '#16191f',
        categories: ['productivity', 'utilities'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
        file_handlers: [
          { action: './', accept: { 'application/acad': ['.dwg'], 'image/vnd.dwg': ['.dwg'], 'application/dxf': ['.dxf'] } },
        ],
        share_target: {
          action: './share-target',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            files: [{ name: 'file', accept: ['.dwg', '.dxf', 'application/acad', 'image/vnd.dwg', 'application/dxf', 'image/vnd.dxf', 'application/octet-stream'] }],
          },
        },
      } as any, // eslint-disable-line @typescript-eslint/no-explicit-any
    }),
  ],
  worker: { format: 'es' },
  // bản Android (Capacitor) và bản máy tính (Electron) đóng gói sẵn, không cần service worker
  build: { target: 'es2020', chunkSizeWarningLimit: 2000, outDir: mode === 'android' ? 'dist-android' : mode === 'desktop' ? 'dist-desktop' : 'dist' },
  test: { environment: 'node' },
}) as any); // eslint-disable-line @typescript-eslint/no-explicit-any
