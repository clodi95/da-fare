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
let apks = {}; await p.route('https://raw.githubusercontent.com/**', (r) => r.fulfill({ json: apks, headers: { 'access-control-allow-origin': '*' } })); // gli APK pubblicati
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await p.addInitScript(() => {
  const P = { LocalNotifications: ['createChannel', 'registerActionTypes', 'checkPermissions', 'requestPermissions', 'schedule', 'cancel', 'getDeliveredNotifications', 'removeDeliveredNotificationsById'], Preferences: ['set', 'get', 'keys', 'remove'], App: ['minimizeApp', 'getInfo'], Filesystem: ['writeFile', 'appendFile', 'readdir', 'rmdir'], FileOpen: ['open'], PdfEdit: ['state', 'edit'], Arrivals: ['state', 'configure', 'openAccess', 'openInfo', 'apps', 'list', 'remove', 'putBack', 'rules', 'history', 'older', 'past', 'forget', 'restore', 'links', 'open'], Update: ['check', 'apply', 'ready'], Contacts: ['list', 'photo', 'photos'], Share: ['share'], SystemBars: ['setStyle'] };
  window.androidBridge = {}; window.shown = new Map(); window.pending = new Map(); window.calls = []; window.prefs = {}; window.cb = {}; window.perm = 'prompt'; window.noApp = false; window.arr = { granted: false, on: false, all: true, except: [], items: [] }; window.upd = { status: 'none', version: '1' };
  window.Capacitor = {
    PluginHeaders: Object.entries(P).map(([name, ms]) => ({ name, methods: [...ms.map((n) => ({ name: n, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener' }] })),
    nativeCallback: (pl, m, o, cb) => { window.cb[o.eventName] = cb; return 'x'; },
    nativePromise: async (pl, m, o) => {
      o = JSON.parse(JSON.stringify(o ?? {})); calls.push({ m, o, pl });
      if (pl === 'Arrivals') {
        if (m === 'state') { const { items, ...s } = arr; return structuredClone(s); }
        if (m === 'configure') Object.assign(arr, o);
        if (m === 'apps') return { apps: [{ pkg: 'x.zeta', name: 'Zeta' }, { pkg: 'x.posta', name: 'Posta' }, { pkg: 'x.chat', name: 'Chat' }] };
        if (m === 'list') return { items: structuredClone(arr.items) };
        const P = window.pastRows ??= [], H = arr.history;
        if (m === 'remove') { arr.items = arr.items.filter((i) => !o.ids.includes(i.id)); P.forEach((r) => { if (o.ids.includes(r.id)) r.outcome = o.outcome; }); }
        if (m === 'putBack') { arr.items.push(...o.items); P.forEach((r) => { if (o.items.some((i) => i.id === r.id)) r.outcome = 'arrivo'; }); }
        if (m === 'rules') window.sentRules = o.rules;
        if (m === 'history') Object.assign(H, o);
        if (m === 'older') return { n: o.days === 7 ? 3 : 0 };
        if (m === 'past') {
          const all = P.filter((r) => (!o.pkg || r.pkg === o.pkg) && `${r.app} ${r.title} ${r.text}`.toLowerCase().includes(o.find.toLowerCase())).sort((a, b) => (o.group[0] === 'app' ? a.app.localeCompare(b.app) : 0) || b.at - a.at), apps = [...new Set(P.map((r) => r.pkg))];
          return structuredClone({ items: all.slice(o.offset, o.offset + o.limit), total: all.length, apps: apps.map((pkg) => ({ pkg, name: P.find((r) => r.pkg === pkg).app, n: P.filter((r) => r.pkg === pkg).length })) });
        }
        if (m === 'forget') { window.pastRows = P.filter((r) => !(o.all || r.pkg === o.pkg || o.ids?.includes(r.id))); H.count = pastRows.length; }
        if (m === 'restore') P.push(...o.items);
        if (m === 'links') return { ids: o.ids.filter((i) => (window.liveIds ?? []).includes(i)), pkgs: o.pkgs.filter((x) => x !== 'x.tolta') };
        if (m === 'open' && (window.broken ?? []).some((k) => o[k])) throw Object.assign(new Error('x'), { code: 'GONE' });
        return {};
      }
      if (pl === 'Contacts' && m === 'photos') return window.noContacts ? { granted: false } : { granted: true, photos: Object.fromEntries(Object.entries(window.phonePics ?? {}).filter(([k]) => o.keys.includes(k)).map(([k, v]) => [k, 'foto ' + v.length + v.slice(-40)])) };
      if (pl === 'Contacts' && m === 'photo') return { data: window.phonePics?.[o.key] ?? null };
      if (pl === 'Contacts') { if (window.noContacts) throw Object.assign(new Error('x'), { code: 'DENIED' }); return { contacts: [{ name: 'Anna Bianchi', phones: ['+41 79 123 45 67'], emails: ['anna@example.com'], key: 'kA' }, { name: 'Bruno', phones: ['091 1'], emails: [], key: 'kB' }, { name: '', phones: ['000 11'], emails: [] }] }; }
      if (pl === 'PdfEdit') return JSON.parse(localStorage.getItem('prova-pdf') ?? '{"installed":false}');
      if (pl === 'Update') return m === 'check' ? upd : m === 'apply' ? { applied: upd.status === 'ready' } : {};
      if (m === 'getInfo') { const v = localStorage.getItem('prova-apk') ?? '26 1.27.0'; return { build: v.split(' ')[0], version: v.split(' ')[1] }; }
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
const attach = async (files) => { await p.click('#add-file'); const [c] = await Promise.all([p.waitForEvent('filechooser'), p.click('#sea-pick')]); await c.setFiles(files); await p.waitForSelector('#sea', { state: 'hidden' }); };
const spin = async (n, unit) => { for (const [id, i] of [['w-num', n], ['w-unit', unit]]) { await p.evaluate(([id, i]) => { const w = document.getElementById(id); w.scrollTop = i * w.firstChild.offsetHeight; }, [id, i]); await p.waitForFunction(([id, i]) => document.getElementById(id).getAttribute('aria-valuenow') === String(i), [id, i]); } };
const st = () => p.evaluate(() => ({ shown: [...shown.values()], pending: [...pending.values()], pins: JSON.parse(calls.filter((c) => c.m === 'set').at(-1)?.o.value ?? '[]') }));
const until = async (f, m) => { for (let i = 0; i < 40; i++) { const s = await st(); if (f(s)) return s; await p.waitForTimeout(100); } assert.fail(m + JSON.stringify(await st())); };
await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForSelector('.empty');
const shot = (n) => process.argv[2] && p.screenshot({ path: `${process.argv[2]}/${n}.png` });
// "Inviami una notifica": momento suo, senza scadenza
const nudges = () => p.evaluate(() => [...pending.values()].filter((n) => n.actionTypeId === 'nudge').sort((a, b) => a.schedule.at < b.schedule.at ? -1 : 1)), nudgesAre = async (n) => { for (let i = 0; i < 60; i++) { if ((await nudges()).length === n) return nudges(); await p.waitForTimeout(50); } assert.fail(`promemoria: ${(await nudges()).length} invece di ${n}`); };
const nspin = async (n, unit) => { for (const [id, i] of [['n-w-num', n], ['n-w-unit', unit]]) { await p.evaluate(([id, i]) => { const w = document.getElementById(id); w.scrollTop = i * w.firstChild.offsetHeight; }, [id, i]); await p.waitForFunction(([id, i]) => document.getElementById(id).getAttribute('aria-valuenow') === String(i), [id, i]); } };
await p.click('#add'); await p.fill('#f-title', 'Chiamare Anna'); await p.check('#f-nudge'); await p.click('#save'); assert.match(await p.textContent('#error'), /Scegli quando/); await nspin(2, 1); assert.match(await p.textContent('#n-hint'), /^Notifica .*\.$/); assert.equal(await p.inputValue('#f-date'), ''); await shot('promemoria'); await p.click('#save');
const [nudge] = await nudgesAre(1); assert.equal(nudge.body, 'Promemoria'); assert.ok(nudge.id < 0 && Math.abs(new Date(nudge.schedule.at) - Date.now() - 72e5) < 61e3); assert.match(await p.textContent('.row'), /Notifica (oggi|domani) alle/);
// rinominare non lo sposta; "Tra 10 minuti" lo rimanda; ripetuto si programma in anticipo; spento o fatto si annulla
await p.click('.title'); assert.ok(await p.isChecked('#f-nudge')); await p.fill('#f-title', 'Chiamare Anna B'); await p.click('#save'); await p.waitForFunction(() => [...pending.values()].some((n) => n.title === 'Chiamare Anna B')); assert.equal((await nudgesAre(1))[0].schedule.at, nudge.schedule.at);
await p.evaluate((n) => cb.localNotificationActionPerformed({ actionId: 'later', notification: n }), nudge); assert.ok(Math.abs(new Date((await nudgesAre(2))[0].schedule.at) - Date.now() - 6e5) < 5e3);
await p.click('.title'); await p.selectOption('#n-f-repeat', '1-3'); await p.click('#save'); { const l = await nudgesAre(30); assert.equal(Math.round((new Date(l[1].schedule.at) - new Date(l[0].schedule.at)) / 864e5), 7); } assert.match(await p.textContent('.row'), /poi ogni settimana/); await shot('promemoria-elenco');
await p.click('.check'); await nudgesAre(0); await p.click('#undo'); await nudgesAre(30); await p.click('.title'); await p.uncheck('#f-nudge'); assert.equal(await p.isVisible('#nudge-box'), false); await p.click('#save'); await nudgesAre(0);
await p.click('.title'); await p.click('#delete'); await p.waitForSelector('.empty'); await p.evaluate(() => { calls.length = calls.findIndex((c) => c.m === 'registerActionTypes') + 1; });
await p.click('#add'); await p.fill('#f-title', 'Comprare il latte'); await spin(1, 1); await p.check('#f-pin');
assert.match(await p.textContent('#hint'), /^Avviso [^,]*\.$/);
await p.click('.primary');
let s = await until((s) => s.shown.length === 1 && s.pending.length === 1 && s.pins.length === 1, 'fissa + scadenza ');
const types = await p.evaluate(() => calls.find((c) => c.m === 'registerActionTypes').o.types);
await mkdir('android/app/src/test/resources', { recursive: true });
await writeFile('android/app/src/test/resources/payloads.json', JSON.stringify({ types, pin: s.shown[0], reminder: s.pending[0], nudge }, null, 2) + '\n');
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
await p.click('.title:text-is("Altra")'); await attach({ name: 'grande.pdf', mimeType: 'application/pdf', buffer: big }); await p.waitForSelector('#atts .file'); await p.click('#save');
await p.click('#tabs [data-view=dossier]'); await p.click('.open-folder:has-text("Senza relazione")');
const from = await p.evaluate(() => calls.length); await p.click('.file-main'); await p.waitForFunction(() => calls.some((c) => c.m === 'open'));
const parts = await p.evaluate((n) => calls.slice(n).filter((c) => /writeFile|appendFile/.test(c.m)).map((c) => c.o), from);
assert.equal(parts.length, 3); assert.equal(new Set(parts.map((x) => x.path)).size, 1); assert.ok(Buffer.concat(parts.map((x) => Buffer.from(x.data, 'base64'))).equals(big));
assert.deepEqual(await last('open'), { uri: 'file:///cache/' + parts[0].path, type: 'application/pdf' });
const shares = () => p.evaluate(() => calls.filter((c) => c.m === 'share').length); const n0 = await shares();
await p.evaluate(() => { noApp = true; }); await p.click('.file-main'); await p.waitForFunction((n) => calls.filter((c) => c.m === 'share').length > n, n0);
await p.evaluate(() => cb.backButton({})); assert.equal(await p.textContent('#heading'), 'Relazioni'); await p.evaluate(() => cb.backButton({})); assert.equal(await p.isVisible('#v-todo'), true);
// notifiche delle altre app: permesso, elenco, un tocco, scheda, regole
const called = (m) => p.waitForFunction((m) => calls.some((c) => c.m === m), m);
const arrive = (...items) => p.evaluate((items) => { arr.items.push(...items.map((i) => ({ app: 'Posta', pkg: 'x.posta', at: Date.now(), ...i }))); cb.change({}); }, items);
await p.click('#tabs [data-view=impostazioni]'); await p.click('#r-on'); await called('openAccess'); assert.equal(await p.isVisible('#r-help'), true); await p.locator('#reading').scrollIntoViewIfNeeded(); await shot('arrivi-permesso');
await p.evaluate(() => { arr.granted = true; cb.resume({}); }); await p.waitForSelector('#r-tools:not([hidden])'); assert.match(await p.textContent('#r-state'), /tutte le app\.$/);
await p.click('#r-apps'); await p.waitForSelector('#app-list li:nth-child(3)'); assert.match(await p.textContent('#app-list li'), /Chat/); await p.click('#app-list li:nth-child(1) label'); await p.waitForFunction(() => arr.except.includes('x.chat')); await shot('arrivi-app');
await p.click('#app-none'); await p.waitForFunction(() => arr.all === false && !arr.except.length); await p.click('#app-list li:nth-child(2) label'); await p.waitForFunction(() => arr.except[0] === 'x.posta'); await p.click('#app-all'); await p.waitForFunction(() => arr.all && !arr.except.length); await p.click('#close-apps');
await p.click('#tabs [data-view=todo]'); assert.equal(await p.isVisible('#open-arrivals'), false);
await arrive({ id: 'n1', title: 'Banca', text: 'Fattura pronta, scade il 10' }, { id: 'n2', title: 'Anna', text: 'Porti il pane?\nGrazie', app: 'Chat', pkg: 'x.chat' }, { id: 'n3', title: 'Offerta', text: 'Sconti' });
await p.waitForSelector('#open-arrivals:has-text("3 notifiche")'); await shot('arrivi-todo'); await p.click('#open-arrivals'); assert.equal(await p.locator('#a-list li').count(), 3); await shot('arrivi-elenco');
await p.click('[aria-label="Crea todo: Anna: Porti il pane?"]'); await p.waitForFunction(() => arr.items.length === 2); await p.click('#undo'); await p.waitForFunction(() => arr.items.length === 3);
await p.click('[aria-label="Crea todo: Anna: Porti il pane?"]'); await p.waitForFunction(() => arr.items.length === 2);
await p.click('[aria-label="Togli: Offerta: Sconti"]'); await p.waitForFunction(() => arr.items.length === 1); await p.click('#undo'); await p.waitForFunction(() => arr.items.length === 2); await p.waitForSelector('#a-list li:nth-child(2)');
// tenendo premuto: comandi per tutta l'app
{ const hold = async (t) => { const b = await p.locator(`#a-list li:has-text("${t}")`).boundingBox(); await p.mouse.move(b.x + 60, b.y + 30); await p.mouse.down(); await p.waitForSelector('#app-acts[open]'); await p.mouse.up(); assert.equal(await p.isVisible('#app-acts'), true); assert.equal(await p.isVisible('#sheet'), false); }, ids = (s) => p.waitForFunction((s) => arr.items.map((i) => i.id).sort().join() === s, s);
  await arrive({ id: 'h1', title: 'Sistema', text: 'uno', app: 'Nascosta', pkg: 'x.nascosta' }, { id: 'h2', title: 'Sistema', text: 'due', app: 'Nascosta', pkg: 'x.nascosta' }); await p.waitForSelector('#a-list li:nth-child(4)');
  await hold('uno'); assert.match(await p.textContent('#acts-clear'), /tutte le sue 2/); await shot('arrivi-app-comandi'); await p.click('#acts-clear'); await ids('n1,n3'); await p.click('#undo'); await ids('h1,h2,n1,n3'); assert.equal(await p.evaluate(() => arr.except.length), 0);
  await p.waitForSelector('#a-list li:nth-child(4)'); await hold('due'); await p.click('#acts-mute'); await ids('n1,n3'); assert.deepEqual(await p.evaluate(() => arr.except), ['x.nascosta']); await p.click('#undo'); await ids('h1,h2,n1,n3'); assert.equal(await p.evaluate(() => arr.except.length), 0);
  await p.waitForSelector('#a-list li:nth-child(4)'); await hold('due'); await p.click('#acts-mute'); await ids('n1,n3');
  await p.click('#tabs [data-view=impostazioni]'); assert.match(await p.textContent('#r-state'), /tranne 1/); await p.click('#r-apps'); assert.equal(await p.isChecked('#app-list li:has-text("Nascosta") input'), false); await p.click('#app-list li:has-text("Nascosta") label'); await p.waitForFunction(() => !arr.except.length);
  await p.click('#app-none'); await p.waitForFunction(() => !arr.all); await p.click('#app-list li:has-text("Posta") label'); await p.waitForFunction(() => arr.except[0] === 'x.posta'); await p.click('#close-apps'); await p.click('#tabs [data-view=todo]'); await p.click('#open-arrivals'); await hold('Banca'); await p.click('#acts-mute'); await ids(''); assert.equal(await p.evaluate(() => arr.except.length), 0); await p.click('#undo'); await ids('n1,n3'); await p.waitForFunction(() => arr.except[0] === 'x.posta');
  await p.click('#tabs [data-view=impostazioni]'); await p.click('#r-apps'); await p.click('#app-all'); await p.waitForFunction(() => arr.all); await p.click('#close-apps'); await p.click('#tabs [data-view=todo]'); await p.click('#open-arrivals'); await p.waitForSelector('#a-list li:nth-child(2)'); }
await p.click('#a-list .main:has-text("Banca")'); assert.equal(await p.inputValue('#f-title'), 'Banca: Fattura pronta, scade il 10'); assert.equal(await p.textContent('#mail-from'), 'Notifica di Posta'); await p.fill('#f-title', 'Pagare la fattura'); await p.click('#save'); await p.waitForFunction(() => arr.items.length === 1);
await p.click('#a-list .main:has-text("Offerta")'); await p.click('#delete'); await p.waitForSelector('#a-list .empty');
await p.evaluate(() => cb.backButton({})); await p.waitForSelector('#v-todo .title:text-is("Pagare la fattura")'); assert.equal(await p.locator('#v-todo .title:text-is("Anna: Porti il pane?")').count(), 1); assert.equal(await p.locator('#v-todo .title:text-is("Offerta: Sconti")').count(), 0);
await p.click('#tabs [data-view=impostazioni]'); await p.click('#r-rules'); await p.click('#rule-form [type=submit]'); assert.equal(await p.isVisible('#rule-error'), true);
await p.selectOption('#rule-app', 'x.posta'); await p.fill('#rule-words', 'fattura, è urgente'); await p.click('#rule-form [type=submit]'); await p.waitForSelector('#rule-list li:has-text("“fattura” o “è urgente”")'); await shot('arrivi-regole'); await p.click('#close-rules');
// regole dal menu dell'app: solo le sue, nuova, modifica, elimina, nascondere vince
await arrive({ id: 'k1', title: 'Gruppo', text: 'Super sconti' }, { id: 'k2', title: 'Gruppo', text: 'Ciao', app: 'Nascosta', pkg: 'x.nascosta' }); await p.click('#tabs [data-view=todo]'); await p.click('#open-arrivals');
const rulesOf = async (t) => { const b = await p.locator(`#a-list li:has-text("${t}")`).boundingBox(); await p.mouse.move(b.x + 60, b.y + 30); await p.mouse.down(); await p.waitForSelector('#app-acts[open]'); await p.mouse.up(); await p.click('#acts-rules'); await p.waitForSelector('#rules[open]'); };
await rulesOf('Ciao'); assert.equal(await p.textContent('#rules-title'), 'Regole per Nascosta'); assert.equal(await p.locator('#rule-list li').count(), 0); assert.equal(await p.inputValue('#rule-app'), 'x.nascosta'); await p.click('#rule-all'); assert.equal(await p.locator('#rule-list li').count(), 1); await p.click('#close-rules');
await rulesOf('sconti'); assert.equal(await p.locator('#rule-list li').count(), 1); await p.fill('#rule-words', 'offerte'); await p.selectOption('#rule-do', 'hide'); assert.equal(await p.isVisible('#rule-folder'), false); await p.click('#rule-save'); await p.waitForSelector('#rule-list li:has-text("Si scarta")'); assert.equal(await p.evaluate(() => arr.items.length), 2);
await p.click('#rule-list .rule:has-text("offerte")'); assert.equal(await p.inputValue('#rule-do'), 'hide'); await p.fill('#rule-words', 'sconti'); await shot('arrivi-regola-modifica'); await p.click('#rule-save'); await p.waitForFunction(() => arr.items.map((i) => i.id).join() === 'k2'); assert.equal(await p.locator('#rule-list li').count(), 2); await shot('arrivi-regole-app'); await p.click('#rule-list .rule:has-text("sconti")'); await p.fill('#rule-words', ''); await p.fill('#rule-except', 'Saldi, è urgente'); await p.click('#rule-save'); await p.waitForSelector('#rule-list li:has-text("Tutte le notifiche, tranne se contiene “Saldi” o “è urgente”")'); await p.click('#rule-list .rule:has-text("Saldi")'); assert.equal(await p.inputValue('#rule-except'), 'Saldi, è urgente'); await shot('arrivi-regola-tranne'); await p.fill('#rule-words', 'sconti'); await p.fill('#rule-except', ''); await p.click('#rule-save'); await p.waitForSelector('#rule-list li:has-text("Se contiene “sconti”")');
await p.click('#rule-list li:has-text("sconti") [aria-label^="Elimina la regola"]'); assert.equal(await p.locator('#rule-list li').count(), 1); await p.click('#close-rules'); await p.click('#a-clear'); await p.waitForFunction(() => !arr.items.length);
await arrive({ id: 'r1', title: 'Luce', text: 'E URGENTE: paga' }, { id: 'r2', title: 'Luce', text: 'E URGENTE: paga' }, { id: 'r3', title: 'Luce', text: 'Novità' }, { id: 'r4', title: 'x', text: 'fattura', app: 'Chat', pkg: 'x.chat' });
await p.waitForSelector('#toast-text:text("Creato 1 todo")'); await p.waitForFunction(() => arr.items.map((i) => i.id).join() === 'r3,r4'); await p.click('#tabs [data-view=todo]'); assert.equal(await p.locator('.title:text-is("Luce: E URGENTE: paga")').count(), 1);
/* ---------- APK 1.22: cronologia, vista, "Apri" ---------- */
{
  const day = 864e5, tap = (s) => p.click(s), text = (s) => p.textContent(s), opened = () => p.evaluate(() => calls.filter((c) => c.pl === 'Arrivals' && c.m === 'open').map((c) => c.o));
  await tap('#tabs [data-view=impostazioni]'); assert.equal(await p.isVisible('#history'), false); assert.equal(await p.isVisible('#h-old'), true); // APK vecchio
  await tap('#tabs [data-view=todo]'); await p.evaluate(() => { arr.history = { on: false, all: false, days: 30, except: [], count: 0 }; arr.open = true; cb.resume({}); });
  await tap('#tabs [data-view=impostazioni]'); await p.waitForSelector('#history'); assert.equal(await p.isVisible('#h-old'), false); assert.equal(await p.isVisible('#h-more'), false);
  await p.check('#h-on'); await p.waitForFunction(() => arr.history.on); await p.selectOption('#h-what', 'all'); await p.waitForFunction(() => arr.history.all); await p.selectOption('#h-days', '0'); await p.waitForFunction(() => arr.history.days === 0);
  await p.selectOption('#h-days', '7'); await p.waitForSelector('#both[open]'); assert.match(await text('#both-title'), /3 notifiche/); assert.equal(await p.isVisible('#both-only'), false); await tap('#both-no'); assert.equal(await p.inputValue('#h-days'), '0'); assert.equal(await p.evaluate(() => arr.history.days), 0);
  await p.selectOption('#h-days', '7'); await tap('#both-yes'); await p.waitForFunction(() => arr.history.days === 7);
  await tap('#h-apps'); await p.waitForSelector('#apps[open]'); assert.equal(await p.isVisible('#app-none'), false); await tap('#app-list li:has-text("Chat") label'); await p.waitForFunction(() => arr.history.except[0] === 'x.chat'); assert.equal(await p.evaluate(() => arr.except.length), 0); await tap('#close-apps');
  await p.locator('#history').scrollIntoViewIfNeeded(); await shot('cronologia-opzioni');
  await p.evaluate((day) => { const now = Date.now(); arr.items = []; window.pastRows = [
    { id: 'c1', pkg: 'eu.faircode.email', app: 'FairEmail', title: 'Anna Bianchi', text: 'Preventivo', at: now - 1000, outcome: 'arrivo', place: { kind: 'mail', link: 'message://email.faircode.eu/link/#42' } },
    { id: 'c2', pkg: 'com.whatsapp', app: 'WhatsApp', title: 'Bruno Prova', text: 'Arrivo alle 8', at: now - 2000, outcome: 'tolta', place: { kind: 'wa' } },
    { id: 'c3', pkg: 'x.posta', app: 'Posta', title: 'Saldi', text: 'Guarda https://negozio.example/x?y=1.', at: now - day, outcome: 'scartata' },
    { id: 'c4', pkg: 'x.tolta', app: 'Tolta', title: 'Ciao', text: 'x', at: now - day - 1, outcome: 'esclusa' },
    ...Array.from({ length: 130 }, (_, i) => ({ id: 'v' + i, pkg: 'x.posta', app: 'Posta', title: 'Vecchia ' + i, text: null, at: now - 40 * day - i, outcome: 'tolta' })) ];
    arr.items = [pastRows[0]].map(({ outcome, ...a }) => a); arr.history.count = pastRows.length; window.liveIds = ['c2']; cb.change({}); }, day);
  await p.waitForSelector('#h-open:has-text("(134)")', { timeout: 3000 }).catch(() => {}); await tap('#h-open'); await p.waitForSelector('#a-list li:nth-child(2)');
  assert.deepEqual((await p.locator('#a-list h2').allTextContents()).slice(0, 2), ['Oggi', 'Ieri']); assert.equal(await p.locator('#a-list li').count(), 100); assert.equal(await text('#heading'), 'Cronologia'); await shot('cronologia');
  await tap('#a-more'); await p.waitForFunction(() => document.querySelectorAll('#a-list li').length === 134); assert.equal(await p.isVisible('#a-more'), false);
  // vista: due gruppi e due ordini, ricordati
  await tap('#a-view-now'); await p.selectOption('#a-g1', 'app'); await p.selectOption('#a-g2', 'outcome'); await p.selectOption('#a-s1', 'title'); await p.selectOption('#a-s2', 'old');
  await p.waitForFunction(() => { const c = calls.filter((c) => c.m === 'past').at(-1).o; return c.group.join() === 'app,outcome' && c.sort.join() === 'title,old'; }); await p.waitForSelector('#a-list h2:text-is("Posta")'); assert.ok(await p.locator('#a-list h3').count() >= 2); await shot('cronologia-gruppi');
  assert.equal(await p.locator('#a-g2 option[value=app]').count(), 0);
  // cerca e filtra
  await p.fill('#a-find', 'saldi'); await p.waitForFunction(() => document.querySelectorAll('#a-list li').length === 1); assert.equal(await p.getAttribute('#a-list a.text', 'href'), 'https://negozio.example/x?y=1');
  await p.fill('#a-find', 'zzz'); await p.waitForSelector('.empty:has-text("trovata")'); await p.fill('#a-find', ''); await p.selectOption('#a-app', 'x.tolta'); await p.waitForFunction(() => document.querySelectorAll('#a-list li').length === 1); assert.equal(await p.locator('#a-list li .choices > *').count(), 2); // app tolta: niente "Apri"
  // elimina, annulla
  await tap('#a-list [aria-label^="Elimina"]'); await p.waitForFunction(() => !pastRows.some((r) => r.id === 'c4')); await tap('#undo'); await p.waitForFunction(() => pastRows.some((r) => r.id === 'c4')); await p.selectOption('#a-app', '');
  // "Apri": la mail precisa, il collegamento vivo, la chat se il contatto è uno solo, l'app
  await p.waitForSelector('#a-list li:has-text("Preventivo")'); await tap('#a-list li:has-text("Preventivo") [aria-label^="Apri"]'); await p.waitForFunction(() => calls.some((c) => c.m === 'open' && c.pl === 'Arrivals')); assert.deepEqual((await opened()).at(-1), { kind: 'mail', pkg: 'eu.faircode.email', at: (await opened()).at(-1).at, link: 'message://email.faircode.eu/link/#42' });
  await p.fill('#a-find', 'alle 8');
  await tap('#a-list li:has-text("Arrivo alle 8") [aria-label^="Apri in WhatsApp"]'); await p.waitForFunction(() => calls.filter((c) => c.m === 'open').at(-1).o.id === 'c2');
  await tap('#a-list li:has-text("Arrivo alle 8") .yes'); await p.waitForFunction(() => pastRows.find((r) => r.id === 'c2').outcome === 'todo'); await p.evaluate(() => { liveIds = []; });
  await p.waitForSelector('#a-list [aria-label^="Vedi il todo"]'); await tap('#a-list [aria-label^="Vedi il todo"]'); await p.waitForSelector('#mail-ways:not([hidden])'); assert.deepEqual(await p.locator('#mail-ways > *').allTextContents(), ['Apri l’app WhatsApp']); await shot('apri-app'); await tap('#cancel');
  await tap('#tabs [data-view=dossier]'); await tap('#a-people'); await tap('#add'); await p.fill('#p-name', 'Bruno Prova'); await p.fill('#p-phones', '079 000 00 00'); await tap('#person-form [type=submit]'); await p.waitForSelector('#person', { state: 'hidden' });
  await tap('#tabs [data-view=todo]'); await tap('.title:text-is("Bruno Prova: Arrivo alle 8")'); await p.waitForSelector('#mail-ways:not([hidden])'); assert.deepEqual(await p.locator('#mail-ways > *').allTextContents(), ['Apri la chat in WhatsApp', 'Apri l’app WhatsApp']); await shot('apri-chat');
  await p.evaluate(() => { broken = ['kind']; }); await tap('#mail-ways > *'); await p.waitForSelector('#toast-text:has-text("ecco WhatsApp")'); assert.deepEqual((await opened()).slice(-2).map((o) => o.tel ?? o.pkg), ['079 000 00 00', 'com.whatsapp']); await p.evaluate(() => { broken = []; }); await tap('#cancel');
  // todo nati prima della 1.22: solo il nome dell'app. Si ritrova la notifica, se è ancora nota, o l'app
  await p.evaluate(() => new Promise((ok) => { const r = indexedDB.open('dafare'); r.onsuccess = () => { const tx = r.result.transaction('todos', 'readwrite'), s = tx.objectStore('todos'); for (const [id, app, text] of [['o1', 'Posta', 'Mittente\nOggetto vecchio'], ['o2', 'Sparita', 'Boh'], ['o3', 'FairEmail', 'Anna Bianchi\nPreventivo']]) s.put({ id, nid: id.charCodeAt(1), title: 'Vecchio ' + id, due: null, pinned: false, done: false, createdAt: 1, images: [], steps: [], folder: null, mail: { from: null, app, text, link: null } }); tx.oncomplete = () => { r.result.close(); cb.resume({}); ok(); }; }; }));
  for (const [id, want] of [['o1', 'Apri l’app Posta'], ['o3', 'Apri la mail in FairEmail']]) { await tap(`.title:text-is("Vecchio ${id}")`); await p.waitForSelector('#mail-ways:not([hidden])'); assert.deepEqual(await p.locator('#mail-ways > *').allTextContents(), [want]); if (id === 'o1') { await tap('#mail-ways > *'); await p.waitForFunction(() => calls.filter((c) => c.m === 'open').at(-1).o.pkg === 'x.posta'); } await tap('#cancel'); }
  await tap('.title:text-is("Vecchio o2")'); await p.waitForTimeout(200); assert.equal(await p.isVisible('#mail-ways'), false); await tap('#cancel');
  await p.evaluate(() => { arr.open = false; cb.resume({}); }); await p.waitForTimeout(200); await tap('.title:text-is("Vecchio o1")'); await p.waitForSelector('#mail-ways :text("serve il nuovo APK")'); await tap('#cancel'); await p.evaluate(() => { arr.open = true; cb.resume({}); }); await p.waitForTimeout(200);
  // tenendo premuto nella cronologia
  await tap('#tabs [data-view=impostazioni]'); await tap('#h-open'); await p.waitForSelector('#a-list li:has-text("Saldi")'); { await p.locator('#a-list li:has-text("Saldi") .main').scrollIntoViewIfNeeded(); const b = await p.locator('#a-list li:has-text("Saldi") .main').boundingBox(); await p.mouse.move(b.x + 60, b.y + 20); await p.mouse.down(); await p.waitForSelector('#app-acts[open]'); await p.mouse.up(); } await shot('cronologia-comandi');
  await tap('#acts-never'); await p.waitForFunction(() => arr.history.except.includes('x.posta')); await p.evaluate(() => cb.change({}));
  { await p.locator('#a-list li:has-text("Saldi") .main').scrollIntoViewIfNeeded(); const b = await p.locator('#a-list li:has-text("Saldi") .main').boundingBox(); await p.mouse.move(b.x + 60, b.y + 20); await p.mouse.down(); await p.waitForSelector('#app-acts[open]'); await p.mouse.up(); } assert.equal(await p.isVisible('#acts-never'), false); await tap('#acts-clear'); await p.waitForSelector('#both[open]'); assert.equal(await p.evaluate(() => pastRows.length), 134); await tap('#both-yes'); await p.waitForFunction(() => pastRows.length === 3);
  // "In arrivo" ha la stessa vista, con le sue scelte
  await tap('#a-now'); await p.evaluate(() => { arr.items.push({ id: 'z1', pkg: 'x.posta', app: 'Posta', title: 'B', text: 'b', at: Date.now() }, { id: 'z2', pkg: 'x.posta', app: 'Posta', title: 'A', text: 'a', at: Date.now() - 5 }); cb.change({}); }); await p.waitForSelector('#a-list li:nth-child(3)'); assert.equal(await p.locator('#a-list h2').count(), 0);
  await p.selectOption('#a-g1', 'app'); await p.selectOption('#a-s1', 'title'); await p.waitForSelector('#a-list h2:text-is("Posta")'); assert.deepEqual(await p.locator('#a-list ul:last-child .title').allTextContents(), ['A', 'B']); await shot('arrivi-gruppi'); assert.equal(await p.evaluate(() => JSON.parse(localStorage['vista-cronologia']).g2), 'outcome');
  await p.selectOption('#a-g1', ''); await p.evaluate(() => { arr.items = []; cb.change({}); }); await p.waitForSelector('.empty');
  // le regole arrivano alla parte Android, che scarta senza aspettare l'app
  await tap('#tabs [data-view=impostazioni]'); await tap('#r-rules'); await p.fill('#rule-words', 'prova'); await p.selectOption('#rule-do', 'hide'); await tap('#rule-form [type=submit]'); await p.waitForFunction(() => window.sentRules?.some((r) => r.hide && r.words === 'prova')); await tap('#close-rules');
  await tap('#tabs [data-view=dossier]'); await tap('#a-people'); await tap('#people-list li:has-text("Bruno Prova") button'); await tap('#p-delete'); await tap('#p-delete'); await p.waitForFunction(() => !document.querySelector('#people-list li'));
  await p.evaluate(() => { window.pastRows = []; arr.history.count = 0; });
}
await p.click('#tabs [data-view=impostazioni]'); await p.click('#r-off'); await p.waitForFunction(() => arr.on === false); assert.equal(await p.textContent('#r-on'), 'Attiva');
// aggiornamenti: confermata all'avvio, applicata quando si esce, mai con una scheda aperta
await called('ready'); const applied = () => p.evaluate(() => calls.filter((c) => c.m === 'apply').length); assert.equal(await applied(), 0);
await p.evaluate(() => cb.resume({})); await p.evaluate(() => { upd = { status: 'ready', version: '2.0' }; }); await p.click('#u-check'); await p.waitForSelector('#u-state:text("Aggiorno")'); assert.equal(await applied(), 1);
await p.evaluate(() => { upd = { status: 'native', version: '3.0' }; }); await p.click('#u-check'); await p.waitForSelector('#u-state:text("nuovo APK")'); await p.locator('#updates').scrollIntoViewIfNeeded(); await shot('aggiornamenti');
await p.click('#tabs [data-view=todo]'); await p.click('#add'); await p.evaluate(() => cb.pause({})); assert.equal(await applied(), 1); await p.click('#cancel'); await p.evaluate(() => cb.pause({})); assert.equal(await applied(), 2);
// parte web aggiornata ma APK vecchio: lo dice, e non dice mai "ultima versione"
await p.click('#tabs [data-view=impostazioni]'); await p.evaluate(() => { upd = { status: 'none', version: '1' }; }); await p.click('#u-check'); await p.waitForSelector('#u-state:text("ultima versione")'); assert.equal(await p.isVisible('#u-apk'), false); assert.match(await p.textContent('#version'), /^Versione [\d.]+, APK 1\.27\.0$/); assert.equal(await p.isVisible('#lite'), false);
// contatti del telefono
await p.click('#tabs [data-view=dossier]'); await p.click('#a-people'); await p.evaluate(() => { noContacts = true; }); await p.click('#from-phone'); await p.waitForSelector('#toast-text:text("Senza permesso")');
await p.evaluate(() => { noContacts = false; }); await p.click('#from-phone'); await p.waitForSelector('#pick-list li:nth-child(3)'); await p.click('#pick-list li:has-text("000 11") label'); assert.equal(await p.textContent('#pick-save'), 'Aggiungi 2'); await p.click('#pick-save');
await p.waitForSelector('#toast-text:text("2 aggiunte in rubrica")'); assert.equal(await p.locator('#people-list li').count(), 2);
await p.click('#from-phone'); await p.click('#pick-save'); await p.waitForSelector('#toast-text:text("1 aggiunta")'); assert.equal(await p.locator('#people-list li').count(), 3);
// foto dai contatti: arrivano, cambiano con il telefono, e non toccano quella scelta a mano
{
  const pic = (color) => p.evaluate((color) => { const c = document.createElement('canvas'); c.width = 900; c.height = 1200; const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, 900, 1200); return c.toDataURL('image/png').split(',')[1]; }, color);
  const shown_ = (sel) => p.evaluate(async (sel) => { const i = document.querySelector(sel); if (!i?.src) return null; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 1; c.getContext('2d').drawImage(i, 0, 0, 1, 1); const [r, g, b] = c.getContext('2d').getImageData(0, 0, 1, 1).data; return [r > 128 ? 'r' : '', g > 100 ? 'g' : '', b > 128 ? 'b' : ''].join(''); }, sel);
  const is = async (sel, want) => { for (let i = 0; i < 40; i++) { if (await shown_(sel).catch(() => null) === want) return; await p.waitForTimeout(50); } assert.fail(`${sel}: ${await shown_(sel)} invece di ${want}`); };
  const A = '#people-list li:has-text("Anna Bianchi") button', file = async (sel, color) => { const [c] = await Promise.all([p.waitForEvent('filechooser'), p.click(sel)]); await c.setFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from(await pic(color), 'base64') }); };
  const mark = () => p.evaluate(() => { const li = [...document.querySelectorAll('#people-list li')].find((l) => l.textContent.includes('Anna Bianchi')); li.querySelector('.face').id = 'anna-face'; });
  const face = async (want) => { for (let i = 0; i < 60; i++) { await mark(); if (await shown_('#anna-face').catch(() => null) === want) return; await p.waitForTimeout(50); } assert.fail('foto di Anna: non ' + want); };
  const set = async (color) => { const d = await pic(color); await p.evaluate((d) => { window.phonePics = { kA: d }; cb.resume({}); }, d); };
  await set('#ff0000'); await face('r'); await set('#0000ff'); await face('b'); await shot('rubrica-foto');
  // relazione con la copertina della persona: un rimando, che la segue
  await p.click(A); await p.click('#p-new-rel'); await p.click('#a-rel'); await p.click('#dossier-tree .open-folder:has-text("Anna Bianchi")'); assert.equal(await p.isVisible('#d-banner'), false);
  await p.click('#d-cover'); assert.match(await p.textContent('#cover-who'), /Anna Bianchi/); await shot('copertina-scelta'); await p.click('#cover-who'); await p.waitForSelector('#d-banner:not([hidden])'); await is('#d-banner-img', 'b'); await set('#00ff00'); await is('#d-banner-img', 'g'); await shot('copertina-persona');
  // scelta a mano: quella del telefono non la cambia più
  await p.click('#d-person'); await file('#p-img', '#ff0000'); await p.waitForSelector('#p-img-tel:not([hidden])'); await shot('persona-foto'); await p.click('#person-form [type=submit]'); await is('#d-banner-img', 'r'); await set('#0000ff'); await p.waitForTimeout(300); await is('#d-banner-img', 'r');
  await p.click('#d-person'); await p.click('#p-img-tel'); await p.waitForSelector('#p-img-tel', { state: 'hidden' }); await p.click('#person-form [type=submit]'); await is('#d-banner-img', 'b');
  // copertina sua, poi annullata, poi tolta; cambia la persona
  await p.click('#d-cover'); await file('#cover-pick', '#ff0000'); await is('#d-banner-img', 'r'); await p.click('#undo'); await is('#d-banner-img', 'b');
  await p.click('#d-back'); await is('#dossier-tree img.face', 'b'); await shot('copertina-elenco');
  await p.click('#dossier-tree .open-folder:has-text("Anna Bianchi")'); await p.click('#d-cover'); await p.click('#cover-no'); await p.waitForSelector('#d-banner', { state: 'hidden' });
  await p.evaluate(() => { phonePics = {}; });
}
// ricorrente: "Fatto" dalla notifica programma l'avviso della volta dopo
await p.click('#tabs [data-view=todo]'); await p.click('#add'); await p.fill('#f-title', 'Pastiglia'); await p.selectOption('#f-repeat', '1-2'); await p.click('#save');
const pill = async () => p.evaluate(() => [...pending.values()].find((n) => n.title === 'Pastiglia')); await p.waitForFunction(() => [...pending.values()].some((n) => n.title === 'Pastiglia'));
const first = await pill(); await fire(first, 'done'); await p.waitForFunction((at) => [...pending.values()].some((n) => n.title === 'Pastiglia' && n.schedule.at !== at), first.schedule.at);
const hours = (new Date((await pill()).schedule.at) - new Date(first.schedule.at)) / 36e5; assert.ok(hours >= 23 && hours <= 25); await p.waitForSelector('#toast-text:text("Fatto. Prossima volta")');
await p.evaluate(() => { localStorage.setItem('prova-apk', '20 1.19'); localStorage.setItem('versione', '1.0.0'); }); await p.reload(); await p.waitForSelector('#toast-text:text("Serve anche l’APK")'); await p.click('#tabs [data-view=impostazioni]'); await p.waitForSelector('#u-apk:not([hidden])');
assert.match(await p.textContent('#u-apk-text'), /APK 1\.19\./); assert.equal(await p.locator('#u-apk-list li').count(), 10); assert.match(await p.getAttribute('#u-apk a', 'href'), /^https:.*\/da-fare\.apk$/); assert.equal(await p.isVisible('#get-app'), false); assert.match(await p.textContent('#version'), /^Versione [\d.]+-lite, APK 1\.19$/); assert.match(await p.textContent('#lite'), /APK 1\.27\.0/); await p.click('#u-check'); await p.waitForSelector('#u-state:text("serve l’APK")'); assert.doesNotMatch(await p.textContent('#updates'), /ultima versione/); await p.locator('#updates').scrollIntoViewIfNeeded(); await shot('apk-vecchio');
// nuovi APK: di Da fare PDF si confronta la versione installata con quella pubblicata, e lo si dice una volta sola
{ const title = (t) => p.waitForSelector(`#u-pdf-title:text-is("${t}")`), small = (t) => p.waitForSelector(`#u-pdf-text:text-is("${t}")`), say = 'C’è un nuovo APK di Da fare PDF, 1.2.0: lo trovi in Impostazioni', pdf = (v) => p.evaluate((v) => localStorage.setItem('prova-pdf', JSON.stringify(v)), v), list = (own, other) => { apks = { 'da-fare': own, 'da-fare-pdf': other }; }, check = async () => { await p.click('#u-check'); await p.waitForFunction(() => !/Cerco/.test(document.getElementById('u-state').textContent)); }, tab = () => p.click('#tabs [data-view=impostazioni]');
  await p.evaluate(() => { localStorage.removeItem('prova-apk'); localStorage.removeItem('apk-pubblicati'); upd = { status: 'none', version: '1' }; }); await pdf({ installed: false }); await p.reload(); await tab(); await small('Non è installata. Serve per modificare i PDF.'); assert.ok(await p.isVisible('#u-pdf-get'));
  await pdf({ installed: true, code: 2, version: '1.1.0' }); await p.evaluate(() => cb.resume({})); await title('Da fare PDF 1.1.0'); await small('Non ho ancora potuto controllare se è aggiornata.'); assert.equal(await p.isVisible('#u-pdf-get'), false);
  list({ code: 26, version: '1.27.0' }, { code: 2, version: '1.1.0' }); await check(); await small('È aggiornata.'); assert.equal(await p.isVisible('#u-apk'), false); assert.match(await p.textContent('#u-state'), /ultima versione/);
  list({ code: 26, version: '1.27.0' }, { code: 3, version: '1.2.0' }); await p.reload(); await p.waitForSelector(`#toast-text:text-is("${say}")`); await tab(); await title('C’è un nuovo APK di Da fare PDF: 1.2.0'); await small('Hai installato la 1.1.0. Installalo sopra quello che hai.'); assert.match(await p.getAttribute('#u-pdf-get', 'href'), /gh-pages\/app\/da-fare-pdf\.apk$/); await p.locator('#updates').scrollIntoViewIfNeeded(); await shot('apk-pdf');
  await p.reload(); await tab(); await title('C’è un nuovo APK di Da fare PDF: 1.2.0'); await p.waitForTimeout(3500); assert.notEqual(await p.textContent('#toast-text'), say); // già detto
  await pdf({ installed: true, code: 3, version: '1.2.0' }); await p.evaluate(() => cb.resume({})); await small('È aggiornata.'); await pdf({ installed: true }); await p.evaluate(() => cb.resume({})); await small('Per sapere se è aggiornata serve il nuovo APK di Da fare.');
  list({ code: 99, version: '1.99.0' }, { code: 'x', version: '<b>' }); await check(); await p.waitForSelector('#u-apk-title:text-is("Serve il nuovo APK 1.99.0")'); assert.equal(await p.locator('#u-apk-list li').count(), 0); assert.match(await p.textContent('#u-state'), /serve l’APK 1\.99\.0/); }
assert.deepEqual(errs, []); console.log('ponte nativo ok'); await browser.close(); srv.close();
