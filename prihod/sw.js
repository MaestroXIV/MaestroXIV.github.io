/* Keeps the app shell for a quick start and shows phone reminders. Data is never cached. */
var SHELL = 'prihod-shell-5', FILES = ['./', 'app.css', 'config.js', 'i18n.js', 'core.js', 'memstore.js', 'demo.js', 'xlsx.js', 'app.js', 'icon-192.png', 'fonts/inter-tight-latin-wght-normal.woff2', 'fonts/inter-tight-latin-ext-wght-normal.woff2'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(SHELL).then(function (c) { return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (k) { return Promise.all(k.filter(function (n) { return /^prihod-shell/.test(n) && n !== SHELL; }).map(function (n) { return caches.delete(n); })); }).then(function () { return self.clients.claim(); })); });
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET' || e.request.url.indexOf(self.registration.scope) !== 0) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(function (r) { if (r.ok) { var c = r.clone(); e.waitUntil(caches.open(SHELL).then(function (s) { return s.put(e.request, c); })); } return r; }).catch(function () { return caches.match(e.request, { ignoreSearch: true }).then(function (r) { return r || caches.match('./'); }); }));
});
self.addEventListener('push', function (e) {
  function show(n) { return self.registration.showNotification(n.title, { body: n.body, tag: n.key || n.id || 'prihod', icon: 'icon-192.png', badge: 'icon-192.png' }); }
  e.waitUntil(caches.open('prihod-auth').then(function (c) { return c.match('auth'); }).then(function (r) { return r.json(); }).then(function (a) { return fetch(a.api, { method: 'POST', body: JSON.stringify({ a: 'notices', t: a.token }) }); }).then(function (r) { return r.json(); }).then(function (r) {
    if (!r.ok || !r.ok.list.length) throw 0; return Promise.all(r.ok.list.map(show));
  }).catch(function () { return show({ title: 'Prihod', body: 'Imaš novo obvestilo. / You have a new notification.' }); }));
});
self.addEventListener('notificationclick', function (e) { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window' }).then(function (l) { return l.length ? l[0].focus() : self.clients.openWindow('./'); })); });
