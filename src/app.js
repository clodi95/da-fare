import { Capacitor, SystemBars } from '@capacitor/core';
import { App } from '@capacitor/app';
import * as M from './model.js';
import * as db from './db.js';
import * as web from './notify-web.js';
import * as native from './notify-native.js';
import * as img from './images.js';
import { renderCalendar, selectedDay, goToday } from './calendar.js';
import * as A from './files.js';
import * as B from './backup.js';
import * as F from './folders.js';
import { wheel } from './wheel.js';
import { fromShare, senderName } from './mail.js';

const isNative = Capacitor.isNativePlatform();
const $ = (id) => document.getElementById(id);
let folders = [], filter = null; // filter: id del dossier mostrato, null = tutti
let files = []; // dati degli allegati; il contenuto si legge con db.blob
let todos = [], editing = null, reg = null, showDone = false;

/* ---------- dati ---------- */
// Una operazione alla volta, così due tocchi veloci non si sovrascrivono.
let queue = Promise.resolve();
const serial = (fn) => (queue = queue.then(fn).catch((e) => {
  console.error(e);
  toast('Qualcosa non ha funzionato. Riprova.');
}));

const allowed = async () => isNative
  ? (await native.state()) === 'granted'
  : 'Notification' in window && Notification.permission === 'granted';

// Risponde true se il todo è salvato, anche se poi la notifica non riesce.
const save = async (t, images = [], metas = [], blobs = []) => {
  let saved = false;
  await serial(async () => {
    await db.put(t, images, metas, blobs);
    saved = true;
    putFiles(metas);
    todos = [...todos.filter((x) => x.id !== t.id), t];
    render();
    await syncOne(t);
  });
  return saved;
};
const putFiles = (list) => { files = [...files.filter((f) => !list.some((n) => n.id === f.id)), ...list]; };
const filesOf = (t) => files.filter((f) => f.todo === t.id);
// I file restano nel dossier e ricordano da quale todo vengono.
const left = (f, t) => ({ ...f, folder: t.folder ?? null, title: t.title });
const remove = (t) => serial(async () => {
  const kept = filesOf(t).map((f) => left(f, t));
  await db.del(t.id, kept);
  putFiles(kept);
  todos = todos.filter((x) => x.id !== t.id);
  render();
  await syncOne({ ...t, done: true });
});
async function syncOne(t) {
  if (!(await allowed())) return;
  if (isNative) await native.sync(t, todos);
  else if (reg) { await web.syncWeb(reg, t); await checkDue(); }
}
async function syncAll() {
  if (!(await allowed())) return;
  if (isNative) return native.reconcile(todos);
  if (!reg) return;
  const shown = new Set((await reg.getNotifications()).map((n) => n.tag));
  for (const t of todos) if (t.pinned && !t.done && !shown.has(`pin-${t.id}`)) await web.showPin(reg, t);
  await checkDue();
}
// Solo browser: mostra i promemoria scattati, compresi quelli persi ad app chiusa.
async function checkDue() {
  if (isNative || !reg || !(await allowed())) return;
  for (const t of todos) {
    const at = M.remindAt(t);
    if (at == null || at > Date.now() || t.notified === at) continue;
    const next = { ...t, notified: at };
    await db.put(next);
    todos = todos.map((x) => (x.id === t.id ? next : x));
    await web.showReminder(reg, next);
  }
}
// Email arrivate da ShareActivity. L'id è quello della condivisione: rileggerla non crea doppioni.
async function takeInbox() {
  if (!isNative) return;
  for (const s of await native.inbox()) {
    const t = fromShare(s.data, s.id);
    const again = t.mail.link && (await db.all()).some((x) => x.proposed && x.mail?.link === t.mail.link);
    if (!again) await db.put(t);
    view = 'todo'; // la proposta si vede lì
    filter = null;
    await s.done();
  }
}
async function load() {
  [todos, folders, files] = await Promise.all([db.all(), db.folders(), db.files()]);
  files = files.filter((f) => !f.gone);
  if (filter && !folders.some((f) => f.id === filter)) filter = null;
  if (inside && inside !== F.NONE && !folders.some((f) => f.id === inside)) inside = null;
}
const reload = () => serial(async () => { await takeInbox(); await load(); render(); await syncAll(); });

async function ensurePermission() {
  if (await allowed()) return true;
  let res = 'denied';
  if (isNative) res = await native.ask();
  else if ('Notification' in window) res = await Notification.requestPermission();
  renderNotice();
  return res === 'granted';
}

/* ---------- elenco ---------- */
const SECTIONS = [
  ['proposed', 'Da confermare'],
  ['late', 'Scadute'], ['today', 'Oggi'], ['tomorrow', 'Domani'],
  ['later', 'Più avanti'], ['none', 'Senza scadenza'],
];
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const icon = (name) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', `#i-${name}`);
  s.append(u);
  return s;
};

function shot(id, label) {
  const b = el('button', 'shot');
  b.type = 'button';
  b.setAttribute('aria-label', label);
  const i = el('img');
  i.alt = '';
  img.thumbUrl(id).then((u) => { if (u) i.src = u; else b.hidden = true; }, () => { b.hidden = true; });
  b.append(i);
  return b;
}

