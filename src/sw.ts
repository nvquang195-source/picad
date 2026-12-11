/// <reference lib="webworker" />
/**
 * Service worker của PiCAD:
 * - Lưu sẵn toàn bộ app (kể cả bộ đọc DWG WebAssembly) để dùng offline.
 * - Nhận file được chia sẻ từ ứng dụng khác (Zalo, Drive, Files...) qua share_target.
 */
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare let self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<{ url: string; revision: string | null }> };

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

try {
  registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')));
} catch {
  /* bỏ qua khi chạy dev */
}

self.addEventListener('fetch', (event: FetchEvent) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith((async () => {
      try {
        const form = await event.request.formData();
        const file = form.get('file') as File | null;
        if (file) {
          const cache = await caches.open('picad-share');
          await cache.put('/__shared-file', new Response(file, {
            headers: { 'X-File-Name': encodeURIComponent(file.name || 'ban-ve.dwg') },
          }));
        }
      } catch { /* bỏ qua */ }
      return Response.redirect(new URL('./?share=1', self.registration.scope).href, 303);
    })());
  }
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});
