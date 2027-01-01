// Il link all'APK in un browser che ha già in cache la versione web. Uso: node test/apk-web.mjs [cartella www vecchia]
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', apk: 'application/vnd.android.package-archive' };
let dir = process.argv[2] ?? 'www';
const srv = createServer(async (q, r) => {
  const path = new URL(q.url, 'http://x').pathname, name = path.replace(/^\/da-fare\//, '') || 'index.html';
  try { const b = name.endsWith('.apk') ? Buffer.from('apk') : await readFile(`${dir}/${name}`); r.setHeader('content-type', mime[name.split('.').pop()] ?? 'application/octet-stream'); r.end(b); } catch { r.statusCode = 404; r.end(); }
}).listen(0);
const at = `http://localhost:${srv.address().port}/da-fare/`, b = await chromium.launch({ executablePath: process.env.PW_EXE }), c = await b.newContext(), p = await c.newPage();
const ready = () => p.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise((ok) => (navigator.serviceWorker.controller ? ok() : navigator.serviceWorker.addEventListener('controllerchange', ok)))));
const direct = async () => { const q = await c.newPage(), got = q.waitForEvent('download', { timeout: 4000 }).then(() => 'scaricato', () => 'pagina'); await q.goto(`${at}app/da-fare.apk`).catch(() => {}); const r = await got; await q.close(); return r; };
await p.goto(at); await ready();
if (process.argv[2]) {
  assert.equal(await direct(), 'pagina'); console.log('vecchia versione: il difetto si vede');
  dir = 'www';
  await p.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => new Promise((ok) => { navigator.serviceWorker.addEventListener('controllerchange', ok); r.update(); })));
  await p.reload();
}
assert.equal(await direct(), 'scaricato');
// il tasto non passa dal sito, quindi funziona anche con una versione vecchia in cache
for (const h of await p.locator('.get-apk').evaluateAll((l) => l.map((a) => a.href))) assert.equal(new URL(h).host, 'raw.githubusercontent.com');
await c.setOffline(true); await p.reload(); await p.waitForSelector('.empty'); await p.goto(`${at}?da=condivisione`); await p.waitForSelector('.empty'); await p.goto(`${at}index.html`); await p.waitForSelector('.empty');
console.log('apk dal browser ok'); await b.close(); srv.close();
