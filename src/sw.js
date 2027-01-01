import { applyAction } from './model.js';
import { get, put } from './db.js';
import { fromShare } from './mail.js';
import { syncWeb } from './notify-web.js';

const CACHE = 'dafare-__VERSION__';
const FILES = __FILES__;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('dafare-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const { request: r } = e;
  if (r.method === 'POST' && new URL(r.url).pathname.endsWith('/share')) {
    e.respondWith((async () => {
      const f = await r.formData();
      const text = [f.get('text'), f.get('url')].filter(Boolean).join('\n');
      await put(fromShare({ subject: f.get('title'), text }));
      return Response.redirect('./', 303);
    })());
    return;
  }
  const url = new URL(r.url);
  if (r.method !== 'GET' || url.origin !== location.origin) return;
  // Solo la pagina dell'app viene dalla cache: un altro indirizzo (app/da-fare.apk, gli aggiornamenti) va alla rete.
  const root = new URL('./', location.href).pathname, page = url.pathname === root || url.pathname === `${root}index.html`;
  if (r.mode === 'navigate' ? !page : url.pathname.startsWith(`${root}app/`)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(r.mode === 'navigate' ? './' : r, { ignoreSearch: true });
    return hit ?? fetch(r);
  })());
});

self.addEventListener('notificationclick', (e) => {
  const { data, tag } = e.notification;
  // Toccare un todo fissato apre l'app ma non toglie la notifica.
  if (e.action || !tag.startsWith('pin-')) e.notification.close();
  e.waitUntil((async () => {
    const t = await get(data.id);
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (t && e.action) {
      const next = applyAction(t, e.action);
      await put(next);
      await syncWeb(self.registration, next);
      wins.forEach((w) => w.postMessage('changed'));
    } else if (wins[0]) await wins[0].focus();
    else await self.clients.openWindow('./');
  })());
});