function proposal(t) {
  const li = el('li', 'row proposal');
  li.dataset.id = t.id;
  const main = el('button', 'main');
  main.type = 'button';
  main.append(el('span', 'title', t.title));
  if (t.mail.from) main.append(el('span', 'due', `Email da ${senderName(t.mail.from)}`));
  if (t.mail.text) main.append(el('span', 'preview', t.mail.text.slice(0, 300)));
  main.onclick = () => openSheet(t);
  const yes = el('button', 'chip yes', 'Conferma'), no = el('button', 'text', 'Scarta');
  yes.type = no.type = 'button';
  yes.setAttribute('aria-label', `Conferma: ${t.title}`);
  no.setAttribute('aria-label', `Scarta: ${t.title}`);
  yes.onclick = () => { save(confirmed(t)); toast('Aggiunto ai todo', () => save(t)); };
  no.onclick = () => { remove(t); toast('Scartato', () => save(t)); };
  const acts = el('div', 'choices');
  acts.append(yes, no);
  li.append(main, acts);
  return li;
}
const confirmed = (t) => ({ ...t, proposed: false, createdAt: Date.now() });

function row(t) {
  if (t.proposed) return proposal(t);
  const li = el('li', `row${t.done ? ' is-done' : ''}`);
  li.dataset.id = t.id;
  const check = el('button', 'check');
  check.type = 'button';
  check.setAttribute('role', 'checkbox');
  check.setAttribute('aria-checked', t.done);
  check.setAttribute('aria-label', `Completa: ${t.title}`);
  check.append(icon('check'));
  check.onclick = () => toggleDone(t.id);

  const main = el('button', 'main');
  main.type = 'button';
  main.append(el('span', 'title', t.title));
  if (t.folder && t.folder !== shownFolder()) main.append(el('span', 'due path', F.pathOf(folders, t.folder)));
  const last = M.lastStep(t);
  if (last && !t.done) main.append(el('span', 'due step', last));
  if (t.due != null && !t.done) {
    const now = Date.now();
    const meta = el('span', `due${t.due <= now ? ' late' : ''}`);
    meta.append(el('b', '', M.fmtDue(t.due, now)), ` · ${M.fmtDistance(t.due, now)}`);
    main.append(meta);
  }
  if (t.snooze > Date.now()) main.append(el('span', 'due', `Rimandato alle ${M.fmtTime(t.snooze)}`));
  if (t.mail?.from && !t.done) main.append(el('span', 'due', `Email da ${senderName(t.mail.from)}`));
  const nFiles = t.done ? 0 : filesOf(t).length;
  if (nFiles) {
    const c = el('span', 'due clip');
    c.append(icon('clip'), nFiles === 1 ? '1 file' : `${nFiles} file`);
    main.append(c);
  }
  main.onclick = () => openSheet(t);
  const body = el('div', 'body');
  body.append(main);
  if (t.images?.length && !t.done) {
    const strip = el('div', 'shots');
    t.images.forEach((id, i) => {
      const b = shot(id, `Apri immagine ${i + 1} di ${t.images.length}: ${t.title}`);
      b.onclick = () => openViewer(t.images, i);
      strip.append(b);
    });
    body.append(strip);
  }
  li.append(check, body);

  if (!t.done) {
    const pin = el('button', 'pin');
    pin.type = 'button';
    pin.setAttribute('aria-pressed', t.pinned);
    pin.setAttribute('aria-label', `Mostra nelle notifiche: ${t.title}`);
    pin.append(icon('bell'));
    pin.onclick = () => togglePin(t.id);
    li.append(pin);
  }
  return li;
}

const VIEWS = { todo: 'Da fare', dossier: 'Dossier', calendario: 'Calendario', impostazioni: 'Impostazioni' };
let view = 'todo';
let inside = null, part = 'todo'; // sezione Dossier: il dossier aperto e la parte mostrata, 'todo' o 'file'
const shownFolder = () => (view === 'todo' ? filter : view === 'dossier' && inside !== F.NONE ? inside : null);
function setView(v) {
  if (v === 'dossier') inside = null;
  if (v === 'dossier' && v === view) render();
  if (v === view) { scrollTo({ top: 0, behavior: 'smooth' }); return; }
  if (v === 'calendario') goToday();
  view = v;
  render();
  scrollTo(0, 0);
}
for (const b of document.querySelectorAll('#tabs button')) b.onclick = () => setView(b.dataset.view);

