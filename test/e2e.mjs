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
await p.goto(url); await p.waitForSelector('.empty'); await shot('vuoto');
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
// offline vero: server spento
await new Promise((r) => { srv.closeAllConnections(); srv.close(r); }); await ctx.setOffline(true);
await p.reload(); await p.waitForSelector('.title:text-is("Chiamare il dentista")');
assert.equal(await p.evaluate(() => document.fonts.check('16px Atkinson')), true);
await add('Aggiunto offline'); console.log('ok offline');
await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(3200); await shot('scuro');
await p.setViewportSize({ width: 320, height: 640 });
assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'scorrimento orizzontale');
await p.click('#add'); await p.click('.chip'); await p.waitForTimeout(200); await shot('stretto');
assert.deepEqual(errs, []); console.log('tutto ok'); await browser.close();
