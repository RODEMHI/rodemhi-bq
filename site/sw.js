// 홈 화면 앱용 서비스 워커: 화면 이동만 네트워크 우선, 인터넷이 끊기면 안내 페이지. 다른 파일은 캐시하지 않습니다(배포 즉시 반영).
const C = 'bq-offline-v2';
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(['/offline']))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => { if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('/offline'))); });