function render() {
  for (const v in VIEWS) $(`v-${v}`).hidden = v !== view;
  for (const b of document.querySelectorAll('#tabs button')) {
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  $('heading').textContent = VIEWS[view];
  $('subtitle').hidden = view !== 'todo';
  $('add').hidden = view === 'impostazioni' || (view === 'dossier' && (!inside || inside === F.NONE || part === 'file'));
  $('list').replaceChildren();
  $('calendar').replaceChildren();
  if (view === 'todo') renderList();
  if (view === 'dossier') renderDossiers();
  if (view === 'calendario') renderCalendar($('calendar'), todos, { el, icon, row, refresh: render });
  if (view === 'impostazioni') renderSettings();
}

/* ---------- sezione Dossier ---------- */
function renderDossiers() {
  $('dossier-all').hidden = !!inside;
  $('dossier-one').hidden = !inside;
  $('d-list').replaceChildren();
  if (inside) return renderDossier();
  const item = (f) => {
    const li = el('li', f.parent ? 'sub' : ''), b = el('button', 'open-folder');
    b.type = 'button';
    const open = f.id === F.NONE ? 0 : F.inFolder(todos, folders, f.id).filter((t) => !t.done && !t.proposed).length;
    const n = F.filesIn(files, todos, folders, f.id).length;
    b.append(el('span', 'title', f.name), el('span', 'due', [open && `${open} da fare`, n && `${n} file`].filter(Boolean).join(' · ') || 'Niente da fare'));
    b.append(icon('right'));
    b.onclick = () => { inside = f.id; part = f.id === F.NONE ? 'file' : 'todo'; render(); scrollTo(0, 0); };
    li.append(b);
    return li;
  };
  const tree = F.tree(folders);
  $('dossier-tree').replaceChildren(...tree.filter((f) => !f.parent).map((f) => {
    const ul = el('ul');
    ul.append(item(f), ...tree.filter((s) => s.parent === f.id).map(item));
    return ul;
  }));
  // I file dei todo senza dossier non devono perdersi.
  if (F.filesIn(files, todos, folders, F.NONE).length) {
    const ul = el('ul');
    ul.append(item({ id: F.NONE, name: 'Senza dossier' }));
    $('dossier-tree').append(ul);
  }
  $('no-dossier').hidden = folders.length > 0;
  $('manage-folders').textContent = folders.length ? 'Crea o modifica dossier' : 'Crea dossier';
}
$('manage-folders').onclick = () => openFolders();

function renderDossier() {
  const list = F.filesIn(files, todos, folders, inside), none = inside === F.NONE;
  $('heading').textContent = none ? 'Senza dossier' : F.pathOf(folders, inside);
  $('d-parts').hidden = none;
  const open = none ? 0 : F.inFolder(todos, folders, inside).filter((t) => !t.done && !t.proposed).length;
  $('p-todo').textContent = open ? `Todo (${open})` : 'Todo';
  $('p-file').textContent = list.length ? `File (${list.length})` : 'File';
  for (const p of ['todo', 'file']) $(`p-${p}`).setAttribute('aria-pressed', p === part);
  if (part === 'todo') return todoSections($('d-list'), inside);
  if (list.length) {
    const ul = el('ul');
    ul.append(...list.map(fileRow));
    $('d-list').append(ul);
  } else {
    const e = el('div', 'empty');
    e.append(el('p', 'big', 'Ancora nessun file.'), el('p', '', 'Apri un todo di questo dossier e tocca Aggiungi file. I file restano qui anche quando il todo è concluso o eliminato.'));
    $('d-list').append(e);
  }
}
for (const p of ['todo', 'file']) $(`p-${p}`).onclick = () => { part = p; render(); };
$('d-back').onclick = () => { inside = null; render(); scrollTo(0, 0); };

/* ---------- file ---------- */
function fileMain(f, meta) {
  const b = el('button', 'file-main');
  b.type = 'button';
  const text = el('span', 'file-text');
  text.append(el('span', 'title', f.name), ...meta.filter(Boolean).map((m) => el('span', 'due', m)));
  b.append(el('span', 'ext', A.ext(f.name)), text);
  b.onclick = () => openFile(f);
  return b;
}
const iconButton = (name, label, act) => {
  const b = el('button', 'round');
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.append(icon(name));
  b.onclick = act;
  return b;
};
function fileRow(f) {
  const li = el('li', 'file');
  const t = f.todo && byId(f.todo), from = t?.title ?? f.title;
  const place = F.placeOf(f, todos);
  li.append(fileMain(f, [`${A.fmtSize(f.size)} · ${new Date(f.addedAt).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' })}`,
    from && `Dal todo: ${from}`, place && place !== inside && F.pathOf(folders, place)]),
  iconButton('down', `${isNative ? 'Salva o invia' : 'Scarica'}: ${f.name}`, () => sendFile(f)),
  iconButton('trash', `Elimina: ${f.name}`, () => {
    serial(async () => { await db.putFile({ ...f, gone: true }); files = files.filter((x) => x.id !== f.id); render(); });
    toast('File eliminato', () => serial(async () => { await db.putFile(f); putFiles([f]); render(); }));
  }));
  return li;
}
async function contentOf(f) {
  const b = freshFiles.find((x) => x.meta.id === f.id)?.blob ?? await db.blob(f.id);
  if (!b) throw new Error('contenuto mancante');
  return b;
}
const fileFailed = (e) => { console.error(e); const m = 'Non riesco ad aprire questo file.'; if (sheet.open) sheetError(m); else toast(m); };
async function sendFile(f) {
  try {
    const b = await contentOf(f);
    if (isNative) await A.share(b, f.name); else A.download(b, f.name);
  } catch (e) { fileFailed(e); }
}
async function openFile(f) {
  try {
    const b = await contentOf(f);
    if (A.isImage(f)) return showImages([b], 0);
    if (isNative) return await A.openNative(b, f);
    A.download(b, f.name, f.type === 'application/pdf');
  } catch (e) { fileFailed(e); }
}

/* ---------- sezione Impostazioni ---------- */
const dark = matchMedia('(prefers-color-scheme: dark)');
const theme = () => localStorage.getItem('tema') ?? 'auto';
function applyTheme() {
  const t = theme();
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  const isDark = t === 'dark' || (t === 'auto' && dark.matches);
  $('theme-color').content = isDark ? '#10161d' : '#e8edf3';
  if (isNative) SystemBars.setStyle({ style: isDark ? 'DARK' : 'LIGHT' }).catch(console.warn);
}
dark.addEventListener('change', applyTheme);
for (const r of document.querySelectorAll('[name=tema]')) {
  r.checked = r.value === theme();
  r.onchange = () => { localStorage.setItem('tema', r.value); applyTheme(); };
}
applyTheme();

async function renderSettings() {
  $('version').textContent = `Versione ${__APP_VERSION__}`;
  $('web-note').hidden = isNative;
  const ok = await allowed();
  $('notify-state').textContent = ok ? 'Attive' : 'Disattivate: non vedrai né scadenze né todo fissati.';
  $('notify-on').hidden = ok;
}
$('notify-on').onclick = async () => {
  if (await ensurePermission()) serial(syncAll);
  else toast('Attivale nelle impostazioni del telefono, alla voce Notifiche.');
  render();
};

$('export').onclick = () => serial(async () => {
  const metas = (await db.files()).filter((f) => !f.gone);
  const contents = (await Promise.all(metas.map(async (f) => ({ ...f, blob: await db.blob(f.id) })))).filter((f) => f.blob);
  const data = B.pack(await db.all(), await db.folders(), await db.images(), contents);
  const name = `da-fare-${M.toDateInput(Date.now())}.dafare`;
  if (isNative) return A.share(data, name, 'Salva la copia');
  A.download(data, name);
  toast('Copia salvata tra i download');
});
$('import').onclick = () => $('f-import').click();
$('f-import').onchange = async () => {
  const file = $('f-import').files[0];
  if (!file) return;
  let d;
  try { d = await B.unpack(file); } catch (e) { $('f-import').value = ''; return toast(e.message); }
  serial(async () => {
    await db.restore(d.todos, d.folders, d.images, d.files);
    $('f-import').value = ''; // solo ora: i contenuti si leggono dal file scelto
    await load();
    render();
    toast(d.todos.length === 1 ? 'Ripreso 1 todo' : `Ripresi ${d.todos.length} todo`);
    if (d.todos.some((t) => !t.done && (t.pinned || t.due > Date.now()))) await ensurePermission();
    if (await allowed()) for (const t of d.todos) await syncOne(byId(t.id));
  });
};

/* ---------- sezione Todo ---------- */
function renderList() {
  const open = todoSections($('list'), filter);
  $('summary').textContent = new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  $('count').textContent = open === 1 ? '1 da fare' : `${open} da fare`;
  $('count').hidden = !open;
  renderFilter();
  renderNotice();
}
// I todo di un dossier (null = tutti) divisi per scadenza. Risponde quanti sono da fare.
function todoSections(list, id) {
  const visible = F.inFolder(todos, folders, id);
  const g = M.groupTodos(visible);
  const open = visible.length - g.done.length - g.proposed.length;
  list.replaceChildren();
  for (const [key, label] of SECTIONS) {
    if (!g[key].length) continue;
    const s = el('section', key);
    const ul = el('ul');
    ul.append(...g[key].map(row));
    s.append(el('h2', '', label), ul);
    list.append(s);
  }
  if (!open && !g.proposed.length) {
    const e = el('div', 'empty');
    e.append(el('p', 'big', id ? `Niente da fare in ${F.pathOf(folders, id)}.` : g.done.length ? 'Tutto fatto.' : 'Ancora nessun todo.'),
      el('p', '', 'Tocca Aggiungi per scrivere il prossimo. Puoi dargli una scadenza e tenerlo tra le notifiche.'));
    list.append(e);
  }
  if (g.done.length) {
    const d = el('details', 'done');
    d.open = showDone;
    d.ontoggle = () => { showDone = d.open; };
    const ul = el('ul');
    ul.append(...g.done.map(row));
    const clear = el('button', 'text', 'Elimina i completati');
    clear.type = 'button';
    clear.onclick = () => clearDone(g.done);
    d.append(el('summary', '', `Completate (${g.done.length})`), ul, clear);
    list.append(d);
  }
  return open;
}

// Prima riga: i dossier. Seconda, solo dentro un dossier che ne ha: i suoi subdossier.
function renderFilter() {
  const cur = folders.find((f) => f.id === filter);
  const top = cur?.parent ?? cur?.id ?? null;
  const count = (id) => F.inFolder(todos, folders, id).filter((t) => !t.done && !t.proposed).length;
  const chip = (label, id, on) => {
    const b = el('button', 'chip', label);
    b.type = 'button';
    b.setAttribute('aria-pressed', on);
    const n = count(id);
    if (n) b.append(el('span', 'n', n));
    b.onclick = () => { filter = id; render(); };
    return b;
  };
  const tree = F.tree(folders), subs = top ? tree.filter((f) => f.parent === top) : [];
  fill($('dossiers'), folders.length
    ? [chip('Tutti', null, !filter), ...tree.filter((f) => !f.parent).map((f) => chip(f.name, f.id, f.id === top))] : []);
  fill($('subs'), subs.length ? [chip('Tutto il dossier', top, filter === top), ...subs.map((f) => chip(f.name, f.id, f.id === filter))] : []);
}
// Conserva lo scorrimento laterale quando l'elenco si ridisegna.
function fill(node, children) {
  const x = node.scrollLeft;
  node.replaceChildren(...children);
  node.hidden = !children.length;
  node.scrollLeft = x;
}

async function renderNotice() {
  const wants = todos.some((t) => !t.done && (t.pinned || t.due > Date.now()));
  $('notice').hidden = !wants || (await allowed());
}

const byId = (id) => todos.find((t) => t.id === id);
function toggleDone(id) {
  const t = byId(id);
  if (!t) return;
  if (t.done) return save({ ...t, done: false, doneAt: null });
  save(M.applyAction(t, 'done'));
  toast('Completato', () => save(t));
}
async function togglePin(id) {
  const t = byId(id);
  if (!t) return;
  const on = !t.pinned;
  const ok = !on || (await ensurePermission());
  save({ ...t, pinned: on });
  toast(!on ? 'Tolto dalle notifiche' : ok ? 'Ora è tra le notifiche' : 'Attiva le notifiche per vederlo lì');
}
function clearDone(list) {
  list.forEach(remove);
  toast('Completati eliminati', () => list.forEach((t) => save(t)));
}

let toastTimer;
function toast(text, undo) {
  $('toast-text').textContent = text;
  $('undo').hidden = !undo;
  $('undo').onclick = () => { $('toast').hidden = true; undo(); };
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, undo ? 6000 : 3000);
}

