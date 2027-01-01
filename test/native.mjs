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
  const P = { LocalNotifications: ['createChannel', 'registerActionTypes', 'checkPermissions', 'requestPermissions', 'schedule', 'cancel', 'getDeliveredNotifications', 'removeDeliveredNotificationsById'], Preferences: ['set', 'get', 'keys', 'remove'], App: ['minimizeApp'], Filesystem: ['writeFile', 'appendFile', 'readdir', 'rmdir'], FileOpen: ['open'], Arrivals: ['state', 'configure', 'openAccess', 'openInfo', 'apps', 'list', 'remove', 'putBack'], Update: ['check', 'apply', 'ready'], Contacts: ['list'], Share: ['share'], SystemBars: ['setStyle'] };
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
        if (m === 'remove') arr.items = arr.items.filter((i) => !o.ids.includes(i.id));
        if (m === 'putBack') arr.items.push(...o.items);
        return {};
      }
      if (pl === 'Contacts') { if (window.noContacts) throw Object.assign(new Error('x'), { code: 'DENIED' }); return { contacts: [{ name: 'Anna Bianchi', phones: ['+41 79 123 45 67'], emails: ['anna@example.com'] }, { name: 'Bruno', phones: ['091 1'], emails: [] }, { name: '', phones: ['000 11'], emails: [] }] }; }
      if (pl === 'Update') return m === 'check' ? upd : m === 'apply' ? { applied: upd.status === 'ready' } : {};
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
const shot = (n) => process.argv[2] && p.screenshot({ path: `${process.argv[2]}/${n}.png` });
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
await p.click('#tabs [data-view=impostazioni]'); await p.click('#r-off'); await p.waitForFunction(() => arr.on === false); assert.equal(await p.textContent('#r-on'), 'Attiva');
// aggiornamenti: confermata all'avvio, applicata quando si esce, mai con una scheda aperta
await called('ready'); const applied = () => p.evaluate(() => calls.filter((c) => c.m === 'apply').length); assert.equal(await applied(), 0);
await p.evaluate(() => cb.resume({})); await p.evaluate(() => { upd = { status: 'ready', version: '2.0' }; }); await p.click('#u-check'); await p.waitForSelector('#u-state:text("Aggiorno")'); assert.equal(await applied(), 1);
await p.evaluate(() => { upd = { status: 'native', version: '3.0' }; }); await p.click('#u-check'); await p.waitForSelector('#u-state:text("nuovo APK")'); await p.locator('#updates').scrollIntoViewIfNeeded(); await shot('aggiornamenti');
await p.click('#tabs [data-view=todo]'); await p.click('#add'); await p.evaluate(() => cb.pause({})); assert.equal(await applied(), 1); await p.click('#cancel'); await p.evaluate(() => cb.pause({})); assert.equal(await applied(), 2);
// contatti del telefono
await p.click('#tabs [data-view=dossier]'); await p.click('#a-people'); await p.evaluate(() => { noContacts = true; }); await p.click('#from-phone'); await p.waitForSelector('#toast-text:text("Senza permesso")');
await p.evaluate(() => { noContacts = false; }); await p.click('#from-phone'); await p.waitForSelector('#pick-list li:nth-child(3)'); await p.click('#pick-list li:has-text("000 11") label'); assert.equal(await p.textContent('#pick-save'), 'Aggiungi 2'); await p.click('#pick-save');
await p.waitForSelector('#toast-text:text("2 aggiunte in rubrica")'); assert.equal(await p.locator('#people-list li').count(), 2);
await p.click('#from-phone'); await p.click('#pick-save'); await p.waitForSelector('#toast-text:text("1 aggiunta")'); assert.equal(await p.locator('#people-list li').count(), 3);
// ricorrente: "Fatto" dalla notifica programma l'avviso della volta dopo
await p.click('#tabs [data-view=todo]'); await p.click('#add'); await p.fill('#f-title', 'Pastiglia'); await p.selectOption('#f-repeat', '1-2'); await p.click('#save');
const pill = async () => p.evaluate(() => [...pending.values()].find((n) => n.title === 'Pastiglia')); await p.waitForFunction(() => [...pending.values()].some((n) => n.title === 'Pastiglia'));
const first = await pill(); await fire(first, 'done'); await p.waitForFunction((at) => [...pending.values()].some((n) => n.title === 'Pastiglia' && n.schedule.at !== at), first.schedule.at);
const hours = (new Date((await pill()).schedule.at) - new Date(first.schedule.at)) / 36e5; assert.ok(hours >= 23 && hours <= 25); await p.waitForSelector('#toast-text:text("Fatto. Prossima volta")');
assert.deepEqual(errs, []); console.log('ponte nativo ok'); await browser.close(); srv.close();
