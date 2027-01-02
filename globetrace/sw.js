// Ảnh, phông và dữ liệu: dùng bản đã lưu. Mã nguồn: ưu tiên bản mới trên mạng.
const C = 'travelrecap-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('travelrecap-') && x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const save = r => { if (r.ok && r.status === 200) { const c = r.clone(); e.waitUntil(caches.open(C).then(x => x.put(e.request, c))); } return r; };
  e.respondWith(/\/(assets|data|vendor)\//.test(u.pathname) ? caches.match(e.request).then(r => r || fetch(e.request).then(save)) : fetch(e.request).then(save).catch(() => caches.match(e.request)));
});
