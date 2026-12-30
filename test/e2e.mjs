// Prova la PWA in un Chrome vero: offline, notifiche, azioni. Uso: node test/e2e.mjs [cartella screenshot]
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
const srv = createServer(async (q, r) => {
  const p = q.url.split('?')[0].replace(/\/$/, '/index.html');
  try { const b = await readFile('www' + p); r.setHeader('content-type', mime[p.split('.').pop()]); r.end(b); } catch { r.statusCode = 404; r.end(); }
}).listen(0);
const url = `http://localhost:${srv.address().port}/`, out = process.argv[2];
const browser = await chromium.launch({ executablePath: process.env.PW_EXE, args: ['--headless=new'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'it-IT', timezoneId: 'Europe/Rome', permissions: ['notifications'] });
const p = await ctx.newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
const shot = (n) => out && p.screenshot({ path: `${out}/${n}.png` });
const notes = () => p.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ tag: n.tag.slice(0, 3), title: n.title, body: n.body })));
const until = async (f, m) => { for (let i = 0; i < 60; i++) { if (await f()) return; await p.waitForTimeout(150); } assert.fail(m); };
const add = async (title, { chip, date, time, pin } = {}) => {
  await p.click('#add'); await p.fill('#f-title', title);
  if (chip) await p.click(`.chip:has-text("${chip}")`);
  if (date) await p.fill('#f-date', date); if (time) await p.fill('#f-time', time);
  if (pin) await p.check('#f-pin');
  if (title === 'Portare la bici dal meccanico') await shot('scheda');
  await p.click('.primary'); await p.waitForSelector(`.title:text-is("${title}")`);
};
// Dati della versione 1, senza immagini: l'aggiornamento deve conservarli.
await p.route('**/app.js', (r) => r.abort()); await p.goto(url);
await p.evaluate(() => new Promise((ok) => { const r = indexedDB.open('dafare', 1); r.onupgradeneeded = () => r.result.createObjectStore('todos', { keyPath: 'id' }).put({ id: 'v1', nid: 7, title: 'Dalla versione 1', due: null, pinned: false, done: false, doneAt: null, createdAt: 1, snooze: null, notified: null }); r.onsuccess = () => { r.result.close(); ok(); }; }));
await p.unroute('**/app.js'); errs.length = 0; await p.goto(url);
await p.waitForSelector('.title:text-is("Dalla versione 1")'); console.log('ok dati della versione 1');
// percorso, su un todo nato prima che esistesse
await p.click('#add'); assert.equal(await p.isVisible('#path'), false); await p.click('#cancel');
await p.click('.title:text-is("Dalla versione 1")'); await p.click('#new-step'); await p.fill('#f-step', 'Preventivo ricevuto'); await p.click('#add-step');
await p.click('#new-goal'); await p.fill('#f-step', 'Cambiare la caldaia'); await p.press('#f-step', 'Enter');
assert.equal(await p.inputValue('#f-title'), 'Cambiare la caldaia');
await p.click('#new-step'); await shot('percorso-nuova'); await p.fill('#f-step', 'Scelta la ditta'); await p.click('.primary'); // senza "Aggiungi"
await p.waitForSelector('.step:text-is("Intermedio: Scelta la ditta · 2 tappe")'); await shot('percorso-elenco');
await p.reload(); await p.click('.title:text-is("Cambiare la caldaia")'); assert.equal(await p.locator('#steps li').count(), 5); await shot('percorso');
assert.match(await p.textContent('#steps .goal'), /Prima: Dalla versione 1/);
await p.click('.drop >> nth=0'); await p.click('#cancel'); // annullare non perde nulla
await p.click('.title:text-is("Cambiare la caldaia")'); assert.equal(await p.locator('#steps li').count(), 5); await p.click('#cancel'); console.log('ok percorso');
await p.click('[aria-label^="Completa: Cambiare"]'); await p.click('.done summary');
await p.click('.title:text-is("Cambiare la caldaia")'); assert.match(await p.textContent('#steps .finish'), /^Concluso/); await shot('percorso-concluso'); await p.click('#cancel'); await p.click('.done .text');
await p.waitForSelector('.empty'); await shot('vuoto');
await add('Comprare il latte', { pin: true });
await add('Portare la bici dal meccanico', { chip: 'Domani', pin: true });
await add('Rinnovare la carta d’identità', { date: '2027-01-14', time: '10:30' });
await add('Chiamare il dentista', { chip: 'Tra 1 ora' });
await until(async () => (await notes()).filter((n) => n.tag === 'pin').length === 2, 'fissati non mostrati');
console.log('ok fissati', await notes());
// scadenza passata -> promemoria
await add('Pagare la bolletta', { date: '2026-12-01', time: '08:00' });
await until(async () => (await notes()).some((n) => n.tag === 'rem'), 'promemoria non mostrato');
console.log('ok promemoria');
await p.waitForTimeout(3200); await shot('elenco');
// "Fatto" dal service worker, come dalla notifica
const sw = ctx.serviceWorkers()[0];
const act = (prefix, action) => sw.evaluate(async ([prefix, action]) => {
  const n = (await registration.getNotifications()).find((x) => x.tag.startsWith(prefix));
  self.dispatchEvent(new NotificationEvent('notificationclick', { notification: n, action }));
}, [prefix, action]);
await act('rem', 'snooze');
await p.waitForSelector('.due:has-text("Rimandato alle")'); console.log('ok rimanda');
const before = await p.locator('.row:not(.is-done)').count();
await act('pin', 'done');
await until(async () => (await p.locator('.row:not(.is-done)').count()) === before - 1, 'Fatto dalla notifica');
await until(async () => (await notes()).filter((n) => n.tag === 'pin').length === 1, 'notifica non tolta');
console.log('ok fatto dalla notifica');
// completare + annulla, elimina + annulla
await p.click('[aria-label^="Completa: Chiamare"]'); await p.click('#undo');
await p.waitForSelector('.row:not(.is-done) .title:text-is("Chiamare il dentista")');
await p.click('.title:text-is("Chiamare il dentista")'); await p.click('#delete'); await p.click('#undo');
await p.waitForSelector('.row:not(.is-done) .title:text-is("Chiamare il dentista")'); console.log('ok annulla');
// immagini
const png = async (color, w, h) => Buffer.from(await p.evaluate(async ([color, w, h]) => {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d');
  x.fillStyle = color; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.font = '80px sans-serif'; x.fillText('Bolletta 84,20 €', 60, 200);
  return c.toDataURL().split(',')[1];
}, [color, w, h]), 'base64');
const count = () => p.evaluate(() => new Promise((ok) => { const r = indexedDB.open('dafare'); r.onsuccess = () => { r.result.transaction('images').objectStore('images').count().onsuccess = (e) => { ok(e.target.result); r.result.close(); }; }; }));
await p.click('.title:text-is("Pagare la bolletta")');
await p.setInputFiles('#f-file', [{ name: 'a.png', mimeType: 'image/png', buffer: await png('#246', 1080, 2400) }, { name: 'b.png', mimeType: 'image/png', buffer: await png('#722', 4000, 3000) }]);
await until(async () => (await p.locator('#shots .shot').count()) === 2, 'miniature nella scheda'); await shot('immagini-scheda');
await p.setInputFiles('#f-file', { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('rotta') });
await p.waitForSelector('#error:not([hidden])');
await p.click('.primary'); await p.waitForSelector('#sheet', { state: 'hidden' });
const pay = p.locator('.row', { hasText: 'Pagare la bolletta' });
assert.equal(await pay.locator('.shot').count(), 2); await p.waitForTimeout(200); await shot('immagini-elenco');
await pay.locator('.shot').nth(1).click(); await p.waitForSelector('#viewer[open]'); await p.waitForTimeout(300);
assert.deepEqual(await p.evaluate(() => { const s = document.getElementById('slides'); const i = s.children[1]; return [Math.round(s.scrollLeft / s.clientWidth), i.naturalWidth, i.naturalHeight]; }), [1, 2600, 1950]);
await p.evaluate(() => { document.getElementById('slides').scrollLeft = 0; }); await p.waitForTimeout(300); await shot('immagini-viewer'); await p.click('#close-viewer');
await pay.locator('.main').click(); await p.click('#delete'); await p.click('#undo'); await pay.locator('.shot').nth(1).waitFor();
await pay.locator('.main').click(); await p.click('.remove >> nth=0'); await p.click('.primary'); await p.waitForSelector('#sheet', { state: 'hidden' });
assert.equal(await pay.locator('.shot').count(), 1); assert.equal(await count(), 2);
await p.reload(); await pay.locator('.shot img[src]').waitFor(); await until(async () => (await count()) === 1, 'immagini non più usate'); console.log('ok immagini');
// condivisione verso la PWA installata
await p.evaluate(() => { const f = document.createElement('form'); f.method = 'post'; f.enctype = 'multipart/form-data'; f.action = 'share'; for (const [k, v] of [['title', 'Email condivisa'], ['text', 'Testo\n\nhttps://link.fairemail.net/#5']]) { const i = document.createElement('input'); i.name = k; i.type = 'hidden'; i.value = v; f.append(i); } document.body.append(f); f.submit(); });
await p.waitForSelector('.proposal .title:text-is("Email condivisa")'); await p.click('.choices .text'); console.log('ok condivisione');
// offline vero: server spento
await new Promise((r) => { srv.closeAllConnections(); srv.close(r); }); await ctx.setOffline(true);
await p.reload(); await p.waitForSelector('.title:text-is("Chiamare il dentista")');
assert.equal(await p.evaluate(() => document.fonts.check('16px Atkinson')), true);
await add('Aggiunto offline'); console.log('ok offline');
await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(3200); await shot('scuro');
await p.setViewportSize({ width: 320, height: 640 });
assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'scorrimento orizzontale');
await p.click('#add'); await p.click('#presets .chip'); await p.waitForTimeout(200); await shot('stretto');
assert.deepEqual(errs, []); console.log('tutto ok'); await browser.close();