/* ---------- scheda nuovo / modifica ---------- */
const sheet = $('sheet');
let steps = [], stepKind = null; // percorso della scheda aperta
let shots = [], fresh = [], adding = Promise.resolve(), busy = false; // immagini della scheda aperta
let atts = [], freshFiles = []; // file della scheda aperta; freshFiles: { meta, blob } non ancora salvati
function openSheet(t = null) {
  editing = t;
  $('sheet-title').textContent = t?.proposed ? 'Conferma todo' : t ? 'Modifica todo' : 'Nuovo todo';
  $('save').textContent = t?.proposed ? 'Conferma' : 'Salva';
  $('delete').textContent = t?.proposed ? 'Scarta' : 'Elimina';
  $('mail').hidden = !t?.mail;
  $('mail').open = !!t?.proposed;
  if (t?.mail) {
    $('mail-from').textContent = t.mail.from ? `Email da ${t.mail.from}` : 'Testo condiviso';
    $('mail-text').textContent = t.mail.text || 'Nessun testo.';
    $('mail-link').hidden = !t.mail.link;
    if (t.mail.link) $('mail-link').href = t.mail.link;
  }
  $('f-title').value = t?.title ?? '';
  $('f-pin').checked = t?.pinned ?? false;
  $('delete').hidden = !t;
  setDue(t?.due ?? null);
  renderFolderSelect(t ? t.folder : shownFolder());
  steps = [...(t?.steps ?? [])];
  $('path').hidden = !t || !!t.proposed;
  askStep(null);
  renderSteps();
  shots = [...(t?.images ?? [])];
  fresh = [];
  atts = t ? filesOf(t) : [];
  freshFiles = [];
  sheetError('');
  renderShots();
  renderAtts();
  sheet.showModal();
  resetWheels(); // una rotella nascosta non può scorrere
  if (t) $('sheet-title').focus(); else $('f-title').focus();
}
function renderSteps() {
  const end = (cls, name, at, text) => {
    const li = el('li', cls), body = el('div');
    body.append(el('b', '', name));
    if (text) body.append(el('span', '', text));
    if (at) body.append(el('time', '', M.fmtDue(at)));
    li.append(body);
    return li;
  };
  const start = end('start', 'Inizio', editing?.createdAt, steps.find((s) => s.kind === 'goal')?.from);
  const finish = editing?.done ? end('finish', 'Concluso', editing.doneAt) : end('finish todo', 'Da concludere');
  $('steps').replaceChildren(start, ...steps.map((s) => {
    const li = el('li', s.kind);
    const body = el('div');
    body.append(el('b', '', s.next ? 'Nuovo obiettivo' : s.kind === 'goal' ? 'Scopo cambiato' : 'Tappa raggiunta'), el('span', '', s.text));
    if (s.from && !s.next) body.append(el('span', 'was', `Prima: ${s.from}`));
    body.append(el('time', '', M.fmtDue(s.at)));
    const x = el('button', 'drop');
    x.type = 'button';
    x.setAttribute('aria-label', `Togli dal percorso: ${s.text}`);
    x.append(icon('close'));
    x.onclick = () => { steps = steps.filter((o) => o.id !== s.id); renderSteps(); if (stepKind === 'next') askStep(null); };
    li.append(body, x);
    return li;
  }), finish);
}
const STEP_LABELS = { step: 'Cosa hai raggiunto?', goal: 'Qual è il nuovo scopo?', next: 'Qual è il nuovo obiettivo principale?' };
function askStep(kind) {
  stepKind = kind;
  $('step-form').hidden = !kind;
  $('step-choices').hidden = !!kind;
  $('f-step').value = '';
  $('step-error').hidden = true;
  if (!kind) return;
  $('step-label').textContent = STEP_LABELS[kind];
  $('f-step').placeholder = kind === 'step' ? currentGoal() : '';
  $('f-step').focus();
}
const currentGoal = () => $('f-title').value.trim().replace(/\s+/g, ' ');
$('f-title').oninput = () => { if (stepKind === 'step') $('f-step').placeholder = currentGoal(); };
// Lo scopo nuovo diventa il titolo; quello vecchio resta nel percorso.
// Tappa lasciata vuota: è raggiunto l'obiettivo attuale, quindi ne serve uno nuovo ('next').
function commitStep() {
  const text = $('f-step').value.trim(), goal = currentGoal();
  if (!stepKind) return;
  if (stepKind === 'step') {
    steps = M.addStep(steps, 'step', text || goal);
    renderSteps();
    return askStep(text || !goal ? null : 'next');
  }
  if (stepKind === 'next' && !text) {
    $('step-error').hidden = false;
    return $('f-step').focus();
  }
  if (text) {
    steps = M.addStep(steps, 'goal', text, goal, Date.now(), stepKind === 'next');
    $('f-title').value = text;
    renderSteps();
  }
  askStep(null);
}
$('new-step').onclick = () => askStep('step');
$('new-goal').onclick = () => askStep('goal');
$('add-step').onclick = commitStep;
$('cancel-step').onclick = () => {
  if (stepKind === 'next') { steps = steps.slice(0, -1); renderSteps(); } // senza un nuovo obiettivo la tappa non vale
  askStep(null);
};
$('f-step').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); commitStep(); } };

