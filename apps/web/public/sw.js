// Service worker tối giản: chỉ để trình duyệt cho phép "Cài đặt ứng dụng".
// KHÔNG cache dữ liệu (giá, phân tích luôn phải mới) — mọi request đi thẳng ra mạng.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return; // để trình duyệt tự xử lý mọi thứ khác
  e.respondWith(
    fetch(e.request).catch(
      () => new Response('<meta charset="utf-8"><body style="background:#0d1117;color:#ccc;font:16px system-ui;padding:40px;text-align:center">Mất kết nối mạng — mở lại khi có mạng nhé.</body>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
    ),
  );
});
