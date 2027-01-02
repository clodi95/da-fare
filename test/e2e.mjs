// Prova la PWA in un Chrome vero: offline, notifiche, azioni. Uso: node test/e2e.mjs [cartella screenshot]
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
const srv = createServer(async (q, r) => {
  const p = q.url.split('?')[0].replace(/\/$/, '/index.html');
  try { const b = await readFile('www' + p); r.setHeader('content-type', mime[p.split('.').pop()] ?? 'application/octet-stream'); r.end(b); } catch { r.statusCode = 404; r.end(); }
}).listen(0);
const url = `http://localhost:${srv.address().port}/`, out = process.argv[2];
const browser = await chromium.launch({ executablePath: process.env.PW_EXE, args: ['--headless=new'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'it-IT', timezoneId: 'Europe/Rome', permissions: ['notifications'] });
const p = await ctx.newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
const shot = (n) => out && p.screenshot({ path: `${out}/${n}.png` });
const notes = () => p.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ tag: n.tag.slice(0, 3), title: n.title, body: n.body })));
const until = async (f, m) => { for (let i = 0; i < 60; i++) { if (await f()) return; await p.waitForTimeout(150); } assert.fail(m); };
const attach = async (files) => { await p.click('#add-file'); const [c] = await Promise.all([p.waitForEvent('filechooser'), p.click('#sea-pick')]); await c.setFiles(files); await p.waitForSelector('#sea', { state: 'hidden' }); };
const spin = async (n, unit) => { for (const [id, i] of [['w-num', n], ['w-unit', unit]]) { await p.evaluate(([id, i]) => { const w = document.getElementById(id); w.scrollTop = i * w.firstChild.offsetHeight; }, [id, i]); await p.waitForFunction(([id, i]) => document.getElementById(id).getAttribute('aria-valuenow') === String(i), [id, i]); } };
const add = async (title, { tra, date, time, pin } = {}) => {
  await p.click('#add'); await p.fill('#f-title', title);
  if (tra) await spin(...tra);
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
await add('Portare la bici dal meccanico', { tra: [1, 2], pin: true });
await add('Rinnovare la carta d’identità', { date: '2027-01-14', time: '10:30' });
await add('Chiamare il dentista', { tra: [1, 1] });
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
const tab = (v) => p.click(`#tabs [data-view=${v}]`);
// tappa lasciata vuota: vale l'obiettivo attuale, poi serve quello nuovo
await p.click('#add'); await p.fill('#f-title', 'Chiamare Anna'); await p.click('#save'); await p.click('.title:text-is("Chiamare Anna")');
await p.click('#new-step'); assert.equal(await p.getAttribute('#f-step', 'placeholder'), 'Chiamare Anna'); await shot('tappa-vuota');
await p.click('#add-step'); assert.match(await p.textContent('#step-label'), /nuovo obiettivo/); assert.equal(await p.locator('#steps .step').count(), 1); await shot('tappa-nuovo-obiettivo');
await p.click('#cancel-step'); assert.equal(await p.locator('#steps .step').count(), 0); assert.equal(await p.inputValue('#f-title'), 'Chiamare Anna');
await p.click('#new-step'); await p.click('#save'); await p.click('#save'); assert.ok(await p.isVisible('#step-error')); await shot('tappa-errore');
await p.fill('#f-step', 'Firmare il contratto'); await p.press('#f-step', 'Enter'); assert.equal(await p.inputValue('#f-title'), 'Firmare il contratto'); assert.equal(await p.isVisible('#step-error'), false); await shot('tappa-fatta');
await p.click('#save'); await p.waitForSelector('.title:text-is("Firmare il contratto")'); await p.waitForSelector('.step:text-is("Intermedio: Chiamare Anna")');
await p.click('.title:text-is("Firmare il contratto")'); await p.click('#delete'); await p.waitForSelector('.title:text-is("Firmare il contratto")', { state: 'detached' }); console.log('ok tappa vuota');
// dossier
await tab('dossier'); await p.click('#manage-folders'); await p.fill('#folder-name', 'Casa'); await p.click('#folder-form .primary'); await p.waitForSelector('#folder-list li');
await p.fill('#folder-name', 'casa'); await p.click('#folder-form .primary'); await p.waitForSelector('#folder-error:not([hidden])');
await p.fill('#folder-name', 'Lavoro'); await p.click('#folder-form .primary'); await p.waitForFunction(() => document.querySelectorAll('#folder-list li').length === 2); await p.click('#close-folders'); await tab('todo');
await p.click('.title:text-is("Pagare la bolletta")'); await p.selectOption('#f-folder', { label: 'Casa' }); await p.click('#new-folder');
await p.fill('#folder-name', 'Bollette'); await p.click('#folder-form .primary'); await p.waitForSelector('#folders', { state: 'hidden' });
assert.equal(await p.evaluate(() => document.getElementById('f-folder').selectedOptions[0].text), 'Casa › Bollette'); await p.waitForTimeout(100); await shot('dossier-scheda');
await p.click('#save'); await p.waitForSelector('.path:text-is("Casa › Bollette")');
await p.click('#dossiers .chip:has-text("Casa")'); assert.equal(await p.locator('.row').count(), 1); await shot('dossier-filtro');
await add('Chiamare l’idraulico'); assert.equal(await p.locator('.row:not(.is-done)').count(), 2);
await p.click('#subs .chip:has-text("Bollette")'); assert.equal(await p.locator('.row').count(), 1);
await p.reload(); await p.waitForSelector('.path:text-is("Casa › Bollette")'); await p.waitForSelector('.path:text-is("Casa")');
await tab('dossier'); assert.equal(await p.locator('.open-folder').count(), 3); await shot('sez-dossier'); await p.click('.sub .open-folder'); assert.equal(await p.locator('.row').count(), 1); assert.equal(await p.textContent('#heading'), 'Casa › Bollette'); await p.click('#d-back'); assert.equal(await p.textContent('#heading'), 'Relazioni');
await tab('dossier'); await p.click('#manage-folders'); await p.fill('#folder-list li:nth-child(1) input', 'Abitazione'); await p.press('#folder-list li:nth-child(1) input', 'Enter');
await p.waitForSelector('.open-folder:has-text("Abitazione")'); await shot('dossier-gestione');
await p.click('[aria-label="Elimina Bollette"]'); await p.click('.sure'); await p.waitForFunction(() => document.querySelectorAll('#folder-list li').length === 2);
assert.equal(await p.textContent('.open-folder >> nth=0'), 'Abitazione2 da fare');
await p.click('[aria-label="Elimina Abitazione"]'); await p.click('.sure'); await p.waitForFunction(() => document.querySelectorAll('#folder-list li').length === 1);
await p.click('#close-folders'); await tab('todo'); assert.equal(await p.locator('.path').count(), 0); await p.waitForSelector('.title:text-is("Pagare la bolletta")');
await p.click('[aria-label^="Completa: Chiamare l’idraulico"]'); console.log('ok dossier');
// sottorelazioni dalla pagina della relazione: si creano, si aprono, e Indietro torna a quella principale
{ const subs = p.locator('#d-subs-list li'), make = async (n) => { await p.click('#d-newsub'); await p.fill('#mk-name', n); await p.click('#mk-go'); };
  await tab('dossier'); await p.click('#manage-folders'); await p.fill('#folder-name', 'Orto'); await p.click('#folder-form .primary'); await p.waitForSelector('#folder-list input[aria-label$=Orto]'); await p.click('#close-folders');
  await p.click('.open-folder:has-text("Orto")'); assert.equal(await p.isVisible('#d-subs'), false); await make('Semi'); await p.waitForSelector('#d-subs-list .open-folder:has-text("Semi")'); assert.equal(await p.textContent('#heading'), 'Orto');
  await make('semi'); await p.waitForSelector('#mk-error:text("In Orto c’è già")'); await p.fill('#mk-name', 'Attrezzi'); await p.click('#mk-go'); await p.waitForFunction(() => document.querySelectorAll('#d-subs-list li').length === 2); await p.waitForTimeout(300); await shot('sottorelazioni');
  await p.click('#p-file'); await subs.first().locator('button').click(); assert.equal(await p.textContent('#heading'), 'Orto › Attrezzi'); assert.equal(await p.getAttribute('#p-file', 'aria-pressed'), 'true'); assert.equal(await p.isVisible('#d-newsub'), false); assert.equal(await p.isVisible('#d-subs'), false); assert.equal(await p.textContent('#d-back'), 'Orto');
  await p.click('#d-back'); assert.equal(await p.textContent('#heading'), 'Orto'); assert.equal(await p.textContent('#d-back'), 'Tutte le relazioni');
  for (const n of ['A', 'B', 'C', 'D']) { await make(n); await p.waitForSelector(`#d-subs-list .title:text-is("${n}")`); } assert.equal(await subs.count(), 6);
  await p.reload(); await tab('dossier'); await p.click('.open-folder:has-text("Orto")'); assert.equal(await subs.count(), 4); await p.click('#d-subs-all:text-is("Mostra tutte (6)")'); assert.equal(await subs.count(), 6);
  await p.click('#d-back'); await p.click('.sub .open-folder:has-text("Semi")'); assert.equal(await p.textContent('#d-back'), 'Tutte le relazioni'); await p.click('#d-back'); assert.equal(await p.textContent('#heading'), 'Relazioni');
  await p.click('#manage-folders'); await p.click('#folder-list li:has(input[aria-label$=Orto]) .danger'); await p.click('.sure'); await p.waitForSelector('#folder-list input[aria-label$=Orto]', { state: 'detached' }); await p.click('#close-folders'); await tab('todo'); console.log('ok sottorelazioni'); }
// file: allegati a un todo, restano nel dossier quando il todo è eliminato
const nPin = await p.locator('.row').count();
await tab('dossier'); await p.click('#manage-folders'); await p.fill('#folder-name', 'Auto'); await p.click('#folder-form .primary'); await p.waitForSelector('#folder-list input[aria-label$=Auto]'); await p.click('#close-folders');
await p.click('.open-folder:has-text("Auto")'); await p.click('#p-file'); await p.waitForSelector('.empty:has-text("nessun file")'); assert.equal(await p.isVisible('#add'), false); await p.click('#p-todo');
await p.click('#add'); await p.fill('#f-title', 'Cambiare le gomme'); assert.equal(await p.evaluate(() => document.getElementById('f-folder').selectedOptions[0].text), 'Auto');
const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from(Array.from({ length: 9e4 }, (_, i) => i % 256))]);
await attach([{ name: 'Preventivo gomme.pdf', mimeType: 'application/pdf', buffer: pdf }, { name: 'nota.html', mimeType: 'text/html', buffer: Buffer.from('<script>1</script>') }, { name: 'sbagliato.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }]);
await p.waitForSelector('#atts li:nth-child(3)'); await p.click('[aria-label="Togli dal todo: sbagliato.txt"]'); await p.locator('#add-file').scrollIntoViewIfNeeded(); await shot('file-scheda');
await p.click('#save'); await p.waitForSelector('#d-list .clip:has-text("2 file")'); await shot('file-todo'); await p.click('#p-file'); assert.equal(await p.locator('#d-list .file').count(), 2); assert.equal(await p.textContent('#p-file'), 'File (2)');
await p.reload(); await tab('dossier'); await p.click('.open-folder:has-text("Auto")'); await p.click('#p-file'); await shot('file-dossier');
const get = async (sel) => { const [d] = await Promise.all([p.waitForEvent('download'), p.click(sel)]); return [d.suggestedFilename(), await readFile(await d.path())]; };
let [fn, body] = await get('[aria-label="Scarica: Preventivo gomme.pdf"]'); assert.equal(fn, 'Preventivo gomme.pdf'); assert.ok(body.equals(pdf));
[fn] = await get('.file-main:has-text("nota.html")'); assert.equal(fn, 'nota.html'); // mai aperta dentro l'app
await p.click('[aria-label="Elimina: nota.html"]'); await p.waitForSelector('#d-list .file:nth-child(2)', { state: 'detached' }); await p.click('#undo'); await p.waitForSelector('#d-list .file:nth-child(2)');
// tolto dal todo: resta nel dossier. Todo eliminato: idem, anche dopo il riavvio
await p.click('#p-todo'); await p.click('#d-list .title'); await p.click('[aria-label="Togli dal todo: nota.html"]'); assert.match(await p.textContent('#att-note'), /hai tolto resta/); await p.click('#save'); await p.waitForSelector('.clip:has-text("1 file")');
await p.click('#d-list .title'); await p.click('#delete'); await p.waitForSelector('#d-list .empty'); await p.reload();
await tab('dossier'); await p.click('.open-folder:has-text("Auto")'); await p.click('#p-file'); assert.equal(await p.locator('#d-list .file:has-text("Dal todo: Cambiare le gomme")').count(), 2);
await p.click('[aria-label="Elimina: nota.html"]'); await p.waitForSelector('#d-list .file:nth-child(2)', { state: 'detached' }); await p.reload();
// dossier eliminato: il file passa a "Senza relazione"
await tab('dossier'); await p.click('#manage-folders'); const del = p.locator('#folder-list li:has(input[aria-label$=Auto]) .danger'); await del.click(); await del.click(); await p.waitForSelector('#folder-list input[aria-label$=Auto]', { state: 'detached' }); await p.click('#close-folders');
await p.click('.open-folder:has-text("Senza relazione")'); assert.equal(await p.locator('#d-list .file').count(), 1); assert.equal(await p.isVisible('#d-parts'), false); await shot('file-senza');
// foto come file: si apre nell'app
await tab('todo'); await add('Foto', {}); await p.click('.title:text-is("Foto")'); await attach({ name: 'foto.png', mimeType: 'image/png', buffer: await readFile('www/icons/maskable-512.png') }); await p.click('#atts .file-main'); await p.waitForSelector('#slides img'); await p.click('#close-viewer'); await p.click('#save');
await p.waitForSelector('#list .clip'); await p.click('[aria-label="Completa: Foto"]'); assert.equal(await p.locator('.row').count(), nPin + 1); console.log('ok file');
// ricorrente
await p.click('#add'); await p.fill('#f-title', 'Annaffiare'); await p.selectOption('#f-repeat', 'x'); await p.fill('#f-rep-n', '2'); await p.selectOption('#f-rep-unit', '3'); await p.fill('#f-date', '2026-12-01'); await p.fill('#f-time', '09:00'); await p.locator('#f-repeat').scrollIntoViewIfNeeded(); await shot('ricorrente-scheda'); await p.click('#save');
await p.waitForSelector('.late .row:has-text("Ogni 2 settimane")'); await p.click('[aria-label="Completa: Annaffiare"]'); await p.waitForSelector('#toast-text:text("Fatto. Prossima volta")'); await p.waitForSelector('.late .row:has-text("Annaffiare")', { state: 'detached' }); await shot('ricorrente-elenco');
await p.click('.title:text-is("Annaffiare")'); const again = new Date(await p.inputValue('#f-date')); assert.equal((again - new Date('2026-12-01')) % (14 * 864e5), 0); assert.ok(again > Date.now()); assert.equal(await p.inputValue('#f-repeat'), 'x'); assert.equal(await p.locator('#steps .done').count(), 1); await p.click('#cancel');
await tab('calendario'); await p.click('[aria-label="Mese successivo"]'); assert.ok(await p.locator('.dots .again').count() >= 1); await p.click('.cal-day:has(.again) >> nth=0'); await p.waitForSelector('.cal-list:has-text("Si ripete: Annaffiare (09:00)")'); await shot('ricorrente-calendario');
await tab('todo'); await p.click('.title:text-is("Annaffiare")'); await p.click('#delete'); console.log('ok ricorrente');
// rubrica e persona della relazione
await tab('dossier'); await p.click('#a-people'); await p.waitForSelector('#no-people'); await p.click('#add'); await p.click('#person-form [type=submit]'); assert.ok(await p.isVisible('#person-error'));
await p.fill('#p-name', 'Anna Bianchi'); await p.fill('#p-phones', '079 123 45 67'); await p.click('#person-form [type=submit]'); await p.waitForSelector('#people-list .title:text-is("Anna Bianchi")');
const vcf = 'BEGIN:VCARD\r\nVERSION:2.1\r\nN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Bianchi;Anna;;;\r\nTEL;CELL:+41791234567\r\nEMAIL;HOME:anna@example.com\r\nPHOTO;ENCODING=BASE64;PNG:iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAf\r\n FcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==\r\n\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:3.0\r\nFN:Niccol\u00f2 Verdi\r\nitem1.TEL;TYPE=CELL:091 000 00 00\r\nEND:VCARD\r\n';
await p.setInputFiles('#f-vcf', { name: 'c.vcf', mimeType: 'text/vcard', buffer: Buffer.from(vcf) }); await p.waitForSelector('#pick-list li:nth-child(2)'); await shot('rubrica-scelta'); await p.click('#pick-save'); await p.waitForSelector('#toast-text:text("1 aggiunta, 1 completata in rubrica")'); await shot('rubrica');
await p.click('#people-list .title:text-is("Anna Bianchi")'); assert.equal(await p.inputValue('#p-phones'), '079 123 45 67'); assert.equal(await p.inputValue('#p-emails'), 'anna@example.com'); assert.equal(await p.getAttribute('#p-links a', 'href'), 'tel:079%20123%2045%2067'); await shot('rubrica-persona');
await p.click('#p-new-rel'); await p.waitForSelector('#people-list :text("Relazioni: Anna Bianchi")'); await p.click('#a-rel'); await p.waitForSelector('.open-folder:has-text("Con Anna Bianchi")');
// copertine: quella della persona e una propria
await p.click('.open-folder:has-text("Con Anna Bianchi")'); await p.click('#d-cover'); await p.click('#cover-who'); await p.waitForSelector('#d-banner:not([hidden])'); await p.click('#d-back');
await p.click('.open-folder:has-text("Lavoro")'); await p.click('#d-cover'); assert.ok(await p.isDisabled('#cover-who')); { const [c] = await Promise.all([p.waitForEvent('filechooser'), p.click('#cover-pick')]); await c.setFiles({ name: 'c.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }); } await p.waitForSelector('#d-banner:not([hidden])'); assert.equal(await p.textContent('#d-person'), 'Persona: Nessuno'); await p.click('#d-person'); await p.fill('#who-find', 'nicco'); await shot('persona-scelta'); await p.click('#who-list .who:text-is("Niccolò Verdi")'); await p.waitForSelector('#d-person:text-is("Persona: Niccolò Verdi")'); await shot('relazione');
await p.click('#d-back'); await p.click('#manage-folders'); await p.fill('#folder-name', 'Palestra'); await p.click('#folder-person'); await p.fill('#who-find', 'Carla'); await p.click('#who-list .who:has-text("Aggiungi")'); await p.waitForSelector('#folder-person:text-is("Carla")'); await p.click('#folder-form .primary'); await p.waitForSelector('[aria-label="Persona di Palestra: Carla"]'); await shot('relazioni-gestione');
await p.click('[aria-label="Persona di Palestra: Carla"]'); await p.click('#who-list .who:text-is("Nessuno")'); await p.waitForSelector('[aria-label="Persona di Palestra: Nessuno"]'); await p.click('#close-folders');
await p.click('#a-people'); await p.click('#people-list .title:text-is("Niccolò Verdi")'); await p.click('#p-delete'); await p.click('#p-delete'); await p.waitForSelector('#people-list .title:text-is("Niccolò Verdi")', { state: 'detached' }); await p.click('#a-rel'); assert.equal(await p.locator('.open-folder:has-text("Con Niccolò")').count(), 0);
await tab('todo'); console.log('ok rubrica');
// rotelle: gesto vero, tastiera, e niente scadenza se non si toccano
await p.click('#add'); await p.fill('#f-title', 'Rotelle'); assert.equal(await p.inputValue('#f-date'), '');
const box = await p.locator('#w-num').boundingBox(); await p.mouse.move(box.x + 20, box.y + 60); await p.mouse.wheel(0, 90);
await until(async () => +(await p.getAttribute('#w-num', 'aria-valuenow')) > 0 && (await p.inputValue('#f-date')) !== '', 'rotella col gesto');
await spin(1, 4); assert.equal(await p.textContent('#w-unit .on'), 'mese'); await p.focus('#w-num'); await p.keyboard.press('ArrowDown');
await until(async () => (await p.textContent('#w-unit .on')) === 'mesi', 'frecce'); for (const w of ['#w-num', '#w-unit']) assert.deepEqual(await p.locator(`${w} .on`).evaluate((n) => [getComputedStyle(n).backgroundColor, getComputedStyle(n, '::before').content, n.offsetWidth === n.parentElement.clientWidth, n.parentElement.clientHeight / n.offsetHeight]), ['rgba(0, 0, 0, 0)', 'none', true, 5]); await p.waitForTimeout(200); await shot('rotelle');
await p.fill('#f-time', '10:15'); assert.equal(await p.getAttribute('#w-num', 'aria-valuenow'), '0'); assert.equal(await p.inputValue('#f-time'), '10:15'); assert.notEqual(await p.inputValue('#f-date'), '');
await p.locator('#w-unit div').nth(3).click(); await p.waitForTimeout(500); assert.equal(await p.inputValue('#f-time'), '10:15'); // l'unità da sola non cambia nulla
await spin(2, 3); await spin(0, 3); assert.equal(await p.inputValue('#f-date'), ''); await p.click('#cancel');
await p.click('.title:text-is("Chiamare il dentista")'); const kept = await p.inputValue('#f-time'); await p.waitForTimeout(200); assert.equal(await p.inputValue('#f-time'), kept); assert.notEqual(kept, ''); await p.click('#cancel'); console.log('ok rotelle');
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
// anche tra i file: tolta dal todo resta; eliminata da File sparisce anche dal todo
await p.reload(); await pay.locator('.shot img[src]').waitFor(); assert.equal(await count(), 2); await tab('dossier'); await p.click('.open-folder:has-text("Senza relazione")');
const pics = p.locator('#d-list .file:has-text("Dal todo: Pagare la bolletta")'); assert.deepEqual((await pics.locator('.title').allTextContents()).sort(), ['a.webp', 'b.webp']); await pics.locator('img.ext[src]').nth(1).waitFor(); await shot('file-immagini');
await p.click('[aria-label="Elimina: b.webp"]'); await pics.nth(1).waitFor({ state: 'detached' }); await tab('todo'); assert.equal(await pay.locator('.shot').count(), 0); await p.click('#undo'); await pay.locator('.shot').first().waitFor();
await tab('dossier'); await p.click('.open-folder:has-text("Senza relazione")'); await p.click('[aria-label="Elimina: a.webp"]'); await pics.nth(1).waitFor({ state: 'detached' }); await p.reload(); await until(async () => (await count()) === 1, 'immagini non più usate');
// quelle di prima della 1.13 entrano tra i file all'avvio
await p.evaluate(() => new Promise((ok) => { const r = indexedDB.open('dafare'); r.onsuccess = () => { const tx = r.result.transaction('files', 'readwrite'), s = tx.objectStore('files'); s.getAll().onsuccess = (e) => e.target.result.filter((f) => f.shot).forEach((f) => s.delete(f.id)); tx.oncomplete = () => { r.result.close(); ok(); }; }; }));
await p.reload(); await tab('dossier'); await p.click('.open-folder:has-text("Senza relazione")'); await p.waitForSelector('#d-list .file:has-text("Immagine del")'); await tab('todo'); console.log('ok immagini');
// calendario
await tab('calendario'); await p.waitForSelector('.cal-day.today[aria-pressed=true]'); assert.ok((await p.locator('.cal-day .dots i').count()) > 0); await shot('sez-calendario');
await p.click('[aria-label="Mese successivo"]'); await p.click('.cal-day:not(.out) >> nth=13'); await p.click('#add'); assert.match(await p.inputValue('#f-date'), /-14$/); assert.equal(await p.inputValue('#f-time'), '09:00');
await p.fill('#f-title', 'Dal calendario'); await p.click('#save'); await p.waitForSelector('#calendar .title:text-is("Dal calendario")'); console.log('ok calendario');
// colori: uno diverso per relazione, scambiabili, usati nel calendario
await tab('dossier'); await p.click('#manage-folders'); for (const n of ['Rossi', 'Verdi']) { await p.fill('#folder-name', n); await p.click('#folder-form .primary'); await p.waitForSelector(`#folder-list input[aria-label$=${n}]`); }
const hue = (n) => p.locator(`#folder-list .swatch[aria-label^="Colore di ${n}"]`).evaluate((b) => b.style.getPropertyValue('--c')); const was = [await hue('Rossi'), await hue('Verdi')]; assert.notEqual(was[0], was[1]);
assert.equal(new Set(await p.locator('#folder-list .swatch').evaluateAll((l) => l.map((b) => b.style.getPropertyValue('--c')))).size, await p.locator('#folder-list .swatch').count()); await shot('relazioni-gestisci');
await p.click('#folder-list .swatch[aria-label^="Colore di Rossi"]'); await shot('colori'); await p.click('#color-list [aria-label$="usato da Verdi"]'); await until(async () => (await hue('Rossi')) === was[1] && (await hue('Verdi')) === was[0], 'colori scambiati'); await p.click('#close-folders'); await shot('relazioni-colori');
await p.click('.open-folder:has-text("Rossi")'); await p.waitForSelector('#heading.tinted'); await add('Telefonare a Rossi', { date: await p.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }), time: '23:59' }); await shot('relazione-colore');
await tab('calendario'); await p.click('.chip:text-is("Oggi")'); assert.ok((await p.locator('.cal-day.today .dots i').evaluateAll((l) => l.map((i) => i.style.getPropertyValue('--c')))).includes(was[1])); assert.equal(await p.locator('#calendar .row:has-text("Telefonare a Rossi")').evaluate((r) => r.style.getPropertyValue('--c')), was[1]); await shot('calendario-colori'); console.log('ok colori');
// "Inviami una notifica" nel browser: arriva con l'app aperta, non cambia la scadenza, entra nella copia
await tab('todo'); await p.click('#add'); await p.fill('#f-title', 'Con promemoria'); await p.check('#f-nudge'); await p.fill('#n-f-date', '2030-05-06'); await p.fill('#n-f-time', '07:08'); await p.selectOption('#n-f-repeat', '1-2'); await p.click('#save'); await p.waitForSelector('.row:has-text("Con promemoria"):has-text("poi ogni giorno")');
await p.evaluate(() => new Promise((ok) => { const r = indexedDB.open('dafare'); r.onsuccess = () => { const tx = r.result.transaction('todos', 'readwrite'), s = tx.objectStore('todos'); s.getAll().onsuccess = (e) => { const t = e.target.result.find((x) => x.title === 'Con promemoria'); t.nudge.at = Date.now() - 1000; s.put(t); }; tx.oncomplete = () => { r.result.close(); ok(); }; }; })); await p.reload();
await until(async () => p.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).some((n) => n.tag.startsWith('nudge-') && n.title === 'Con promemoria')), 'promemoria nel browser'); await p.waitForSelector('.row:has-text("Con promemoria"):has-text("Notifica domani")');
// "Concluso" nella scheda: tiene le modifiche, si annulla, si riapre; un ricorrente passa alla volta dopo
{ await add('Da chiudere'); const open = (t) => p.click(`.title:text-is("${t}")`), row = (t) => p.locator('.row', { has: p.locator(`.title:text-is("${t}")`) }), state = (t) => p.evaluate((t) => new Promise((ok) => { const r = indexedDB.open('dafare'); r.onsuccess = () => { r.result.transaction('todos').objectStore('todos').getAll().onsuccess = (e) => { r.result.close(); ok(e.target.result.find((x) => x.title === t)); }; }; }), t);
  await open('Da chiudere'); assert.equal(await p.textContent('#finish'), 'Concluso'); await shot('concluso'); const a = await p.locator('#new-step').boundingBox(), b = await p.locator('#finish').boundingBox(); assert.equal(a.y, b.y);
  await p.fill('#f-title', 'Chiuso da qui'); await p.click('#finish'); await p.waitForSelector('#sheet', { state: 'hidden' }); await p.waitForSelector('#toast-text:text("Completato")'); assert.equal((await state('Chiuso da qui')).done, true);
  await p.click('#undo'); await until(async () => !(await state('Chiuso da qui')).done, 'annulla');
  await open('Chiuso da qui'); await p.click('#finish'); await until(async () => (await state('Chiuso da qui')).done, 'concluso'); if (!(await row('Chiuso da qui').isVisible())) await p.click('details.done summary');
  await open('Chiuso da qui'); assert.equal(await p.textContent('#finish'), 'Riapri'); await p.click('#finish'); await p.waitForSelector('#toast-text:text("Riaperto")'); assert.equal((await state('Chiuso da qui')).done, false);
  await open('Chiuso da qui'); await p.fill('#f-date', '2030-05-06'); await p.fill('#f-time', '07:08'); await p.selectOption('#f-repeat', '1-2'); await p.click('#finish'); await p.waitForSelector('#toast-text:text("Fatto. Prossima volta")'); const t = await state('Chiuso da qui'); assert.ok(!t.done && t.due > new Date(2030, 4, 6, 7, 8).getTime() && t.steps.at(-1).kind === 'done');
  await open('Chiuso da qui'); await p.click('#delete'); await p.click('#add'); assert.equal(await p.isVisible('#finish'), false); await p.click('#cancel'); console.log('ok concluso'); }
// impostazioni: tema, copia dei dati
await tab('impostazioni'); assert.match(await p.textContent('#version'), /^Versione [\d.]+-lite$/); assert.match(await p.textContent('#lite'), /app Android/); assert.ok(await p.isVisible('#get-app a')); await shot('sez-impostazioni'); await p.check('[name=tema][value=dark]'); assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).backgroundColor), 'rgb(16, 22, 29)');
await p.reload(); assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), 'dark'); await tab('impostazioni'); await shot('sez-impostazioni-scuro'); await p.check('[name=tema][value=auto]');
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#export')]); const copy = await readFile(await dl.path());
const titles = async () => { await tab('todo'); return (await p.locator('#list .title').allTextContents()).sort(); };
const had = await titles(); const nImg = await count(); assert.ok(had.includes('Dal calendario') && nImg === 1);
await p.evaluate(() => new Promise((ok) => { const r = indexedDB.open('dafare'); r.onsuccess = () => { const S = ['todos', 'images', 'folders', 'files', 'blobs', 'people'], tx = r.result.transaction(S, 'readwrite'); for (const s of S) tx.objectStore(s).clear(); tx.oncomplete = () => { r.result.close(); ok(); }; }; }));
await p.reload(); await p.waitForSelector('.empty'); await tab('impostazioni');
await p.setInputFiles('#f-import', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{}') }); await p.waitForSelector('#toast-text:text("non è una copia")');
await p.setInputFiles('#f-import', { name: 'copia.json', mimeType: 'application/json', buffer: copy }); await p.waitForSelector('#toast-text:text("Ripresi")');
assert.deepEqual(await titles(), had); assert.equal(await count(), 1); await p.waitForSelector('.row:has-text("Con promemoria"):has-text("poi ogni giorno")'); await tab('dossier'); await p.waitForSelector('.open-folder:has-text("Con Anna Bianchi") img.face'); await p.waitForSelector('.open-folder:has-text("Lavoro") img.face'); assert.equal(await p.evaluate(async () => (await Promise.all([...document.querySelectorAll('#dossier-tree img.face')].map((i) => i.decode().then(() => i.naturalWidth)))).every((w) => w > 0)), true); await p.click('.open-folder:has-text("Senza relazione")'); assert.equal(await p.locator('.file').count(), 3); await p.click('.file-main:has-text("Immagine del")'); await p.waitForSelector('#slides img'); await p.click('#close-viewer'); [, body] = await get('[aria-label="Scarica: Preventivo gomme.pdf"]'); assert.ok(body.equals(pdf)); await tab('todo'); await p.locator('.row .shot img[src]').first().waitFor(); console.log('ok impostazioni');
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
await p.click('#add'); await spin(3, 3); await p.waitForTimeout(200); await shot('stretto');
assert.deepEqual(errs, []); console.log('tutto ok'); await browser.close();
