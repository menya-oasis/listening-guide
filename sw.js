// 一度開けば、電波がない所でも開けるようにする。ページは毎回サーバーに新しい版を聞き、3 秒で返事がなければ取っておいたものを出す
// キャッシュは自分の分だけを扱う (同じアドレスに ExoSpace もあるため、ほかの名前には触らない)
const BOX = 'listening-guide-app', FILES = ['./', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-180.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(BOX).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (e.request.mode === 'navigate') {
    const net = fetch(e.request.url, { cache: 'no-cache' }).then((r) => { if (r.ok) { const cp = r.clone(); e.waitUntil(caches.open(BOX).then((c) => c.put('./', cp))); } return r; });
    const old = () => caches.open(BOX).then((c) => c.match('./'));
    e.respondWith(Promise.race([net, new Promise((r) => setTimeout(r, 3000))]).then((r) => (r && r.ok ? r : old().then((h) => h || net)), () => old().then((h) => h || Response.error())));
    e.waitUntil(net.catch(() => {})); return;
  }
  if (/\.(png|webmanifest)$/.test(u.pathname)) e.respondWith(caches.open(BOX).then((c) => c.match(e.request)).then((h) => h || fetch(e.request)));
});