function sheetError(text) {
  $('error').textContent = text;
  $('error').hidden = !text;
}
function renderShots() {
  $('shots').replaceChildren(...shots.map((id, i) => {
    const w = el('div', 'edit-shot');
    const open = shot(id, `Apri immagine ${i + 1}`);
    open.onclick = () => openViewer(shots, i);
    const x = el('button', 'remove');
    x.type = 'button';
    x.setAttribute('aria-label', `Togli immagine ${i + 1}`);
    x.append(icon('close'));
    x.onclick = () => { shots = shots.filter((s) => s !== id); renderShots(); };
    w.append(open, x);
    return w;
  }));
}
function addFiles(files) {
  const list = [...files].filter((f) => !f.type || f.type.startsWith('image/'));
  if (!list.length) return;
  const forSheet = fresh;
  sheetError('');
  adding = adding.then(async () => {
    for (const f of list) {
      try {
        const i = await img.fromFile(f);
        if (forSheet !== fresh) return; // scheda chiusa nel frattempo
        img.remember(i);
        fresh.push(i);
        shots.push(i.id);
        renderShots();
      } catch (e) {
        console.warn(e);
        sheetError('Non riesco ad aprire questa immagine. Prova con un’altra.');
      }
    }
  });
}
function renderAtts() {
  $('atts').replaceChildren(...atts.map((f) => {
    const li = el('li', 'file');
    li.append(fileMain(f, [A.fmtSize(f.size)]), iconButton('close', `Togli dal todo: ${f.name}`, () => { atts = atts.filter((x) => x.id !== f.id); renderAtts(); }));
    return li;
  }));
  const gone = editing && filesOf(editing).some((f) => !atts.some((x) => x.id === f.id));
  const where = $('f-folder').value ? 'nella sezione File del dossier' : 'nella sezione Dossier, alla voce "Senza dossier",';
  $('att-note').hidden = !atts.length && !gone;
  $('att-note').textContent = gone ? `Il file tolto resta ${where}. Da lì puoi eliminarlo.`
    : `I file restano ${where} anche quando il todo è concluso o eliminato.`;
}
$('f-folder').addEventListener('change', renderAtts);
$('add-file').onclick = () => $('f-any').click();
$('f-any').onchange = () => {
  const list = [...$('f-any').files], mine = freshFiles;
  $('f-any').value = '';
  sheetError('');
  adding = adding.then(async () => {
    for (const file of list) {
      try {
        const n = await A.fromFile(file);
        if (mine !== freshFiles) return; // scheda chiusa nel frattempo
        freshFiles.push(n);
        atts.push(n.meta);
        renderAtts();
      } catch (e) {
        console.warn(e);
        sheetError(e instanceof RangeError ? `"${A.cleanName(file.name)}" è troppo grande: il massimo è 50 MB.` : 'Non riesco a leggere questo file. Prova con un altro.');
      }
    }
  });
};
$('add-shot').onclick = () => $('f-file').click();
$('f-file').onchange = () => { addFiles($('f-file').files); $('f-file').value = ''; };
sheet.addEventListener('paste', (e) => {
  if ([...e.clipboardData.files].some((f) => f.type.startsWith('image/'))) {
    e.preventDefault();
    addFiles(e.clipboardData.files);
  }
});

