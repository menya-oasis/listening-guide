// 試作ページ用。何もしない (いつものページの sw.js から離すためだけに置く)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
