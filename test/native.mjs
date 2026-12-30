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
  const P = { LocalNotifications: ['createChannel', 'registerActionTypes', 'checkPermissions', 'requestPermissions', 'schedule', 'cancel', 'getDeliveredNotifications', 'removeDeliveredNotificationsById'], Preferences: ['set', 'get', 'keys', 'remove'], App: ['minimizeApp'], Filesystem: ['writeFile', 'appendFile', 'readdir', 'rmdir'], FileOpen: ['open'], Share: ['share'], SystemBars: ['setStyle'] };
  window.androidBridge = {}; window.shown = new Map(); window.pending = new Map(); window.calls = []; window.prefs = {}; window.cb = {}; window.perm = 'prompt'; window.noApp = false;
  window.Capacitor = {
    PluginHeaders: Object.entries(P).map(([name, ms]) => ({ name, methods: [...ms.map((n) => ({ name: n, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener' }] })),
    nativeCallback: (pl, m, o, cb) => { window.cb[o.eventName] = cb; return 'x'; },
    nativePromise: async (pl, m, o) => {
      o = JSON.parse(JSON.stringify(o ?? {})); calls.push({ m, o });
      if (m === 'keys') return { keys: Object.keys(prefs) };
      if (m === 'get') return { value: prefs[o.key] ?? null };
      if (m === 'remove') delete prefs[o.key];
      if (m === 'checkPermissions') return { display: perm };
      if (m === 'requestPermissions') return { display: (perm = 'granted') };
      if (m === 'schedule') for (const n of o.notifications) (n.schedule ? pending : shown).set(n.id, n);
      if (m === 'cancel') o.notifications.forEach((n) => pending.delete(n.id));
      if (m === 'removeDeliveredNotificationsById') o.ids.forEach((i) => shown.delete(i));
      if (m === 'getDeliveredNotifications') return { notifications: [...shown.values()] };
      if (m === 'writeFile') return { uri: 'file:///cache/' + o.path };
      if (m === 'readdir') return { files: [{ name: 'vecchio', mtime: 1 }, { name: 'nuovo', mtime: Date.now() }] };
      if (m === 'open' && noApp) throw Object.assign(new Error('x'), { code: 'NO_APP' });
      if (m === 'share') throw new Error('Share canceled');
      return {};
    },
  };
});
const spin = async (n, unit) => { for (const [id, i] of [['w-num', n], ['w-unit', unit]]) { await p.evaluate(([id, i]) => { const w = document.getElementById(id); w.scrollTop = i * w.firstChild.offsetHeight; }, [id, i]); await p.waitForFunction(([id, i]) => document.getElementById(id).getAttribute('aria-valuenow') === String(i), [id, i]); } };
const st = () => p.evaluate(() => ({ shown: [...shown.values()], pending: [...pending.values()], pins: JSON.parse(calls.filter((c) => c.m === 'set').at(-1)?.o.value ?? '[]') }));
const until = async (f, m) => { for (let i = 0; i < 40; i++) { const s = await st(); if (f(s)) return s; await p.waitForTimeout(100); } assert.fail(m + JSON.stringify(await st())); };
await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForSelector('.empty');
await p.click('#add'); await p.fill('#f-title', 'Comprare il latte'); await spin(1, 1); await p.check('#f-pin');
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
// email condivisa da FairEmail: prima proposta, poi todo
const mailShare = { subject: 'Preventivo caldaia', from: 'anna@example.com', text: 'Da: Anna Bianchi <anna@example.com>\nA: io@example.com\nOggetto: Preventivo caldaia\n\nMi confermi entro venerdì?\n\nhttps://link.fairemail.net/#12' };
const share = (id, v = mailShare) => p.evaluate(([id, v]) => { prefs['inbox-' + id] = JSON.stringify(v); cb.resume({}); }, [id, v]);
const before = await p.evaluate(() => calls.filter((c) => c.m === 'schedule').length);
await share('a'); await p.waitForSelector('.proposal'); await share('b'); await until(async () => 1, ''); await p.waitForTimeout(300);
assert.equal(await p.locator('.proposal').count(), 1); assert.deepEqual(await p.evaluate(() => Object.keys(prefs)), []);
if (process.argv[2]) await p.screenshot({ path: process.argv[2] + '/proposta.png' });
await p.click('.choices .text'); await p.waitForSelector('.proposal', { state: 'detached' }); await p.click('#undo'); await p.click('.proposal .main');
assert.equal(await p.getAttribute('#mail-link', 'href'), 'https://link.fairemail.net/#12');
if (process.argv[2]) await p.screenshot({ path: process.argv[2] + '/conferma.png' });
await spin(1, 2); await p.click('#save'); await p.waitForSelector('.proposal', { state: 'detached' });
await p.waitForSelector('.tomorrow .title:text-is("Preventivo caldaia")');
await until((s) => s.pending.some((n) => n.title === 'Preventivo caldaia'), 'avviso dopo la conferma ');
await p.click('#tabs [data-view=impostazioni]'); await share('c', { subject: 'Altra', text: 'x' }); await p.click('.yes'); await p.waitForSelector('.none .title:text-is("Altra")');
// sezioni: Indietro torna a Todo, poi esce; tema delle barre; copia dei dati con il pannello di condivisione
const last = (m) => p.evaluate((m) => calls.findLast((c) => c.m === m)?.o, m);
await p.click('#tabs [data-view=impostazioni]'); await p.check('[name=tema][value=dark]'); assert.equal((await last('setStyle')).style, 'DARK');
const said = await p.textContent('#toast-text'); await p.click('#export'); await p.waitForFunction(() => calls.some((c) => c.m === 'share'));
const file = await last('writeFile'); assert.equal(file.directory, 'CACHE'); assert.deepEqual((await last('share')).files, ['file:///cache/' + file.path]);
await p.waitForTimeout(300); assert.equal(await p.textContent('#toast-text'), said, 'chiudere la condivisione non è un errore');
const copy = Buffer.from(file.data, 'base64');
await p.evaluate(() => cb.backButton({})); assert.equal(await p.isVisible('#v-todo'), true); assert.equal(await last('minimizeApp'), undefined);
await p.evaluate(() => cb.backButton({})); await p.waitForFunction(() => calls.some((c) => c.m === 'minimizeApp'));
// riprendere la copia rimette avvisi e todo fissati
await p.evaluate(() => { shown.clear(); pending.clear(); }); await p.click('#tabs [data-view=impostazioni]');
await p.setInputFiles('#f-import', { name: 'c.dafare', mimeType: '', buffer: copy });
await until((s) => s.pending.some((n) => n.title === 'Preventivo caldaia'), 'avvisi dopo la copia ');
await p.click('#tabs [data-view=calendario]'); const tap = await p.evaluate(() => [...pending.values()][0]); await fire(tap, 'tap'); await p.waitForSelector('#v-todo:not([hidden])');
// allegato grande: passa a pezzi, arriva intero, si apre con un'altra app o si condivide
assert.deepEqual(await p.evaluate(() => calls.filter((c) => c.m === 'rmdir').map((c) => c.o.path)), ['aperti/vecchio']);
const big = Buffer.from(Array.from({ length: 7e6 }, (_, i) => (i * 7) % 251));
await p.click('.title:text-is("Altra")'); await p.setInputFiles('#f-any', { name: 'grande.pdf', mimeType: 'application/pdf', buffer: big }); await p.waitForSelector('#atts .file'); await p.click('#save');
await p.click('#tabs [data-view=dossier]'); await p.click('.open-folder:has-text("Senza dossier")');
const from = await p.evaluate(() => calls.length); await p.click('.file-main'); await p.waitForFunction(() => calls.some((c) => c.m === 'open'));
const parts = await p.evaluate((n) => calls.slice(n).filter((c) => /writeFile|appendFile/.test(c.m)).map((c) => c.o), from);
assert.equal(parts.length, 3); assert.equal(new Set(parts.map((x) => x.path)).size, 1); assert.ok(Buffer.concat(parts.map((x) => Buffer.from(x.data, 'base64'))).equals(big));
assert.deepEqual(await last('open'), { uri: 'file:///cache/' + parts[0].path, type: 'application/pdf' });
const shares = () => p.evaluate(() => calls.filter((c) => c.m === 'share').length); const n0 = await shares();
await p.evaluate(() => { noApp = true; }); await p.click('.file-main'); await p.waitForFunction((n) => calls.filter((c) => c.m === 'share').length > n, n0);
await p.evaluate(() => cb.backButton({})); assert.equal(await p.textContent('#heading'), 'Dossier'); await p.evaluate(() => cb.backButton({})); assert.equal(await p.isVisible('#v-todo'), true);
assert.deepEqual(errs, []); console.log('ponte nativo ok'); await browser.close(); srv.close();
