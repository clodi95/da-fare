// Prova la metà JavaScript dell'app Android: Chrome con un finto ponte Capacitor.
// Registra le notifiche inviate al plugin in android/app/src/test/resources/payloads.json,
// che il test Java NotificationsTest consegna poi al plugin vero.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png' };
const srv = createServer(async (q, r) => {
  const f = q.url === '/' ? '/index.html' : q.url;
  try { const b = await readFile('www' + f); r.setHeader('content-type', mime[f.split('.').pop()] ?? 'application/octet-stream'); r.end(b); } catch { r.statusCode = 404; r.end(); }
}).listen(0);
const browser = await chromium.launch({ executablePath: process.env.PW_EXE });
const p = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'it-IT' });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await p.addInitScript(() => {
  const P = { LocalNotifications: ['createChannel', 'registerActionTypes', 'checkPermissions', 'requestPermissions', 'schedule', 'cancel', 'getDeliveredNotifications', 'removeDeliveredNotificationsById'], Preferences: ['set'], App: ['minimizeApp'] };
  window.androidBridge = {}; window.shown = new Map(); window.pending = new Map(); window.calls = []; window.cb = {}; window.perm = 'prompt';
  window.Capacitor = {
    PluginHeaders: Object.entries(P).map(([name, ms]) => ({ name, methods: [...ms.map((n) => ({ name: n, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener' }] })),
    nativeCallback: (pl, m, o, cb) => { window.cb[o.eventName] = cb; return 'x'; },
    nativePromise: async (pl, m, o) => {
      o = JSON.parse(JSON.stringify(o ?? {})); calls.push({ m, o });
      if (m === 'checkPermissions') return { display: perm };
      if (m === 'requestPermissions') return { display: (perm = 'granted') };
      if (m === 'schedule') for (const n of o.notifications) (n.schedule ? pending : shown).set(n.id, n);
      if (m === 'cancel') o.notifications.forEach((n) => pending.delete(n.id));
      if (m === 'removeDeliveredNotificationsById') o.ids.forEach((i) => shown.delete(i));
      if (m === 'getDeliveredNotifications') return { notifications: [...shown.values()] };
      return {};
    },
  };
});
const st = () => p.evaluate(() => ({ shown: [...shown.values()], pending: [...pending.values()], pins: JSON.parse(calls.filter((c) => c.m === 'set').at(-1)?.o.value ?? '[]') }));
const until = async (f, m) => { for (let i = 0; i < 40; i++) { const s = await st(); if (f(s)) return s; await p.waitForTimeout(100); } assert.fail(m + JSON.stringify(await st())); };
await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForSelector('.empty');
await p.click('#add'); await p.fill('#f-title', 'Comprare il latte'); await p.click('.chip'); await p.check('#f-pin');
assert.match(await p.textContent('#hint'), /^Avviso [^,]*\.$/);
await p.click('.primary');
let s = await until((s) => s.shown.length === 1 && s.pending.length === 1 && s.pins.length === 1, 'fissa + scadenza ');
const types = await p.evaluate(() => calls.find((c) => c.m === 'registerActionTypes').o.types);
await mkdir('android/app/src/test/resources', { recursive: true });
await writeFile('android/app/src/test/resources/payloads.json', JSON.stringify({ types, pin: s.shown[0], reminder: s.pending[0] }, null, 2) + '\n');
const fire = (n, actionId) => p.evaluate(([n, actionId]) => { shown.delete(n.id); cb.localNotificationActionPerformed({ actionId, notification: n }); }, [n, actionId]);
const [pin, rem] = [s.shown[0], s.pending[0]];
await fire(pin, 'tap'); await until((s) => s.shown.length === 1, 'tocco: deve tornare ');
await fire(rem, 'snooze'); s = await until((s) => s.pending[0]?.schedule.at !== rem.schedule.at, 'rimanda ');
assert.ok(Math.abs(new Date(s.pending[0].schedule.at) - Date.now() - 6e5) < 5e3);
await fire(rem, 'done'); await until((s) => !s.shown.length && !s.pending.length && !s.pins.length, 'fatto ');
await p.click('#undo'); await until((s) => s.shown.length === 1 && s.pending.length === 1, 'annulla ');
await p.click('.pin'); await until((s) => !s.shown.length && s.pending.length === 1, 'togli ');
await p.click('.title'); await p.evaluate(() => cb.backButton({})); assert.equal(await p.isVisible('#sheet'), false);
assert.deepEqual(errs, []); console.log('ponte nativo ok'); await browser.close(); srv.close();