/* ---------- dossier ---------- */
const dossierDialog = $('folders');
function options(select, first, list, label, value) {
  select.replaceChildren(new Option(first, ''), ...list.map((f) => new Option(label(f), f.id)));
  select.value = list.some((f) => f.id === value) ? value : '';
}
const renderFolderSelect = (value) =>
  options($('f-folder'), 'Nessuno', F.tree(folders), (f) => F.pathOf(folders, f.id), value);

function openFolders() {
  $('folder-name').value = '';
  folderError('');
  const cur = folders.find((f) => f.id === (sheet.open ? $('f-folder').value : shownFolder()));
  renderFolders(cur?.parent ?? cur?.id);
  dossierDialog.showModal();
  if (!folders.length || sheet.open) $('folder-name').focus(); else $('folders-title').focus();
}
function folderError(text) {
  $('folder-error').textContent = text;
  $('folder-error').hidden = !text;
}
function renderFolders(parent = $('folder-parent').value) {
  options($('folder-parent'), 'Nessuno, è un dossier principale', F.tree(folders).filter((f) => !f.parent), (f) => f.name, parent);
  $('folder-list').replaceChildren(...F.tree(folders).map((f) => {
    const li = el('li', f.parent ? 'sub' : '');
    const name = el('input');
    name.type = 'text';
    name.maxLength = 60;
    name.value = f.name;
    name.setAttribute('aria-label', `Nome del ${f.parent ? 'subdossier' : 'dossier'} ${f.name}`);
    name.onkeydown = (e) => { if (e.key === 'Enter') name.blur(); };
    name.onchange = () => {
      const v = name.value.trim();
      if (!v || F.same(folders, v, f.parent, f.id)) {
        name.value = f.name;
        return folderError(v ? `Esiste già "${v}".` : 'Il nome non può essere vuoto.');
      }
      folderError('');
      saveFolder({ ...f, name: v });
    };
    const del = el('button', 'text danger', 'Elimina');
    del.type = 'button';
    del.setAttribute('aria-label', `Elimina ${f.name}`);
    del.onclick = () => {
      if (!del.classList.contains('sure')) {
        del.classList.add('sure');
        del.textContent = 'Elimina davvero';
        del.removeAttribute('aria-label');
        return folderError(`Eliminando "${f.name}"${f.parent ? '' : ' e i suoi subdossier'} todo e file restano, ${f.parent ? 'nel dossier principale' : 'senza dossier'}.`);
      }
      folderError('');
      const ids = F.family(folders, f.id);
      serial(async () => { await db.delFolders(ids, f.parent); await load(); foldersChanged(); });
    };
    li.append(name, del);
    return li;
  }));
}
function foldersChanged(select) {
  render();
  renderFolders();
  if (sheet.open) {
    renderFolderSelect(select ?? $('f-folder').value);
    renderAtts();
  }
}
const saveFolder = (f, select) => serial(async () => {
  await db.putFolder(f);
  folders = [...folders.filter((x) => x.id !== f.id), f];
  foldersChanged(select);
});
$('new-folder').onclick = () => openFolders();
$('folder-form').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('folder-name').value.trim(), parent = $('folder-parent').value || null;
  if (!name) return $('folder-name').focus();
  if (F.same(folders, name, parent)) return folderError(`Esiste già "${name}".`);
  folderError('');
  $('folder-name').value = '';
  const f = { id: crypto.randomUUID(), name, parent };
  await saveFolder(f, f.id);
  if (sheet.open) dossierDialog.close(); // creato dal todo: è già scelto, si torna lì
};
$('close-folders').onclick = () => dossierDialog.close();
dossierDialog.onclick = (e) => { if (e.target === dossierDialog) dossierDialog.close(); };

