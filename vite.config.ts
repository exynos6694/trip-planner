import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: '여행 플래너',
        short_name: '여행플래너',
        description: '구글 지도와 AI로 여행 일정을 짜는 플래너',
        lang: 'ko',
        theme_color: '#f7f5f0',
        background_color: '#f7f5f0',
        display: 'standalone',
        start_url: '.',
        // 안드로이드: 홈 화면에 설치하면 구글 지도의 '공유' 목록에 이 앱이 나온다 (받는 쪽은 src/lib/shareIn.ts)
        share_target: { action: '.', method: 'GET', params: { title: 'title', text: 'text', url: 'url' } },
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: 'index.html',
        // 공유 서버 API는 서비스워커가 건드리지 않게
        navigateFallbackDenylist: [/^\/api\//],
        // 글꼴은 글자 묶음 파일이 수백 개라 미리 받지 않고, 쓴 것만 캐시에 남긴다
        // mjs: 무료 지도 엔진의 작업자 파일 (오프라인 지도에 필요)
        globPatterns: ['**/*.{js,mjs,css,html,svg,png}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.origin === self.location.origin && url.pathname.endsWith('.woff2'),
            handler: 'CacheFirst',
            options: { cacheName: 'fonts', expiration: { maxEntries: 300, maxAgeSeconds: 365 * 86400 } },
          },
        ],
      },
    }),
  ],
  test: { environment: 'node', include: ['src/**/*.test.ts', 'server/**/*.test.mjs'] },
  server: {
    host: false,
    // 공유 서버(npm run server)를 띄워 두면 개발 중에도 함께 쓰기 모드로 동작
    proxy: { '/api': { target: 'http://127.0.0.1:8790', changeOrigin: false } },
  },
});