/* ---------- immagine a tutto schermo ---------- */
const viewer = $('viewer');
let urls = [];
async function openViewer(ids, index) {
  const all = await Promise.all(ids.map((id) => fresh.find((f) => f.id === id) ?? db.image(id)));
  const found = all.filter(Boolean);
  showImages(found.map((i) => i.full), Math.max(0, found.indexOf(all[index])));
}
function showImages(blobs, index) {
  if (!blobs.length || viewer.open) return;
  urls = blobs.map((b) => URL.createObjectURL(b));
  $('slides').replaceChildren(...urls.map((u, n) => {
    const i = el('img');
    i.src = u;
    i.alt = `Immagine ${n + 1} di ${urls.length}`;
    return i;
  }));
  viewer.showModal();
  $('slides').children[index].scrollIntoView();
}
viewer.onclose = () => { $('slides').replaceChildren(); urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; };
$('close-viewer').onclick = () => viewer.close();

// Rotelle "Tra n unità". Il numero 0 ("–") vuol dire che non si usano.
const wNum = wheel($('w-num'), ['–', ...Array.from({ length: 60 }, (_, i) => i + 1)], onWheel);
const wUnit = wheel($('w-unit'), M.UNITS.map((u) => u[1]), onWheel);
const DAYS = 2;
function onWheel() {
  wUnit.relabel(M.UNITS.map((u) => u[wNum.value === 1 ? 0 : 1]));
  fillDue(wNum.value ? M.dueIn(wNum.value, wUnit.value) : wheelUsed ? null : M.parseDue($('f-date').value, $('f-time').value));
  wheelUsed = wNum.value > 0;
}
let wheelUsed = false;
function resetWheels() {
  wheelUsed = false;
  wNum.set(0);
  wUnit.set(DAYS);
  wUnit.relabel(M.UNITS.map((u) => u[1]));
}
function setDue(ms) {
  resetWheels();
  fillDue(ms);
}
function fillDue(ms) {
  $('f-date').value = ms ? M.toDateInput(ms) : '';
  $('f-time').value = ms ? M.toTimeInput(ms) : '';
  dueHint();
}
// Con le rotelle conta da adesso, cioè da quando si salva.
const readDue = () => wNum.value ? M.dueIn(wNum.value, wUnit.value) : M.parseDue($('f-date').value, $('f-time').value);
function dueHint() {
  const due = readDue();
  $('clear-due').hidden = due == null;
  $('hint').textContent = due == null ? ''
    : due <= Date.now() ? 'Quest’ora è già passata: non arriverà nessun avviso.'
    : isNative ? `Avviso ${M.fmtDue(due)}.`
    : `Avviso ${M.fmtDue(due)}, solo se l’app è aperta. Con l’app Android arriva sempre.`;
}
$('f-date').oninput = $('f-time').oninput = () => { resetWheels(); dueHint(); };
$('clear-due').onclick = () => setDue(null);
$('add').onclick = () => {
  openSheet();
  if (view !== 'calendario') return;
  // Dal calendario la scadenza è il giorno scelto: alle 9, o alla prossima ora se le 9 sono passate.
  const now = Date.now(), nine = M.parseDue(M.toDateInput(selectedDay()), '09:00');
  if (nine > now) fillDue(nine);
  else if (selectedDay() === M.dayStart(now)) fillDue(Math.ceil((now + M.MIN) / M.HOUR) * M.HOUR);
};
$('cancel').onclick = () => sheet.close();
sheet.onclick = (e) => { if (e.target === sheet) sheet.close(); };
$('f-title').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('form').requestSubmit(); }
};
$('form').onsubmit = async (e) => {
  e.preventDefault();
  commitStep(); // anche se si preme Salva senza "Aggiungi"
  if (stepKind) return; // manca il nuovo obiettivo
  const title = $('f-title').value.trim();
  if (!title) { $('f-title').focus(); return; }
  if (busy) return;
  busy = true;
  try {
    await adding;
    const due = readDue(), pinned = $('f-pin').checked, folder = $('f-folder').value || null;
    const extra = fresh.filter((i) => shots.includes(i.id)), images = [...shots];
    if (pinned || due > Date.now()) await ensurePermission();
    // Rileggo lo stato attuale: nel frattempo una notifica può averlo cambiato.
    const cur = editing && (byId(editing.id) ?? editing);
    const moved = cur && cur.due !== due;
    const t = cur
      ? { ...(cur.proposed ? confirmed(cur) : cur), title, due, pinned, images, steps, folder, ...(moved && { snooze: null, notified: null }) }
      : { ...M.newTodo({ title, due, pinned }), images, folder };
    const added = freshFiles.filter((n) => atts.some((f) => f.id === n.meta.id));
    const metas = [...added.map((n) => ({ ...left(n.meta, t), todo: t.id })),
      ...filesOf(t).filter((f) => !atts.some((x) => x.id === f.id)).map((f) => ({ ...left(f, t), todo: null }))];
    if (await save(t, extra, metas, added.map((n) => ({ id: n.meta.id, blob: n.blob })))) sheet.close();
    else sheetError('Non salvato: forse lo spazio sul telefono è finito. Togli un allegato e riprova.');
  } finally { busy = false; }
};
sheet.onclose = () => { fresh = []; freshFiles = []; };
$('delete').onclick = () => {
  const t = byId(editing.id) ?? editing;
  sheet.close();
  remove(t);
  toast(t.proposed ? 'Scartato' : 'Eliminato', () => save(t));
};
$('enable').onclick = async () => {
  if (await ensurePermission()) serial(syncAll);
  else toast('Attivale nelle impostazioni del telefono, alla voce Notifiche.');
};

/* ---------- avvio ---------- */
const onAction = (id, action) => serial(async () => {
  const t = id && (await db.get(id));
  if (!t) return;
  const next = M.applyAction(t, action);
  if (next !== t) {
    await db.put(next);
    todos = [...todos.filter((x) => x.id !== id), next];
    render();
    await native.sync(next, todos);
    if (action === 'done') toast('Completato', () => save(t));
    if (action === 'snooze') toast('Te lo ricordo tra 10 minuti');
  } else {
    // Android toglie la notifica quando la tocchi: se è fissata va rimessa.
    await native.reconcile(todos);
    filter = null;
    setView('todo');
    render();
    document.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'center' });
  }
});

async function start() {
  await db.cleanImages().catch(console.warn);
  await db.cleanFiles().catch(console.warn);
  if (isNative) A.cleanCache().catch(console.warn);
  await takeInbox().catch(console.warn);
  await load();
  render();
  navigator.storage?.persist?.();
  if (isNative) {
    await native.init(onAction);
    App.addListener('resume', reload);
    App.addListener('backButton', () =>
      (viewer.open ? viewer.close() : dossierDialog.open ? dossierDialog.close() : sheet.open ? sheet.close() : view === 'dossier' && inside ? $('d-back').click() : view !== 'todo' ? setView('todo') : App.minimizeApp()));
  } else {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reload(); });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', reload);
      // Nuova versione scaricata: la mostro subito, se non si sta scrivendo.
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.addEventListener('controllerchange', () => { if (!sheet.open && !dossierDialog.open) location.reload(); });
      }
      await navigator.serviceWorker.register('sw.js');
      reg = await navigator.serviceWorker.ready;
    }
    setInterval(() => serial(checkDue), 5000);
  }
  serial(syncAll);
  setInterval(render, 30000);
}
start().catch((e) => { console.error(e); toast('Non riesco ad aprire i dati salvati.'); });
