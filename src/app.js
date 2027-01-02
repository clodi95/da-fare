import { Capacitor, SystemBars, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import * as M from './model.js';
import * as db from './db.js';
import * as web from './notify-web.js';
import * as native from './notify-native.js';
import * as img from './images.js';
import { renderCalendar, selectedDay, goToday } from './calendar.js';
import * as A from './files.js';
import * as P from './people.js';
import * as S from './cloud.js';
import * as X from './seaindex.js';
import * as Q from './search.js';
import * as K from './peek.js';
import * as D from './device.js';
import * as C from './colors.js';
import * as B from './backup.js';
import * as F from './folders.js';
import { wheel } from './wheel.js';
import { fromShare, sourceOf } from './mail.js';
import * as N from './arrivals.js';
import * as R from './bulk.js';
import * as O from './origin.js';
import { APKS, LIST, outdated, published } from './apk.js';
import { droppable } from './drop.js';
import { exifIn, shotText, sizeIn } from './exif.js';
import { zoomable } from './zoom.js';
import * as E from './embed.js';
import * as W from './note.js';
import * as Y from './sync.js';
import * as J from './queue.js';
import * as PDF from './pdfedit.js';
import * as IMG from './imgedit.js';
import { decode } from './text.js';
import * as T from './tags.js';
import { nearest, resizable, sizeOf } from './pinch.js';

const isNative = Capacitor.isNativePlatform();
const $ = (id) => document.getElementById(id);
let folders = [], filter = null; // filter: id del dossier mostrato, null = tutti
let arrivals = [], reading = null; // notifiche delle altre app, e stato della lettura (solo Android)
let people = [], area = 'rel'; // rubrica; nella sezione Relazioni si mostra 'rel' o 'people'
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
    if (arrivals.some((a) => a.id === t.id) || past.items.some((a) => a.id === t.id && a.outcome !== 'todo')) await dropArrivals([t.id], 'todo');
    todos = [...todos.filter((x) => x.id !== t.id), t];
    render();
    await syncOne(t);
  });
  return saved;
};
const putFiles = (list) => { files = [...files.filter((f) => !list.some((n) => n.id === f.id)), ...list]; };
const attached = (t) => files.filter((f) => f.todo === t.id);
const filesOf = (t) => attached(t).filter((f) => !f.shot); // le immagini il todo le mostra a parte
// I file restano nel dossier e ricordano da quale todo vengono.
const left = (f, t) => ({ ...f, folder: f.moved ? f.folder : t.folder ?? null, title: t.title });
const remove = (t) => serial(async () => {
  const kept = attached(t).map((f) => left(f, t));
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
    const at = M.lastNudge(t);
    if (at == null || at <= (t.nudge.notified ?? 0)) continue;
    const next = { ...t, nudge: { ...t.nudge, notified: at } };
    await db.put(next);
    todos = todos.map((x) => (x.id === t.id ? next : x));
    await web.showNudge(reg, next);
  }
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
const colorOf = (id) => C.colorOf(folders, id);
const tint = (node, id) => { const c = colorOf(id); node.classList.toggle('tinted', !!c); if (c) node.style.setProperty('--c', c); return node; };
async function putFolders(list) {
  for (const f of list) await db.putFolder(f);
  folders = folders.map((f) => list.find((x) => x.id === f.id) ?? f);
}
const colorFolders = () => putFolders(C.missing(folders));
async function load() {
  [todos, folders, files, people] = await Promise.all([db.all(), db.folders(), db.files(), db.people()]);
  files = files.filter((f) => !f.gone);
  asked.clear();
  await colorFolders();
  // Le immagini aggiunte prima della 1.13, o riprese da una copia, non sono ancora tra i file.
  const have = new Set(files.map((f) => f.id));
  for (const t of todos) for (const id of t.images ?? []) {
    if (have.has(id)) continue;
    const i = await db.image(id);
    if (!i) continue;
    const f = { ...left(A.ofImage(i, t.createdAt), t), todo: t.id };
    await db.putFile(f);
    files.push(f);
    have.add(id);
  }
  if (filter && !folders.some((f) => f.id === filter)) filter = null;
  if (inside && inside !== F.NONE && !folders.some((f) => f.id === inside)) inside = null;
}
const reload = () => serial(async () => { checkedFor = null; followed = false; await takeInbox(); await load(); await takeArrivals(); render(); await syncAll(); });

async function ensurePermission() {
  if (await allowed()) return true;
  let res = 'denied';
  leaving();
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
  if (sourceOf(t.mail)) main.append(el('span', 'due', sourceOf(t.mail)));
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
  const li = tint(el('li', `row${t.done ? ' is-done' : ''}`), t.folder);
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
  if (t.repeat && !t.done) {
    const c = el('span', 'due clip'), last = t.steps?.findLast((s) => s.kind === 'done');
    c.append(icon('repeat'), M.fmtRepeat(t.repeat) + (last ? ` · fatto ${M.fmtDue(last.at)}` : ''));
    main.append(c);
  }
  if (t.snooze > Date.now()) main.append(el('span', 'due', `Rimandato alle ${M.fmtTime(t.snooze)}`));
  const nudgeAt = M.nextNudge(t);
  if (nudgeAt) main.append(el('span', 'due', `Notifica ${M.fmtDue(nudgeAt)}${t.nudge.repeat ? `, poi ${M.fmtRepeat(t.nudge.repeat).toLowerCase()}` : ''}`));
  if (sourceOf(t.mail) && !t.done) main.append(el('span', 'due', sourceOf(t.mail)));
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

const VIEWS = { todo: 'Da fare', dossier: 'Relazioni', calendario: 'Calendario', impostazioni: 'Impostazioni', arrivi: 'In arrivo' };
let view = 'todo';
let inside = null, part = 'todo'; // sezione Dossier: il dossier aperto e la parte mostrata, 'todo' o 'file'
const shownFolder = () => (view === 'todo' ? filter : view === 'dossier' && inside !== F.NONE ? inside : null);
function setView(v) {
  if (v === 'dossier') { inside = null; area = 'rel'; }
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
    if (b.dataset.view === (view === 'arrivi' ? 'todo' : view)) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  $('heading').textContent = VIEWS[view];
  $('heading').classList.remove('tinted');
  $('subtitle').hidden = view !== 'todo';
  $('add').hidden = view === 'impostazioni' || view === 'arrivi' || (view === 'dossier' && (area === 'people' ? false : !inside || inside === F.NONE || part === 'file'));
  $('list').replaceChildren();
  $('calendar').replaceChildren();
  $('a-list').replaceChildren();
  if (marks && (view !== 'dossier' || part !== 'file' || inside !== marksIn)) marks = null;
  renderMarks();
  if (view === 'arrivi') renderArrivals();
  if (view === 'todo') renderList();
  if (view === 'dossier') renderDossiers();
  if (view === 'calendario') renderCalendar($('calendar'), todos, { el, icon, row, colorOf, refresh: render });
  if (view === 'impostazioni') renderSettings();
  watchLinks();
}

/* ---------- sezione Dossier ---------- */
let cameFrom = null, allSubs = null; // relazione da cui si è aperta la sottorelazione mostrata; relazione di cui si vedono tutte le sottorelazioni
// La riga di una relazione, nell'elenco o dentro quella principale.
const folderItem = (f) => {
  const li = el('li', f.parent && !inside ? 'sub' : ''), b = el('button', 'open-folder');
  b.type = 'button';
  const open = f.id === F.NONE ? 0 : F.inFolder(todos, folders, f.id).filter((t) => !t.done && !t.proposed).length;
  const n = F.filesIn(files, todos, folders, f.id).length;
  const who = personOf(f);
  const title = tint(el('span', 'title', f.name), f.id), cover = coverOf(f);
  if (cover) b.append(Object.assign(el('img', 'face cover'), { alt: '', src: coverUrl(cover, 'thumb') }));
  b.append(title);
  if (who) b.append(el('span', 'due', `Con ${who.name}`));
  b.append(el('span', 'due', [open && `${open} da fare`, n && `${n} file`].filter(Boolean).join(' · ') || 'Niente da fare'));
  b.append(icon('right'));
  b.onclick = () => { part = f.id === F.NONE ? 'file' : inside ? part : 'todo'; cameFrom = inside; inside = f.id; render(); scrollTo(0, 0); };
  li.append(b);
  return li;
};
function renderDossiers() {
  $('dossier-all').hidden = !!inside;
  for (const a of ['rel', 'people']) {
    $(`a-${a}`).setAttribute('aria-pressed', a === area);
    $(`area-${a}`).hidden = a !== area;
  }
  $('people-list').replaceChildren();
  $('dossier-one').hidden = !inside;
  if (!inside) endCheck();
  $('d-list').replaceChildren();
  followPhotos();
  if (inside) return renderDossier();
  if (area === 'people') return renderPeople();
  const tree = F.tree(folders);
  $('dossier-tree').replaceChildren(...tree.filter((f) => !f.parent).map((f) => {
    const ul = el('ul');
    ul.append(folderItem(f), ...tree.filter((s) => s.parent === f.id).map(folderItem));
    return ul;
  }));
  // I file dei todo senza dossier non devono perdersi.
  if (F.filesIn(files, todos, folders, F.NONE).length) {
    const ul = el('ul');
    ul.append(folderItem({ id: F.NONE, name: 'Senza relazione' }));
    $('dossier-tree').append(ul);
  }
  $('no-dossier').hidden = folders.length > 0;
  $('manage-folders').textContent = folders.length ? 'Crea o modifica relazioni' : 'Crea relazione';
}
$('manage-folders').onclick = () => openFolders();

function renderDossier() {
  const list = F.filesIn(files, todos, folders, inside), none = inside === F.NONE;
  $('heading').textContent = none ? 'Senza relazione' : F.pathOf(folders, inside);
  $('d-parts').hidden = none;
  const who = none ? null : personOf(folders.find((f) => f.id === inside));
  $('d-person').hidden = none;
  tint($('heading'), none ? null : inside);
  const top = !none && folders.find((f) => f.id === inside && !f.parent);
  $('d-color').hidden = !top;
  $('d-color').onclick = () => openColors(inside);
  const rel = none ? null : folders.find((f) => f.id === inside), cover = coverOf(rel);
  $('d-cover').hidden = none;
  $('d-cover').onclick = () => openCover(rel);
  $('d-banner').hidden = !cover;
  if (cover && $('d-banner-img').src !== coverUrl(cover, 'full')) $('d-banner-img').src = coverUrl(cover, 'full');
  $('d-banner').onclick = () => showImages([cover.full], 0);
  $('d-person').textContent = who ? `Persona: ${who.name}` : 'Persona: Nessuno';
  $('d-person').onclick = () => (who ? openPerson(who) : assign(folders.find((f) => f.id === inside)));
  const open = none ? 0 : F.inFolder(todos, folders, inside).filter((t) => !t.done && !t.proposed).length;
  $('p-todo').textContent = open ? `Todo (${open})` : 'Todo';
  $('p-file').textContent = list.length ? `File (${list.length})` : 'File';
  for (const p of ['todo', 'file']) $(`p-${p}`).setAttribute('aria-pressed', p === part);
  if (cwdIn !== inside || !dirsOf(inside).some((d) => d.id === cwd)) cwd = null;
  if (cwdIn !== inside) sift.clear();
  cwdIn = inside;
  renderSift(list, part === 'file' || none);
  renderSubs(top);
  renderDir();
  renderLink();
  $('d-person').parentNode.hidden = part === 'file' && !!cwd; // dentro una cartella si parla di quella
  if (checkedFor !== inside) checkOriginals();
  renderCheck(list);
  $('d-add').hidden = (part !== 'file' && !none) || !!marks;
  $('d-mkdir').hidden = none;
  const here = shownFiles(), inner = sift.size ? [] : F.dirsIn(dirsOf(inside), cwd);
  $('d-mark').hidden = !list.length;
  if (part === 'todo') return todoSections($('d-list'), inside);
  if (here.length || inner.length) {
    const ul = el('ul');
    ul.append(...inner.map((d) => dirRow(d, list)), ...here.map(fileRow));
    if (here.some((f) => K.kindOf(f) === 'pdf')) K.warm();
    $('d-list').append(ul);
  } else {
    const e = el('div', 'empty');
    if (cwd) e.append(el('p', 'big', 'Questa cartella è vuota.'), el('p', '', 'Aggiungi un file da qui, oppure seleziona quelli che hai già e tocca Sposta.'));
    else e.append(el('p', 'big', 'Ancora nessun file.'), el('p', '', 'Aggiungili da qui, oppure da un todo di questa relazione. Restano anche quando il todo è concluso o eliminato.'));
    $('d-list').append(e);
  }
}
// Le sottorelazioni, in cima alla pagina di quella principale. Se sono tante se ne vedono 4, per non spingere giù todo e file.
function renderSubs(top) {
  const subs = top && !marks && !(part === 'file' && cwd) ? F.tree(folders).filter((f) => f.parent === top.id) : [], all = allSubs === inside || subs.length <= 5;
  $('d-newsub').hidden = !top;
  $('d-subs').hidden = !subs.length;
  $('d-subs-list').replaceChildren(...(all ? subs : subs.slice(0, 4)).map(folderItem));
  $('d-subs-all').hidden = all;
  $('d-subs-all').textContent = `Mostra tutte (${subs.length})`;
  const up_ = upFrom();
  $('d-back-text').textContent = up_ ? up_.name : 'Tutte le relazioni';
}
$('d-subs-all').onclick = () => { const n = $('d-subs-list').children.length; allSubs = inside; render(); $('d-subs-list').children[n].firstChild.focus(); };
const upFrom = () => folders.find((f) => f.id === cameFrom && f.id === folders.find((x) => x.id === inside)?.parent);
$('d-newsub').onclick = () => {
  const up_ = folders.find((f) => f.id === inside);
  askName({ title: 'Nuova sottorelazione', label: `Nome, in ${up_.name}`, value: '', go: 'Crea', run: (name) => {
    if (F.same(folders, name, up_.id)) return `In ${up_.name} c’è già "${name}".`;
    allSubs = up_.id; // così si vede subito, anche se sono tante
    saveFolder({ id: crypto.randomUUID(), name, parent: up_.id, person: null });
    toast(`Creata la sottorelazione "${name}"`);
  } });
};
/* Cartelle dei file: esistono solo nell'app, senza legami con quelle degli originali (vedi folders.js). */
let cwd = null, cwdIn = null; // cartella aperta, e in quale relazione
const dirsOf = (rel) => folders.find((f) => f.id === rel)?.dirs ?? [];
const fileDir = (f) => (F.placeOf(f, todos) === inside ? F.dirOf(f, folders, todos) : null); // i file delle sottorelazioni si vedono in cima
const shownFiles = () => {
  const list = markable().filter((f) => (sift.size ? [...sift].every((t) => T.has(f.tags, t)) : fileDir(f) === cwd)), by = $('d-sort').value; // un tag si cerca in tutte le cartelle
  const name = (a, b) => a.name.localeCompare(b.name, 'it', { numeric: true, sensitivity: 'base' });
  return by === 'name' ? list.sort(name) : by === 'size' ? list.sort((a, b) => b.size - a.size) : by === 'tag' ? list.sort(T.byTag((f) => f.tags, name)) : list;
};
// Filtro per tag e ordine dei file della relazione.
const sift = new Set();
$('d-sort').value = localStorage.getItem('ordine-file') ?? '';
if ($('d-sort').selectedIndex < 0) $('d-sort').value = '';
$('d-sort').onchange = () => { localStorage.setItem('ordine-file', $('d-sort').value); render(); };
function renderSift(list, files_on) {
  const all = T.union(list.map((f) => f.tags));
  for (const t of sift) if (!T.has(all, t)) sift.delete(t);
  $('d-sift').hidden = !files_on || list.length < 2;
  const was = $('d-tags').contains(document.activeElement) ? document.activeElement.textContent : null, left_ = $('d-tags').scrollLeft;
  $('d-tags').replaceChildren(...all.map((t) => {
    const b = el('button', 'tag-pick', `#${t}`);
    b.type = 'button';
    tintTag(b, t);
    b.setAttribute('aria-pressed', sift.has(t));
    b.onclick = () => { if (sift.has(t)) sift.delete(t); else sift.add(t); render(); };
    return b;
  }));
  $('d-tags').scrollLeft = left_;
  if (was) [...$('d-tags').children].find((b) => b.textContent === was)?.focus({ preventScroll: true });
}
const whereText = (rel, dir) => [rel ? F.pathOf(folders, rel) : 'Senza relazione', ...F.dirPath(dirsOf(rel), dir)].join(' / ');
const openDir = (id) => { cwd = id; render(); scrollTo(0, 0); };
const changeDirs = (rel, edit) => serial(async () => {
  const f = folders.find((x) => x.id === rel);
  if (!f) return;
  const next = { ...f, dirs: edit(f.dirs ?? []) };
  await db.putFolder(next);
  folders = folders.map((x) => (x.id === rel ? next : x));
  render();
});
// Rimette le cartelle com'erano, senza toccare quelle nate nel frattempo.
const restoreDirs = (rel, was) => changeDirs(rel, (now) => [...now.map((d) => { const w = was.find((x) => x.id === d.id); return w ? { ...w, ...(d.link && { link: d.link }) } : d; }), ...was.filter((w) => !now.some((d) => d.id === w.id))]);
function dirRow(d, list) {
  const li = el('li', 'dir'), b = el('button', 'open-dir'), t = el('span', 'file-text'), mark = el('span', 'ext'), ids = F.dirsUnder(dirsOf(inside), d.id), mine = list.filter((f) => ids.has(fileDir(f)));
  const news = mine.filter((f) => checks.get(f.id) && !checks.get(f.id).quiet).length, on = marks ? mine.filter((f) => marks.has(f.id)).length : 0;
  b.type = 'button';
  const link = linkOf(inside, d.id), solo = !!link?.link.solo.includes(d.id);
  mark.append(icon(link && !solo ? 'cloud' : 'dossier'));
  t.append(el('span', 'title', d.name), ...(d.link ? [el('span', 'due', linkWhere(d.link))] : []), el('span', 'due', [solo && 'Solo qui', mine.length ? files_(mine.length) : ids.size > 1 ? 'Nessun file' : 'Vuota', ids.size > 1 && (ids.size === 2 ? '1 cartella' : `${ids.size - 1} cartelle`), on && (on === 1 ? '1 selezionato' : `${on} selezionati`)].filter(Boolean).join(' · ')));
  if (news) t.append(el('span', 'due late', news === 1 ? '1 originale da vedere' : `${news} originali da vedere`));
  if (d.link && linkNews(inside, d)) t.append(el('span', 'due late', linkNews(inside, d)));
  b.append(mark, t, icon('right'));
  b.onclick = () => openDir(d.id);
  li.append(b);
  return li;
}
function renderDir() {
  const dirs = dirsOf(inside), d = part === 'file' && cwd && !sift.size && dirs.find((x) => x.id === cwd), up_ = d && dirs.find((x) => x.id === d.parent);
  $('d-dir').hidden = !d;
  if (!d) return;
  $('dir-up-text').textContent = up_ ? up_.name : F.pathOf(folders, inside);
  $('dir-name').textContent = d.name;
  $('dir-acts').hidden = !!marks;
}
const dirUp = () => openDir(dirsOf(inside).find((d) => d.id === cwd)?.parent ?? null);
$('dir-up').onclick = dirUp;
// Nome di una cartella nuova o esistente. Risponde con il testo dell'errore, se c'è.
const dirTaken = (rel, name, parent, except) => dirsOf(rel).find((d) => d.id !== except && d.parent === parent && d.name.toLocaleLowerCase('it') === name.toLocaleLowerCase('it'));
$('d-mkdir').onclick = () => {
  const rel = inside, parent = cwd;
  askName({ title: 'Nuova cartella', label: `Nome, in ${whereText(rel, parent)}`, value: '', go: 'Crea', run: (name) => {
    if (dirTaken(rel, name, parent)) return 'Qui c’è già una cartella con questo nome.';
    changeDirs(rel, (l) => [...l, { id: crypto.randomUUID(), name, parent }]);
  } });
};
$('dir-rename').onclick = () => {
  const rel = inside, d = dirsOf(rel).find((x) => x.id === cwd);
  askName({ title: 'Rinomina la cartella', label: 'Nome', value: d.name, go: 'Rinomina', run: (name) => {
    if (dirTaken(rel, name, d.parent, d.id)) return 'Qui c’è già una cartella con questo nome.';
    changeDirs(rel, (l) => l.map((x) => (x.id === d.id ? { ...x, name } : x)));
  } });
};
$('dir-move').onclick = () => {
  const rel = inside, dirs = dirsOf(rel), d = dirs.find((x) => x.id === cwd), mine = F.dirsUnder(dirs, d.id), tied = dirs.some((x) => x.link && mine.has(x.id)), not = new Set([...mine, ...(tied ? dirs.filter((x) => Y.rootOf(dirs, x.id)).map((x) => x.id) : [])]); // una cartella sincronizzata non sta dentro un'altra
  askWhere({ title: `Sposta la cartella "${d.name}"`, text: 'Si sposta con tutto quello che ha dentro, in questa relazione.', rel, dir: d.parent, not, run: (_, dir) => {
    if (dir === d.parent) return;
    changeDirs(rel, (l) => l.map((x) => (x.id === d.id ? { ...x, parent: dir } : x)));
    toast(`"${d.name}" in ${whereText(rel, dir)}`, () => restoreDirs(rel, [d]));
  } });
};
$('dir-del').onclick = () => {
  const rel = inside, was = dirsOf(rel), d = was.find((x) => x.id === cwd), ids = F.dirsUnder(was, d.id), list = markable().filter((f) => ids.has(fileDir(f))), inner = ids.size - 1;
  const keep = () => {
    const back = changeFiles(list.filter((f) => f.dir === d.id), (f) => withDir(f, d.parent));
    changeDirs(rel, (l) => l.filter((x) => x.id !== d.id).map((x) => (x.parent === d.id ? { ...x, parent: d.parent } : x)));
    cwd = d.parent;
    toast(`Cartella "${d.name}" eliminata`, () => { restoreDirs(rel, was); back(); });
  };
  if (!list.length && !inner) return keep();
  askBoth({
    title: `Eliminare la cartella "${d.name}"?`, late: true,
    text: `Dentro ${list.length === 1 && !inner ? 'c’è' : 'ci sono'} ${[list.length && files_(list.length), inner && (inner === 1 ? '1 cartella' : `${inner} cartelle`)].filter(Boolean).join(' e ')}. Se li tieni, passano in ${whereText(rel, d.parent)}. ${Y.rootOf(was, d.parent) ? 'Poi ti chiedo se farlo anche nella cartella sincronizzata.' : 'In ogni caso gli originali restano dove sono.'}${list.some((f) => f.todo && byId(f.todo)) ? ' Se li elimini, quelli attaccati a un todo spariscono anche da lì.' : ''}`,
    only: 'Tieni quello che c’è dentro', yes: list.length ? `Elimina anche ${list.length === 1 ? 'il file' : `i ${list.length} file`}` : 'Elimina anche le cartelle dentro', copy: keep,
    other: () => {
      const backs = list.map((f) => deleteFile(f, false));
      changeDirs(rel, (l) => l.filter((x) => !ids.has(x.id)));
      cwd = d.parent;
      toast(`Cartella eliminata${list.length ? `, con ${files_(list.length)}` : ''}`, () => { restoreDirs(rel, was); for (const b of backs.toReversed()) b(); serial(async () => render()); });
    },
  });
};
const withDir = ({ dir: _, ...f }, dir) => (dir ? { ...f, dir } : f);
// Scelta di relazione e cartella. o: { title, text, rel, dir, not: cartelle escluse (e allora la relazione non cambia), run(relazione, cartella) }
function askWhere(o) {
  const NEW = '+', rel = () => (o.not ? o.rel : $('b-folder').value || null), parent = () => (!o.not && rel() === inside ? cwd : null);
  const draw = (dir) => {
    const r = rel(), list = F.dirTree(dirsOf(r)).filter((d) => !o.not?.has(d.id));
    $('b-dir').replaceChildren(new Option('Nessuna, in cima', ''), ...list.map((d) => new Option(`${'\u2003'.repeat(d.level)}${d.name}`, d.id)), ...(o.not ? [] : [new Option('Nuova cartella…', NEW)]));
    $('b-dir').value = list.some((d) => d.id === dir) ? dir : '';
    $('b-dir-row').hidden = !r;
    check();
  };
  const check = () => {
    const on = !!rel() && $('b-dir').value === NEW;
    $('b-newdir-row').hidden = !on;
    $('b-newdir-where').textContent = on ? `Nome, in ${whereText(rel(), parent())}` : '';
    $('bulk-go').disabled = on && !$('b-newdir').value.trim();
  };
  options($('b-folder'), 'Senza relazione', F.tree(folders), (f) => F.pathOf(folders, f.id), o.rel);
  $('b-folder-row').hidden = !!o.not;
  $('b-folder').onchange = () => draw(null);
  $('b-dir').onchange = () => { check(); if ($('b-dir').value === NEW) $('b-newdir').focus(); };
  $('b-newdir').oninput = check;
  $('b-newdir').value = '';
  openBulk({ title: o.title, text: o.text, part: 'where', go: 'Sposta', ready: () => draw(o.dir), run: () => {
    const r = rel(), v = r ? $('b-dir').value : '';
    if (v !== NEW) return o.run(r, v || null);
    const name = $('b-newdir').value.trim(), up_ = parent(), had = dirTaken(r, name, up_);
    if (had) return o.run(r, had.id);
    const id = crypto.randomUUID();
    return changeDirs(r, (l) => [...l, { id, name, parent: up_ }]).then(() => o.run(r, id));
  } });
}

for (const p of ['todo', 'file']) $(`p-${p}`).onclick = () => { part = p; render(); };
$('d-back').onclick = () => { inside = upFrom()?.id ?? null; cameFrom = null; render(); scrollTo(0, 0); };

/* ---------- rubrica ---------- */
const personOf = (f) => people.find((p) => p.id === f?.person) ?? null;
for (const a of ['rel', 'people']) $(`a-${a}`).onclick = () => { area = a; render(); };
const person = $('person'), who = $('who'), pick = $('pick');
let card = null; // persona aperta, null = nuova
function renderPeople() {
  const found = P.find(people, $('find-person').value).sort(P.byName);
  $('find-field').hidden = people.length < 6;
  $('no-people').hidden = people.length > 0;
  $('find-none').hidden = !people.length || found.length > 0;
  $('people-list').replaceChildren(...found.map((p) => {
    const li = el('li'), b = el('button', 'open-folder'), rel = folders.filter((f) => f.person === p.id);
    b.type = 'button';
    b.append(face(p), el('span', 'title', p.name));
    const info = p.phones[0] ?? p.emails[0];
    if (info) b.append(el('span', 'due', info));
    if (rel.length) b.append(el('span', 'due', `Relazioni: ${rel.map((f) => F.pathOf(folders, f.id)).join(', ')}`));
    b.append(icon('right'));
    b.onclick = () => openPerson(p);
    li.append(b);
    return li;
  }));
}
$('find-person').oninput = () => renderPeople();
const personError = (text) => { $('person-error').textContent = text; $('person-error').hidden = !text; };
const linesOf = (id) => $(id).value.split(/[\n,;]/);
function openPerson(p = null) {
  card = p;
  $('person-title').textContent = p ? 'Modifica persona' : 'Nuova persona';
  $('p-name').value = p?.name ?? '';
  $('p-phones').value = p?.phones.join('\n') ?? '';
  $('p-emails').value = p?.emails.join('\n') ?? '';
  $('p-note').value = p?.note ?? '';
  draft = { img: p?.img ?? null, own: p?.own ?? false };
  drawFace();
  personError('');
  const link = (scheme, label) => (v) => { const a = el('a', 'chip', `${label} ${v}`); a.href = `${scheme}:${encodeURIComponent(v).replace(/%2B/g, '+').replace(/%40/g, '@')}`; return a; };
  $('p-links').replaceChildren(...(p?.phones ?? []).map(link('tel', 'Chiama')), ...(p?.emails ?? []).map(link('mailto', 'Scrivi a')));
  $('p-relations').hidden = !p;
  $('p-rel-list').replaceChildren(...folders.filter((f) => p && f.person === p.id).map((f) => {
    const b = el('button', 'chip', F.pathOf(folders, f.id));
    b.type = 'button';
    b.onclick = () => { person.close(); view = 'dossier'; area = 'rel'; cameFrom = null; inside = f.id; part = 'todo'; render(); scrollTo(0, 0); };
    return b;
  }));
  $('p-delete').hidden = !p;
  $('p-delete').textContent = 'Elimina';
  $('p-delete').classList.remove('sure');
  person.showModal();
  if (p) $('person-title').focus(); else $('p-name').focus();
}
/* ---------- immagini di persone e relazioni ---------- */
// Un cerchio con la foto, o con le iniziali.
function face(p) {
  if (p?.img) return Object.assign(el('img', 'face'), { alt: '', src: img.urlOf(`p:${p.id}`, { blob: p.img.thumb, at: p.img.at }) });
  const words = (p?.name ?? '').split(' ').filter(Boolean), s = el('span', 'face', [words[0], words.length > 1 && words.at(-1)].filter(Boolean).map((w) => [...w][0]).join('').toUpperCase());
  s.setAttribute('aria-hidden', 'true');
  return s;
}
// La copertina è sua, o quella della persona associata: in questo caso è un rimando, quindi la segue da sola.
function coverOf(f) {
  const who = f?.cover?.person ? personOf(f) : null, i = f?.cover?.img ?? who?.img;
  return i ? { ...i, key: who ? `p:${who.id}` : `c:${f.id}` } : null;
}
const coverUrl = (c, size) => img.urlOf(`${c.key}${size === 'full' ? ':full' : ''}`, { blob: c[size], at: c.at });
let onImage = null;
const pickImage = (then) => { onImage = then; leaving(); $('f-face').click(); };
$('f-face').onchange = async () => {
  const file = $('f-face').files[0], then = onImage;
  $('f-face').value = '';
  if (!file) return;
  try { await then(file); } catch (e) { console.warn(e); toast('Questa immagine non si riesce a leggere. Prova con un’altra.'); }
};
let draft = null; // immagine nella scheda della persona, salvata con il resto: { img, own }
function drawFace() {
  const p = { id: card?.id ?? 'bozza', name: $('p-name').value, img: draft.img };
  $('p-face').replaceChildren(face(p));
  $('p-img').textContent = draft.img ? 'Cambia immagine' : 'Aggiungi immagine';
  $('p-img-no').hidden = !draft.img;
  $('p-img-tel').hidden = !isNative || !card?.tel || !draft.own;
}
$('p-img').onclick = () => { const mine = draft; pickImage(async (file) => { Object.assign(mine, { img: await img.small(file, 720, 192), own: true }); if (draft === mine) drawFace(); }); };
$('p-img-no').onclick = () => { Object.assign(draft, { img: null, own: true }); drawFace(); };
$('p-img-tel').onclick = async () => {
  const mine = draft;
  try {
    const { data } = await Contacts.photo({ key: card.tel.key });
    if (!data) return personError('Nei contatti del telefono non ha una foto.');
    Object.assign(mine, { img: await img.small(img.fromBase64(data), 720, 192), own: false });
    if (draft === mine) drawFace();
  } catch (e) { console.warn(e); personError('Non riesco a leggere la foto dal telefono.'); }
};
$('p-face').onclick = () => { if (draft.img) showImages([draft.img.full], 0); };

// Chi viene dai contatti del telefono ne segue la foto, finché l'utente non ne sceglie un'altra.
// Si guarda aprendo Relazioni o Rubrica, una volta per ogni ritorno nell'app, senza mai chiedere permessi.
let followed = false;
async function followPhotos() {
  if (followed || !isNative || !reading?.history) return; // il ponte c'è dall'APK 1.22
  followed = true;
  const mine = people.filter((p) => p.tel && !p.own);
  if (!mine.length) return;
  try {
    const { granted, photos } = await Contacts.photos({ keys: mine.map((p) => p.tel.key) });
    if (!granted) return;
    for (const { id, tel } of mine) {
      const sign = photos[tel.key];
      if (!sign || sign === tel.sign) continue;
      const { data } = await Contacts.photo({ key: tel.key });
      const i = data && await img.small(img.fromBase64(data), 720, 192).catch(() => null);
      await serial(async () => {
        const now = people.find((p) => p.id === id);
        if (!now || now.own) return;
        await putPeople([{ ...now, ...(i && { img: i }), tel: { ...now.tel, sign } }]);
        if (i && view === 'dossier' && !topDialog()) render();
      });
    }
  } catch (e) { console.warn(e); }
}

const putPeople = async (list) => {
  await db.putPeople(list);
  people = [...people.filter((p) => !list.some((n) => n.id === p.id)), ...list];
};
$('person-form').onsubmit = (e) => {
  e.preventDefault();
  const c = P.clean({ name: $('p-name').value, phones: linesOf('p-phones'), emails: linesOf('p-emails'), note: $('p-note').value });
  if (!c.name) { personError('Scrivi il nome.'); return $('p-name').focus(); }
  const own = draft.own, was = people.find((x) => x.id === card?.id), face_ = draft.img === (card?.img ?? null) && !own ? was?.img : draft.img; // intanto può essere arrivata quella nuova dal telefono
  const p = { id: card?.id ?? crypto.randomUUID(), ...c, ...(face_ && { img: face_ }), ...(own && { own }), ...(was?.tel && { tel: was.tel }) };
  serial(async () => { await putPeople([p]); person.close(); render(); });
};
$('p-cancel').onclick = () => person.close();
$('p-new-rel').onclick = () => {
  const p = card, name = p.name.slice(0, 60);
  if (F.same(folders, name, null)) return personError(`Esiste già la relazione "${name}".`);
  person.close();
  saveFolder({ id: crypto.randomUUID(), name, parent: null, person: p.id });
  toast(`Creata la relazione "${name}"`);
};
$('p-delete').onclick = () => {
  const b = $('p-delete');
  if (!b.classList.contains('sure')) {
    b.classList.add('sure');
    b.textContent = 'Elimina davvero';
    return personError('Le sue relazioni restano, associate a "Nessuno".');
  }
  const { id } = card;
  serial(async () => { await db.delPerson(id); await load(); person.close(); render(); });
};

// Scelta di una persona, con ricerca. chosen riceve la persona o null ("Nessuno").
let chosen = null;
function choosePerson(current, then) {
  chosen = then;
  $('who-find').value = '';
  renderWho(current);
  $('who-find').oninput = () => renderWho(current);
  who.showModal();
  $('who-title').focus();
}
function renderWho(current) {
  const text = $('who-find').value.trim();
  const item = (label, p, on) => {
    const li = el('li'), b = el('button', 'who', label);
    b.type = 'button';
    if (on) b.setAttribute('aria-current', 'true');
    b.onclick = async () => { const f = chosen; who.close(); f(typeof p === 'function' ? await p() : p); };
    li.append(b);
    return li;
  };
  const fresh_ = async () => { const p = { id: crypto.randomUUID(), ...P.clean({ name: text }) }; await serial(() => putPeople([p])); return p; };
  $('who-list').replaceChildren(...(text ? [] : [item('Nessuno', null, !current)]),
    ...P.find(people, text).sort(P.byName).map((p) => item(p.name, p, p.id === current)),
    ...(text && !people.some((p) => P.plain(p.name) === P.plain(text)) ? [item(`Aggiungi "${text}" alla rubrica`, fresh_)] : []));
}
$('close-who').onclick = () => who.close();
who.querySelector('form').onsubmit = (e) => e.preventDefault();
const assign = (f) => choosePerson(f.person, (p) => saveFolder({ ...folders.find((x) => x.id === f.id), person: p?.id ?? null }));

// Contatti del telefono: tutti dall'app Android, scelti uno a uno da Chrome, o da un file .vcf ovunque.
const Contacts = registerPlugin('Contacts');
const hasPicker = !isNative && 'contacts' in navigator && 'ContactsManager' in window;
const hasContacts = isNative && Capacitor.isPluginAvailable('Contacts');
$('from-phone').hidden = !hasPicker && !hasContacts;
$('vcf-help').hidden = hasPicker || hasContacts;
if (isNative && !hasContacts) $('vcf-help').textContent += ' Oppure installa l’APK 1.10, che li legge direttamente.';
$('from-phone').onclick = async () => {
  leaving();
  try {
    if (hasPicker) {
      const icons = (await navigator.contacts.getProperties()).includes('icon');
      const list = await navigator.contacts.select(['name', 'tel', 'email', ...(icons ? ['icon'] : [])], { multiple: true });
      if (list.length) importPeople(list.map((c) => ({ name: c.name?.[0], phones: c.tel, emails: c.email, photo: c.icon?.[0] })));
    } else openPick((await Contacts.list()).contacts);
  } catch (e) {
    console.warn(e);
    toast(e?.code === 'DENIED' ? 'Senza permesso non posso leggere i contatti. Puoi darlo nelle impostazioni del telefono.' : 'Non riesco a leggere i contatti.');
  }
};
$('from-file').onclick = () => { leaving(); $('f-vcf').click(); };
$('f-vcf').onchange = async () => {
  const file = $('f-vcf').files[0];
  if (!file) return;
  const list = P.parseVcards(await file.text());
  $('f-vcf').value = '';
  if (list.length) openPick(list); else toast('In questo file non ci sono contatti.');
};
let offered = [];
function openPick(list) {
  offered = list.map((c) => ({ ...P.clean(c), key: c.key, photo: c.photo, on: true })).map((c) => ({ ...c, name: c.name || c.phones[0] || c.emails[0] || '' })).filter((c) => c.name).sort(P.byName);
  if (!offered.length) return toast('Non ci sono contatti da aggiungere.');
  $('pick-find').value = '';
  renderPick();
  pick.showModal();
  $('pick-title').focus();
}
function countPick() {
  const n = offered.filter((c) => c.on).length;
  $('pick-save').textContent = n ? `Aggiungi ${n}` : 'Aggiungi';
  $('pick-save').disabled = !n;
}
function renderPick() {
  $('pick-list').replaceChildren(...P.find(offered, $('pick-find').value).map((c) => {
    const li = el('li'), l = el('label', 'switch'), i = el('input'), t = el('span', 'pick-text');
    i.type = 'checkbox';
    i.setAttribute('role', 'switch');
    i.checked = c.on;
    i.onchange = () => { c.on = i.checked; countPick(); };
    t.append(el('span', '', c.name), el('span', 'due', c.phones[0] ?? c.emails[0] ?? ''));
    l.append(t, i);
    li.append(l);
    return li;
  }));
  countPick();
}
$('pick-find').oninput = renderPick;
for (const [id, on] of [['pick-all', true], ['pick-none', false]]) $(id).onclick = () => { for (const c of P.find(offered, $('pick-find').value)) c.on = on; renderPick(); };
$('pick-form').onsubmit = (e) => { e.preventDefault(); if (document.activeElement === $('pick-find')) return $('pick-find').blur(); pick.close(); importPeople(offered.filter((c) => c.on)); };
$('close-pick').onclick = () => pick.close();
const importPeople = (list) => serial(async () => {
  const changed = P.merge(people, list), added = changed.filter((c) => !people.some((p) => p.id === c.id)).length, done = changed.length - added;
  for (const c of changed) {
    if (!c.photo) continue;
    try { c.img = await img.small(typeof c.photo === 'string' ? img.fromBase64(c.photo) : c.photo, 720, 192); } catch (e) { console.warn(e); } // foto illeggibile: la persona si aggiunge lo stesso
    delete c.photo;
  }
  await putPeople(changed);
  followed = false;
  render();
  toast(!changed.length ? 'La rubrica era già completa' : [added && `${added} ${added === 1 ? 'aggiunta' : 'aggiunte'}`, done && `${done} ${done === 1 ? 'completata' : 'completate'}`].filter(Boolean).join(', ') + ' in rubrica');
});
const coverBox = $('cover');
function openCover(f) {
  const who = personOf(f), put = (cover) => {
    const was = folders.find((x) => x.id === f.id), { cover: _, ...rest } = was;
    coverBox.close();
    saveFolder(cover ? { ...rest, cover } : rest);
    toast(cover ? 'Copertina cambiata' : 'Copertina tolta', () => { const { cover: _, ...now } = folders.find((x) => x.id === f.id) ?? {}; if (now.id) saveFolder({ ...now, ...(was.cover && { cover: was.cover }) }); });
  };
  $('cover-title').textContent = `Copertina di ${f.name}`;
  $('cover-pick').onclick = () => pickImage(async (file) => put({ img: await img.small(file, 1280, 256) }));
  $('cover-who').textContent = who ? `Usa l’immagine di ${who.name}` : 'Usa l’immagine della persona';
  $('cover-who').disabled = !who;
  $('cover-who').setAttribute('aria-pressed', !!f.cover?.person);
  $('cover-who').onclick = () => put({ person: true });
  $('cover-note').textContent = !who ? 'Questa relazione non ha una persona associata.' : who.img ? 'Se cambi l’immagine in rubrica, o la persona associata, cambia anche qui.' : `${who.name} non ha ancora un’immagine: la copertina compare quando ne aggiungi una in rubrica.`;
  $('cover-no').hidden = !f.cover;
  $('cover-no').onclick = () => put(null);
  coverBox.showModal();
  $('cover-title').focus();
}
$('cover-close').onclick = () => coverBox.close();
for (const d of [person, who, pick, coverBox]) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });

/* ---------- file ---------- */
function fileMain(f, meta, mark_) {
  const b = el(mark_ ? 'label' : 'button', mark_ ? 'file-main switch' : 'file-main');
  if (!mark_) b.type = 'button';
  const text = el('span', 'file-text');
  text.append(el('span', 'title', f.name), ...meta.filter(Boolean).map((m) => el('span', 'due', m)));
  text.append(...tagLine(f.tags));
  let mark = el('span', 'ext', A.ext(f.name));
  if (f.shot) {
    mark = el('img', 'ext');
    mark.alt = '';
    img.thumbUrl(f.id).then((u) => { if (u) mark.src = u; }).catch(console.warn);
  }
  b.append(...(mark_ ? [mark_] : []), mark, text);
  if (!mark_) b.onclick = () => openFile(f);
  peeks.set(b, localSource(f));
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
// Risponde con la funzione che annulla.
function deleteFile(f, draw = true) {
  // Un'immagine sparisce anche dal suo todo, al suo posto se si annulla.
  const at = f.shot && f.todo ? byId(f.todo)?.images?.indexOf(f.id) ?? -1 : -1;
  const change = (meta, edit) => serial(async () => {
    const now = at >= 0 && byId(f.todo), next = now && { ...now, images: edit(now.images ?? []) };
    if (next) { await db.put(next, [], [meta]); todos = todos.map((x) => (x.id === next.id ? next : x)); } else await db.putFile(meta);
    files = files.filter((x) => x.id !== f.id);
    if (!meta.gone) putFiles([meta]);
    if (draw) render();
  });
  change({ ...f, gone: true }, (l) => l.filter((x) => x !== f.id));
  return () => change(f, (l) => l.toSpliced(at, 0, f.id));
}
function fileRow(f) {
  const li = el('li', 'file');
  const t = f.todo && byId(f.todo), from = t?.title ?? f.title;
  const place = F.placeOf(f, todos);
  let tick = null;
  if (marks) {
    tick = el('input');
    tick.type = 'checkbox';
    tick.className = 'tick';
    tick.checked = marks.has(f.id);
    tick.onchange = () => { if (tick.checked) marks.add(f.id); else marks.delete(f.id); renderMarks(); };
  }
  const main = fileMain(f, [`${A.fmtSize(f.size)} · ${new Date(f.addedAt).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' })}`,
    from && `Dal todo: ${from}`, place && (place !== inside || (sift.size && fileDir(f))) && whereText(place, F.dirOf(f, folders, todos)), linkedFile(f) ? linkLine(f, linkedFile(f)) : f.src && !f.shot && `Originale: ${originText(f)}`], tick);
  li.append(main);
  if (!marks) li.append(iconButton('down', `${isNative ? 'Salva o invia' : 'Scarica'}: ${f.name}`, () => sendFile(f)),
  iconButton('trash', `Elimina: ${f.name}`, () => askDelete(f, (undo) => { const back = deleteFile(f); toast(undo ? 'Copia e originale eliminati' : 'File eliminato', () => { back(); undo?.(); }); })));
  const d = linkClash(f) ?? differs(f);
  if (d) li.append(d);
  return li;
}
async function blobOf(f) {
  const b = freshFiles.find((x) => x.meta.id === f.id)?.blob ?? await db.blob(f.id);
  if (!b) throw new Error('contenuto mancante');
  return b;
}
const contentOf = (f) => { leaving(); return blobOf(f); };

/* ---------- selezione multipla nella scheda File ---------- */
let marks = null, marksIn = null; // id dei file selezionati, e la relazione in cui si stanno scegliendo
const markable = () => F.filesIn(files, todos, folders, inside);
const marked = () => [...marks].map((id) => files.find((f) => f.id === id)).filter(Boolean); // nell'ordine in cui sono stati toccati
function renderMarks() {
  $('marks').hidden = !marks;
  if (!marks) return;
  const all = markable();
  marks = new Set([...marks].filter((id) => all.some((f) => f.id === id)));
  if (!all.length) { marks = null; $('marks').hidden = true; return; }
  const n = marks.size;
  $('m-count').textContent = n === 1 ? '1 selezionato' : `${n} selezionati`;
  $('m-all').textContent = shownFiles().every((f) => marks.has(f.id)) ? 'Nessuno' : 'Tutti';
  for (const b of ['grid', 'name', 'tag', 'move', 'share', 'del']) $(`m-${b}`).disabled = !n;
}
$('d-mark').onclick = () => { marks = new Set(); marksIn = inside; render(); };
$('m-end').onclick = () => { marks = null; render(); };
$('m-all').onclick = () => { // quelli che si vedono: la selezione nelle altre cartelle resta
  const all = shownFiles(), on = !all.every((f) => marks.has(f.id));
  for (const f of all) if (on) marks.add(f.id); else marks.delete(f.id);
  render();
};
// Cambia i dati di più file insieme. Risponde con la funzione che annulla.
function changeFiles(list, edit) {
  const ids = new Map(list.map((f) => [f.id, f]));
  const put = (next) => serial(async () => {
    const now = files.filter((f) => ids.has(f.id)).map(next);
    for (const f of now) await db.putFile(f);
    putFiles(now);
    render();
  });
  put(edit);
  return () => put((f) => { const was = ids.get(f.id), { moved, ...rest } = f; // src può essere cambiato nel frattempo: resta quello di ora
    return { ...withDir(rest, was.dir), name: was.name, folder: was.folder, ...(was.moved && { moved: true }) }; });
}
const files_ = (n) => (n === 1 ? '1 file' : `${n} file`);
$('m-name').onclick = () => {
  const list = marked();
  openRename(list.map((f) => ({ key: f.id, dir: '', name: f.name, time: f.addedAt })), {
    text: 'Cambia il nome delle copie nell’app.', also: alsoText(list, 'Rinomina'), max: 60, see: $('m-grid'), date: 'La data è quella in cui il file è stato aggiunto.',
    job: () => $('bulk-both').checked && `Rinomino ${files_(list.length)} e gli originali`,
    run: async (pairs, tick, both_) => {
      const origins = both_ ? pairs.filter((p) => p.name !== p.item.name).map((p) => ({ p, o: originalOf(list.find((f) => f.id === p.item.key)) })).filter((x) => x.o) : [];
      let undo = null, bad = [];
      if (origins.length) {
        await renameOriginals(origins.map(({ p, o }) => ({ item: { key: o.repo + o.path, dir: o.repo + o.dir, name: o.name, source: o.source }, name: A.cleanName(stem(p.name) + extension(o.name), 200) })).filter((x, i, all) => x.name !== x.item.name && all.findIndex((y) => y.item.key === x.item.key) === i), tick,
          (backs, no) => { bad = no; if (backs.length) undo = () => renameOriginals(backs, () => true, (_, e) => { if (e.length) toast(`Originali: ${originalText(e[0])}`); }); });
      }
      const names = new Map(pairs.map((p) => [p.item.key, p.name])), n = pairs.filter((p) => p.name !== p.item.name).length;
      const back = changeFiles(list, (f) => ({ ...f, name: names.get(f.id) ?? f.name }));
      toast(`${n === 1 ? '1 file rinominato' : `${n} file rinominati`}${alsoEnd(origins.length, bad)}`, async () => { await undo?.(); back(); });
    },
  });
};
$('m-grid').onclick = () => {
  const ids = [...marks];
  openGrid({
    list: () => ids.map((id) => files.find((f) => f.id === id)).filter(Boolean).map((f) => ({ key: f.id, name: f.name, source: localSource(f), on: marks?.has(f.id) })),
    toggle: (id, on) => { if (on) marks.add(id); else marks.delete(id); },
    done: () => render(), rename: $('m-name'), remove: $('m-del'),
  });
};
$('m-share').onclick = async () => {
  const list = marked();
  $('m-share').disabled = true;
  try {
    const items = [];
    for (const f of list) items.push({ blob: await contentOf(f), name: f.name });
    await (isNative ? A.shareAll : A.shareWeb)(items);
  } catch (e) { fileFailed(e); } finally { renderMarks(); }
};
$('d-note').onclick = () => openNote(null);
$('m-tag').onclick = () => openTags(marked().map((f) => ({ file: f })), toast);
$('m-move').onclick = () => moveLocal(marked(), toast);
function moveLocal(list, did) {
  const places = new Set(list.map((f) => F.placeOf(f, todos))), rel = places.size === 1 ? [...places][0] : inside === F.NONE ? null : inside;
  askWhere({
    title: `Sposta ${files_(list.length)}`, text: list.some((f) => f.todo && byId(f.todo)) ? 'I file attaccati a un todo restano anche lì.' : '', rel, dir: rel === inside ? cwd : null,
    run: (folder, dir) => {
      const back = changeFiles(list, (f) => withDir(F.placeOf(f, todos) === folder ? f : { ...f, folder, moved: true }, dir));
      did(`${files_(list.length)} in ${whereText(folder, dir)}`, back);
    },
  });
}
$('m-del').onclick = () => {
  const list = marked();
  openBulk({
    title: `Eliminare ${files_(list.length)}?`, text: `Si eliminano le copie nell’app.${list.some((f) => f.todo && byId(f.todo)) ? ' Quelli attaccati a un todo spariscono anche da lì.' : ''}`,
    names: list.map((f) => f.name), go: 'Elimina', late: true, see: $('m-grid'), also: alsoText(list, 'Elimina'), job: () => $('bulk-both').checked && `Elimino ${files_(list.length)} e gli originali`,
    run: async (tick, both_) => {
      let out = list, undos = [], bad = [];
      const origins = both_ ? [...new Map(list.map(originalOf).filter(Boolean).map((o) => [o.repo + o.path, o])).values()] : [];
      if (origins.length) { // prima gli originali: se uno non si elimina, la sua copia resta
        await manyOriginals(async () => {
          const r = await removeOriginals(origins, tick), gone_ = new Set(r.done.map((o) => o.repo + o.path)), all = new Set(origins.map((o) => o.repo + o.path));
          ({ backs: undos, bad } = r);
          out = list.filter((f) => !f.src || !all.has(f.src.repo + f.src.path) || gone_.has(f.src.repo + f.src.path));
        }, tick);
      }
      const backs = out.map((f) => deleteFile(f, false));
      serial(async () => render());
      toast(`${out.length === 1 ? 'File eliminato' : `${out.length} file eliminati`}${alsoEnd(origins.length, bad)}`, out.length && (() => {
        for (const b of backs.toReversed()) b();
        serial(async () => render());
        if (undos.length) manyOriginals(async () => { for (const u of undos) try { await u(); } catch (e) { console.warn(e); toast(`Originali: ${originalText(e)}`); } });
      }));
    },
  });
};

/* ---------- note in Markdown ---------- */
// Si salvano da sole mentre si scrive. n: { f: i dati del file, o null finché la nota nuova è vuota; was: com'era all'apertura, per annullare }
const noteBox = $('note'), noteText = $('note-text');
let note = null, noteTimer = 0, noteView = null;
const noteExt = (f) => /\.(md|markdown)$/i.exec(f?.name ?? '')?.[0] ?? '.md';
async function openNote(f) {
  let text = '', blob = null;
  if (f) {
    try { blob = await blobOf(f); text = decode(await blob.arrayBuffer()).replace(/^\ufeff/, ''); } catch (e) { return fileFailed(e); }
  }
  note = { f, fresh: !!f && freshFiles.some((n) => n.meta.id === f.id), was: f && { f, blob }, text, name: f ? f.name.replace(/\.(md|markdown)$/i, '') : '', folder: inside === F.NONE ? null : inside, dir: cwd };
  $('note-name').value = note.name;
  noteText.value = text;
  $('note-tag').hidden = !f;
  $('note-state').textContent = f ? '' : 'Si salva da sola mentre scrivi.';
  noteView = W.switcher(!!text, showNote);
  $('note-view').replaceChildren(noteView.node);
  noteBox.showModal();
  if (text) { $('note-body').scrollTop = 0; $('note-body').focus({ preventScroll: true }); } else noteText.focus();
}
function showNote(nice) {
  $('note-tools').hidden = noteText.hidden = nice;
  $('note-body').hidden = !nice;
  if (nice) $('note-body').replaceChildren(W.draw(noteText.value, (n) => { const top = $('note-body').scrollTop; noteText.value = W.toggleTask(noteText.value, n); noteSoon(0); showNote(true); $('note-body').scrollTop = top; }));
}
const noteSoon = (ms = 700) => { clearTimeout(noteTimer); noteTimer = setTimeout(saveNote, ms); };
// Risponde quando la nota è salvata. Il testo si legge subito: la finestra può chiudersi prima.
function saveNote() {
  clearTimeout(noteTimer);
  const n = note, text = noteText.value, typed = $('note-name').value.trim();
  if (!n || (text === n.text && typed === n.name) || (!n.f && !text.trim() && !typed)) return queue;
  n.text = text;
  n.name = typed;
  return serial(async () => {
    const now = n.f ? nowFile(n.f) : null, blob = new Blob([text], { type: 'text/markdown' }), name = A.cleanName((typed || W.titleOf(text)) + noteExt(now));
    const meta = { ...(now ?? { id: crypto.randomUUID(), addedAt: Date.now(), todo: null, title: null, folder: n.folder, ...(n.dir && { dir: n.dir }) }), name, type: 'text/markdown', size: blob.size, edited: Date.now(), inside: undefined };
    if (inFiles() && meta.tags?.length) meta.inside = { d: true }; else delete meta.inside; // chi scrive può aver tolto i tag in testa
    await keepNote(n, meta, blob);
    if (note === n) { $('note-state').textContent = 'Salvata'; $('note-tag').hidden = false; }
  });
}
// Dentro serial. Un file scelto per un todo non ancora salvato resta nella scheda.
async function keepNote(n, meta, blob) {
  const fresh = freshFiles.find((x) => x.meta.id === meta.id);
  if (fresh) { fresh.meta = meta; fresh.blob = blob; } else if (!n.fresh || files.some((x) => x.id === meta.id)) { await db.addFile(meta, blob); putFiles([meta]); } else return; // la scheda è stata chiusa
  n.f = meta;
  atts = atts.map((f) => (f.id === meta.id ? meta : f));
}
// Scrive body nell'originale o, solo se è ancora quello letto. src: com'era allora, was: il suo contenuto, se serve confrontarlo. uri: body già nella cache.
async function overwrite(o, src, was, body, uri) {
  const phone = o.repo === D.ID, at = async () => (phone ? D.find(o.path) : (await S.folder(o.repo, o.dir)).find((x) => !x.dir && x.name === o.name)), now = await at();
  if (!now) throw Object.assign(new Error('manca'), { code: 'GONE' });
  const state = O.compare(src, now);
  if (state === 'changed' || (state === 'maybe' && !(was && await sameBytes(phone ? await D.read(o.path) : await S.download(o.repo, o.path, now.size), was)))) throw Object.assign(new Error('cambiato'), { code: 'NEWER' });
  const x = phone ? { ...now, ...await D.write(o.path, uri ?? await A.toCache(body, A.cleanName(o.name)), now) } : (await S.update(o.repo, o.path, body), await at() ?? now);
  if (inFiles()) T.setInside(o.repo + o.path, { d: true });
  return x;
}
// La copia ora corrisponde all'originale x.
const matchOriginal = (file, x) => serial(async () => { const f = nowFile(file), next = { ...f, src: O.clean({ ...f.src, size: x.size, time: x.time, id: x.id, skip: undefined }) }; await db.putFile(next); putFiles([next]); checks.delete(next.id); });
// Il contenuto di f è cambiato: si ridisegna dove si vede.
function showChanged(f) {
  render();
  if (sheet.open) renderAtts();
  if (peek.open) { const s = localSource(f); peekList = peekList.map((x) => (x.file?.id === f.id ? s : x)); if (peekList[peekAt] === s) showPeek(); }
  if (gridOf) drawGrid();
}
noteBox.onclose = async () => {
  const n = note;
  saveNote();
  await queue;
  if (note === n) note = null;
  if (!n.f) return;
  showChanged(n.f);
  embedSoon();
  if (n.was && n.f === n.was.f) return; // solo letta
  const back = () => {
    if (!n.was) return void deleteFile(nowFile(n.f));
    serial(async () => {
      const { edited, ...now } = nowFile(n.f), { name, type, size, edited: then } = n.was.f;
      await keepNote(n, { ...now, name, type, size, ...(then && { edited: then }) }, n.was.blob);
      render();
      if (sheet.open) renderAtts();
    });
  };
  const body = noteBlob(n), o = n.was && body && originalOf(n.f), changed = o && !(await sameBytes(n.was.blob, await body));
  if (!changed) return toast(n.was ? 'Nota salvata' : `Nota salvata: ${n.f.name}`, back);
  const phone = o.repo === D.ID;
  if (phone && !D.state.write) return toast('Nota salvata qui. Per cambiare anche l’originale sul telefono serve l’APK 1.25.0.', back);
  askBoth({
    title: 'Aggiornare anche l’originale?', kept: 'Le modifiche restano nella copia qui.', only: 'Solo la copia qui', text: `La nota viene da ${o.source.origin.where}. ${phone ? 'Il testo di prima viene sostituito.' : `Su ${S.nameOf(o.repo)} la versione di prima resta nella cronologia del file.`}`,
    copy: (did) => toast(did ? phone ? 'Salvata qui e nell’originale' : `Salvata qui e su ${S.nameOf(o.repo)}` : 'Nota salvata', did ? undefined : back),
    original: async () => {
      const x = await overwrite(o, nowFile(n.f).src, n.was.blob, await body);
      await matchOriginal(n.f, x);
      if (!phone) resync();
    },
  });
};
const noteBlob = (n) => blobOf(n.f);
$('note-end').onclick = () => noteBox.close();
$('note-tag').onclick = async () => { const n = note; await saveNote(); if (note === n && n.f) openTags([{ file: n.f }], (t, back) => { n.f = nowFile(n.f); $('note-state').textContent = t; }); };
$('note-name').oninput = () => noteSoon();
$('note-name').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); if (noteText.hidden) $('note-name').blur(); else noteText.focus(); } };
noteText.oninput = () => { $('note-state').textContent = ''; noteSoon(); };
document.addEventListener('visibilitychange', () => { if (document.hidden && note) saveNote(); });
// insertText tiene in vita l'annulla della tastiera.
function typeNote({ from, to, put, sel }) {
  noteText.focus();
  noteText.setSelectionRange(from, to);
  if (!(put ? document.execCommand('insertText', false, put) : from === to || document.execCommand('delete'))) { noteText.setRangeText(put, from, to, 'end'); noteText.oninput(); }
  noteText.setSelectionRange(...sel);
}
noteText.addEventListener('beforeinput', (e) => {
  if (e.inputType !== 'insertLineBreak' || e.isComposing) return;
  const r = W.enter(noteText.value, noteText.selectionStart, noteText.selectionEnd);
  if (r) { e.preventDefault(); typeNote(r); }
});
noteText.addEventListener('keydown', (e) => { const k = (e.ctrlKey || e.metaKey) && { b: 'bold', i: 'italic', k: 'link' }[e.key]; if (k) { e.preventDefault(); typeNote(W.command(k, noteText.value, noteText.selectionStart, noteText.selectionEnd)); } });
$('note-tools').append(...[['title', 'Titolo', 'H'], ['bold', 'Grassetto', 'B'], ['italic', 'Corsivo', 'I'], ['strike', 'Barrato', 'S'], ['list', 'Elenco', '•'], ['number', 'Elenco numerato', '1.'], ['task', 'Casella da spuntare', '☑'], ['quote', 'Citazione', '❝'], ['link', 'Collegamento', 'Link'], ['code', 'Codice', '</>']].map(([k, label, t]) => {
  const b = el('button', k, t);
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.onpointerdown = (e) => e.preventDefault(); // la tastiera resta aperta
  b.onclick = () => typeNote(W.command(k, noteText.value, noteText.selectionStart, noteText.selectionEnd));
  return b;
}));
$('peek-write').onclick = () => { const e = editorOf(peekList[peekAt]); if (e) return editOut(peekList[peekAt], e); const f = nowFile(peekList[peekAt].file); openNote(f).then(() => noteView?.show(false)); };

/* ---------- modificare un PDF o un'immagine nelle app a parte ("Da fare PDF", "Da fare Editor Immagini") ---------- */
const EDITORS = {
  pdf: { app: PDF, needs: 'Per modificare i PDF serve l’APK 1.26.0: lo trovi in Impostazioni.', big: 'Questo PDF è troppo grande da modificare da qui.', lost: 'Le modifiche non sono arrivate. Il PDF di prima è ancora qui.', closed: 'Non riesco ad aprire questo PDF nell’editor.', done: 'PDF aggiornato', it: 'Il PDF', before: 'Quello', version: 'La versione',
    title: 'Serve "Da fare PDF"', text: 'È un’app a parte, piccola: ruota, ritaglia, riordina, estrae ed elimina le pagine e riconosce il testo. Scaricala, installala e poi tocca di nuovo Modifica.' },
  img: { app: IMG, needs: 'Per modificare le immagini serve l’APK 1.29.0: lo trovi in Impostazioni.', big: 'Questa immagine è troppo grande da modificare da qui.', lost: 'Le modifiche non sono arrivate. L’immagine di prima è ancora qui.', closed: 'Non riesco ad aprire questa immagine nell’editor.', done: 'Immagine aggiornata', it: 'L’immagine', before: 'Quella', version: 'La versione',
    title: 'Serve "Da fare Editor Immagini"', text: 'È un’app a parte, piccola: ritaglia, ruota, disegna, nasconde zone, scrive, ridimensiona e legge il testo. Le immagini restano sul telefono. Scaricala, installala e poi tocca di nuovo Modifica.' },
};
const editorOf = (src) => (PDF.isPdf(src) ? EDITORS.pdf : K.kindOf(src) === 'image' && !/svg/.test(src.type ?? '') && !/\.svg$/i.test(src.name) ? EDITORS.img : null);
let outBusy = false;
async function editOut(src, k) {
  if (outBusy) return;
  const f = src.file && nowFile(src.file), p = src.origin?.pick(), say = (t) => (peek.open ? peekDid(t) : toast(t));
  if (!k.app.available()) return say(k.needs);
  const direct_ = p?.repo === D.ID && D.uri(p.path);
  if (p?.big && !direct_) return say(k.big);
  if (p && !src.origin.ready()) return say(ORIGINAL_ERRORS.FAILED);
  outBusy = true;
  const note = $('peek-note'), before = note.textContent, wait = 'Apro l’editor…';
  say('');
  try {
    if (!(await k.app.installed())) return askEditor(k);
    note.textContent = wait;
    const blob = direct_ ? null : f ? fresh.find((i) => f.shot && i.id === f.id)?.full ?? await blobOf(f) : await src.all();
    const uri = direct_ || await A.toCache(blob, A.cleanName(src.name)), theme_ = theme();
    leaving();
    const r = await k.app.edit({ id: f ? f.id : p.repo + p.path, uri, name: src.name, type: blob?.type || src.type || 'image/*', theme: theme_ === 'auto' ? '' : theme_ });
    if (k === EDITORS.img) {
      if (!r.file) return;
      if (f?.shot ? !/^image\//.test(r.file.type) : !IMG.sameType(r.file.type, blob?.type || src.type)) return await keepPages([r.file], f ?? null, 'Aggiunto'); // un altro formato: è un file in più
      if (f?.shot) return await shotDone(f.id, r.file);
    }
    if (f) await outDone(f, r, k);
    else {
      await keepPages(r.extracted ?? [], null);
      if (r.file) askOutOriginal(src, p, blob, r, k);
    }
  } catch (e) {
    console.warn(e);
    if (e?.code === 'NO_APP') askEditor(k); else say(e?.code === 'LOST' ? k.lost : p ? originalText(e) : k.closed);
  } finally {
    outBusy = false;
    if (note.textContent === wait) note.textContent = before;
  }
}
// Un'immagine di un todo: l'app la tiene in un suo formato, con la miniatura.
async function shotDone(id, file) {
  const new_ = fresh.find((i) => i.id === id), was = new_ ? { ...new_ } : await db.image(id), now = { ...await img.fromFile(file), id };
  const put = (i) => serial(async () => {
    if (new_) Object.assign(new_, i); else await db.putImage(i);
    img.remember(i);
    const f = files.find((x) => x.id === id);
    if (f) { const n = { ...f, size: i.full.size, edited: Date.now() }; await db.putFile(n); putFiles([n]); showChanged(n); } else render();
    if (sheet.open) renderShots();
  });
  await put(now);
  const back = () => put(was);
  toast('Immagine aggiornata', back);
  if (peek.open) peekDid('Immagine aggiornata', back);
}
function askEditor(k) {
  askBoth({
    title: k.title, yes: 'Scarica', late: false, text: k.text,
    other: () => { const a = el('a'); a.href = k.app.APK; a.target = '_blank'; a.rel = 'noreferrer'; leaving(); document.body.append(a); a.click(); a.remove(); },
  });
}
// Una copia nell'app è tornata modificata.
async function outDone(file, r, k) {
  const f = nowFile(file);
  await keepPages(r.extracted ?? [], f);
  if (!r.file) return;
  const was = { f, blob: await blobOf(f) }, n = { f, fresh: freshFiles.some((x) => x.meta.id === f.id) }, body = new Blob([r.file], { type: r.file.type });
  const put = (meta, blob) => serial(async () => { await keepNote(n, meta, blob); showChanged(n.f); });
  const { inside: _, ...rest } = f;
  await put({ ...rest, size: body.size, edited: Date.now() }, body);
  embedSoon();
  const back = () => { const { edited, ...now } = nowFile(f); put({ ...now, size: f.size, ...(f.edited && { edited: f.edited }) }, was.blob); };
  const o = originalOf(nowFile(f)), phone = o?.repo === D.ID, done = (t, undo) => { toast(t, undo); if (peek.open) peekDid(t, undo); };
  if (!o) return done(k.done, back);
  if (phone && !D.state.write) return done(`${k.done} qui. L’originale non è cambiato.`, back);
  askBoth({
    title: 'Aggiornare anche l’originale?', kept: 'Le modifiche restano nella copia qui.', only: 'Solo la copia qui', text: `${k.it} viene da ${o.source.origin.where}. ${phone ? `${k.before} di prima viene sostituit${k === EDITORS.img ? 'a' : 'o'}.` : `Su ${S.nameOf(o.repo)} la versione di prima resta nella cronologia del file.`}`,
    copy: (did) => done(did ? `${k.done} qui e ${phone ? 'nell’originale' : `su ${S.nameOf(o.repo)}`}` : k.done, did ? undefined : back),
    original: async () => {
      await matchOriginal(f, await overwrite(o, nowFile(f).src, was.blob, body, r.uri));
      if (!phone) resync();
    },
  });
}
// Le pagine estratte vanno accanto al PDF da cui vengono. Senza (un originale non copiato), dove si stanno aggiungendo i file.
async function keepPages(list, f, said = 'Pagine estratte') {
  if (!list.length) return;
  const to = !f ? seaSink ?? { ...relationSink(), fail: toast } : freshFiles.some((x) => x.meta.id === f.id) ? sheetSink() : {
    fail: toast,
    add: async ({ meta, blob }) => {
      const x = { ...meta, todo: null, title: null, folder: F.placeOf(f, todos), ...(f.dir && { dir: f.dir }) };
      await db.addFile(x, blob);
      putFiles([x]);
      render();
      return true;
    },
  };
  await takeFiles(list, to);
  toast(list.length === 1 ? `${said}: ${A.cleanName(list[0].name)}` : `${list.length} PDF estratti`);
}
function askOutOriginal(src, p, was, r, k) {
  const phone = p.repo === D.ID, o = { repo: p.repo, path: p.path, dir: p.path.slice(0, p.path.lastIndexOf('/') + 1), name: p.name }, done = (t) => { seaDid(t); if (peek.open) peekDid(t); };
  askBoth({
    title: 'Sostituire l’originale?', only: 'Tieni come copia nell’app', yes: 'Sostituisci', kept: 'L’originale non è cambiato: puoi tenere la copia nell’app.',
    text: `${k.it} è in ${src.origin.where}. ${phone ? `${k.before} di prima viene sostituit${k === EDITORS.img ? 'a' : 'o'}.` : 'La versione di prima resta nella cronologia del file.'}`,
    copy: async (did) => {
      if (!did) { await keepPages([r.file], null, 'Aggiunto'); return done('L’originale è rimasto com’era. La versione modificata è nell’app.'); }
      done('Originale aggiornato');
    },
    original: async () => {
      const x = await overwrite(o, originOf(p), was, r.file, r.uri), now = { ...x, name: p.name, dir: false };
      listChanged(src.origin.at, o.dir, p.name, now);
      const next = originalSource(src.origin.at, p.path, now);
      if (picked.has(src.origin.key)) repick(next.origin.pick());
      peekList = peekList.map((s) => (s === src ? next : s));
      if (peek.open && peekList[peekAt] === next) showPeek();
      if (!phone) resync();
    },
  });
}

/* ---------- tag dei file ---------- */
const tagLine = (tags) => { if (!tags?.length) return []; const s = el('span', 'tags'); s.append(...tags.map((t) => tintTag(el('span', 'tag', `#${t}`), t))); return [s]; };
const tagsInUse = () => T.union([...files.map((f) => f.tags), ...T.lists(), ...(tagJob ? [tagJob.picks.map((p) => p.name)] : [])]); // anche quelli appena scritti
const tintTag = (node, t) => { node.style.setProperty('--c', C.css(T.colorOf(t, tagsInUse))); return node; };
const nowFile = (f) => files.find((x) => x.id === f.id) ?? freshFiles.find((n) => n.meta.id === f.id)?.meta ?? f;
// x: { file } per una copia nell'app, { pick } per un originale.
const tagsOfItem = (x) => (x.pick ? T.of(x.pick.repo + x.pick.path) : nowFile(x.file).tags ?? []);
const tagsOfSource = (s) => tagsOfItem(s.origin ? { pick: s.origin.pick() } : { file: s.file });
// Una copia e il suo originale hanno sempre gli stessi tag. Risponde con la funzione che annulla.
function retag(items, add, del) {
  const keys = new Map(), ids = new Map();
  const origin = (key, x) => { if (!keys.has(key)) keys.set(key, { key, ...x }); };
  for (const x of items) {
    const tags = T.edit(tagsOfItem(x), add, del), f = x.file && nowFile(x.file);
    const src = x.pick ?? f?.src, key = src && src.repo + src.path;
    if (key) origin(key, { name: key.slice(key.lastIndexOf('/') + 1), size: src.size, time: src.time, tags, was: T.of(key) });
    for (const c of [...(f ? [f] : []), ...(key ? [...copiesOf(key), ...freshFiles.map((n) => n.meta).filter((m) => m.src && m.src.repo + m.src.path === key)] : [])]) if (!ids.has(c.id)) ids.set(c.id, { tags, was: c.tags ?? [] });
  }
  const put = (which) => {
    T.set([...keys.values()].map((k) => ({ ...k, tags: k[which] })));
    const on = inFiles();
    if (on) for (const k of keys.keys()) T.setInside(k, { ...T.insideOf(k), d: true, x: undefined });
    const next = (f) => { const t = ids.get(f.id)?.[which]; if (!t) return f; const { tags, ...rest } = f; return { ...rest, ...(t.length && { tags: t }), ...(on && { inside: { ...(f.inside?.w && { w: f.inside.w }), d: true } }) }; };
    for (const n of freshFiles) if (ids.has(n.meta.id)) n.meta = next(n.meta);
    atts = atts.map(next);
    const list = files.filter((f) => ids.has(f.id)).map(next);
    putFiles(list);
    serial(async () => { for (const f of list) await db.putFile(files.find((x) => x.id === f.id) ?? f); });
    renderTagFilter();
    render();
    if (sheet.open) renderAtts();
    redrawSea(true);
    if (peek.open && infoOpen) drawInfo();
    embedSoon();
  };
  put('tags');
  return () => put('was');
}
/* Tag scritti dentro i file (opzione avanzata). Si scrivono poco dopo ogni modifica; quelli che non si raggiungono, più tardi. */
const inFiles = () => localStorage.getItem('tag-nei-file') === 'si';
const EMBED_MAX = 25 * 2 ** 20, WHY = { format: 'questo formato non lo permette', odd: 'il file ha una struttura insolita', locked: 'il PDF è protetto', signed: 'il PDF è firmato', big: 'il file è troppo grande', GONE: 'il file non è più al suo posto', apk: 'per i file del telefono serve l’APK 1.25.0', net: 'il server non risponde', login: 'il server non è collegato' };
const whyNot = (c) => WHY[c] ?? (ORIGINAL_ERRORS[c] ? 'il file non si lascia modificare' : 'non ci riesco ora');
const sameIn = (f) => T.alike(f.tags, f.inside?.w);
// Da scrivere: gli originali, poi le copie. Le immagini dei todo (shot) restano fuori: l'app le tiene in un suo formato.
const embedList = (all) => [...T.behind().filter(([, , i]) => all || (i.d && !i.x)).map(([key]) => ({ key })), ...files.filter((f) => !f.gone && !f.shot && !sameIn(f) && (all || (f.inside?.d && !f.inside.x))).map((f) => ({ id: f.id }))];
let embedAt = 0, embedding = false, embedWhy = null, embedWait = 0;
function embedSoon(ms = 2500) { clearTimeout(embedAt); if (inFiles()) embedAt = setTimeout(() => embedAll().catch(console.warn), ms); }
async function embedAll() {
  if (embedding || !inFiles()) return;
  if (note || changing || tagger.open || queueOf.busy) return embedSoon(3000);
  if (!embedList().length) return embedRun(async () => true);
  await addJob('Scrivo i tag nei file', embedRun).over;
}
async function embedRun(tick) {
  if (embedding) return;
  embedding = true;
  embedWhy = null;
  const tried = new Set();
  let done = 0;
  try {
    for (let x; (x = embedList().find((i) => !tried.has(i.key ?? i.id)));) {
      if (note || changing || !inFiles()) break;
      if (!(await tick(tried.size, tried.size + embedList().filter((i) => !tried.has(i.key ?? i.id)).length, x.key ? Y.leafOf(x.key) : files.find((f) => f.id === x.id)?.name))) break;
      tried.add(x.key ?? x.id);
      drawEmbed(tried.size);
      try { await (x.key ? embedOriginal(x.key) : embedCopy(x.id)); done++; } catch (e) {
        console.warn(e);
        const code = e.code ?? 'FAILED';
        if (['format', 'odd', 'locked', 'signed', 'big'].includes(code)) { // inutile riprovare finché i tag non cambiano
          if (x.key) T.setInside(x.key, { ...T.insideOf(x.key), x: code }); else await serial(async () => keepInside(x.id, (i) => ({ ...i, x: code })));
        } else embedWhy = code;
      }
    }
  } finally {
    embedding = false;
    drawEmbed();
    if (done && !topDialog()) render();
    if (peek.open && infoOpen) drawInfo();
  }
  const left = embedList();
  if (!left.length) { embedWait = 0; return; }
  // Restano quelli che ora non si raggiungono: si riprova sempre più di rado, e a ogni avvio.
  embedSoon(left.some((i) => !tried.has(i.key ?? i.id)) ? 3000 : (embedWait = Math.min(36e5, (embedWait || 3e4) * 4)));
}
// Dentro serial.
async function keepInside(id, edit, more = {}, blob = null) {
  const f = files.find((x) => x.id === id);
  if (!f) return;
  const { inside: was, ...rest } = f, i = T.inside(edit(was ?? {})), next = { ...rest, ...(i && { inside: i }), ...more };
  if (blob) await db.addFile(next, blob); else await db.putFile(next);
  putFiles([next]);
}
const wrote = (tags, now) => (i) => ({ w: tags, ...(i.d && !T.alike(tags, now) && { d: true }) });
async function embedCopy(id) {
  const f = files.find((x) => x.id === id), tags = f.tags ?? [], old = await db.blob(id);
  if (!old) throw Object.assign(new Error('manca'), { code: 'odd' });
  const made = await E.embed(old, f, tags, f.inside?.w ?? []);
  await serial(async () => {
    const now = files.find((x) => x.id === id);
    if (!now || now.edited !== f.edited || now.size !== f.size) return; // cambiato intanto: al prossimo giro
    await keepInside(id, wrote(tags, now.tags), made ? { size: made.size, edited: Date.now() } : {}, made);
  });
}
async function embedOriginal(key) {
  const cut = key.indexOf('/'), id = key.slice(0, cut), p = key.slice(cut), dir = dirOf(p), name = p.slice(dir.length), phone = id === D.ID, no = (code) => { throw Object.assign(new Error(code), { code }); };
  if (!E.formatOf({ name })) no('format');
  if (phone ? !(D.available && D.state.write) : !S.account(id)) no(phone ? 'apk' : 'login');
  if (phone) { await D.refresh(); if (!D.state.granted) no('DENIED'); }
  const look = async () => (phone ? D.find(p) : (await S.folder(id, dir)).find((x) => !x.dir && x.name === name)), x = await look() ?? no('GONE');
  if (x.size > EMBED_MAX) no('big');
  const tags = T.of(key), blob = phone ? await D.read(p) : await S.download(id, p, x.size), made = await E.embed(blob, { name }, tags, T.insideOf(key)?.w ?? []), done = () => T.setInside(key, wrote(tags, T.of(key))(T.insideOf(key) ?? {}));
  if (!made) return done();
  // Le copie identiche all'originale lo restano. Delle altre si aggiorna solo il ricordo di com'era l'originale.
  const twins = new Set(), known = new Set();
  for (const f of copiesOf(key)) {
    const how = O.compare(f.src, x), b = await db.blob(f.id), twin = !!b && b.size === blob.size && await sameBytes(b, blob);
    if (twin) twins.add(f.id);
    if (twin || how === 'same') known.add(f.id);
  }
  let error = null, after = null;
  await manyOriginals(async () => {
    try {
      if (phone) after = await D.write(p, await A.toCache(made, A.cleanName(name)), x, true);
      else {
        const now = await look();
        if (!now || O.compare({ size: x.size, time: x.time, id: x.id }, now) !== 'same') no('NEWER');
        await S.update(id, p, made);
        after = await look() ?? no('GONE');
      }
      done();
      const at = phone ? PHONE : { id, name: libOf(id)?.name ?? 'Libreria', encrypted: !!libOf(id)?.encrypted }, was = picked.has(key), fresh = { ...x, ...after, name, dir: false };
      listChanged(at, dir, name, fresh);
      if (was) picked.set(key, pickOf(at, p, fresh));
    } catch (e) { error = e; }
  });
  if (error) throw error;
  await serial(async () => {
    for (const f of files.filter((c) => known.has(c.id))) {
      const src = O.clean({ ...f.src, size: after.size, time: after.time, id: after.id, skip: undefined });
      if (twins.has(f.id) && f.size === blob.size) await keepInside(f.id, wrote(tags, f.tags), { src, size: made.size, edited: Date.now() }, made);
      else { const next = { ...f, src }; await db.putFile(next); putFiles([next]); }
    }
  });
}
function drawEmbed(now) {
  $('tag-in').checked = inFiles();
  $('tag-in-more').hidden = !inFiles();
  if (!inFiles()) return;
  // Una copia e il suo originale contano per uno.
  const count = (list) => { const at = (i) => { const s = files.find((f) => f.id === i.id)?.src; return i.key ?? (s ? s.repo + s.path : i.id); }; return new Set(list.map(at)).size; };
  const wait = count(embedList()), old = count(embedList(true).filter((i) => { const s = i.key ? T.insideOf(i.key) : files.find((f) => f.id === i.id)?.inside; return !s?.d && !s?.x; })), no = count([...T.behind().filter(([, , i]) => i.x).map(([key]) => ({ key })), ...files.filter((f) => !f.gone && f.inside?.x && !sameIn(f))]);
  $('tag-in-state').textContent = [now ? `Scrivo i tag nei file, ne mancano ${wait}…` : wait ? `${files_(wait)} in attesa${embedWhy ? `: ${whyNot(embedWhy)}` : ''}. Riprovo da solo.` : 'Ogni nuovo tag viene scritto anche nel file.', no && `${files_(no)} no, perché il formato non lo permette o il file è protetto.`].filter(Boolean).join(' ');
  $('tag-in-all').hidden = !old || !!now;
  $('tag-in-all').textContent = `Scrivi anche ${old === 1 ? 'nel file già taggato' : `nei ${old} file già taggati`}`;
}
$('tag-in').onchange = () => { localStorage.setItem('tag-nei-file', $('tag-in').checked ? 'si' : 'no'); drawEmbed(); embedSoon(); };
$('tag-in-all').onclick = () => serial(async () => {
  for (const i of embedList(true)) if (i.key) T.setInside(i.key, { ...T.insideOf(i.key), d: true }); else await keepInside(i.id, (x) => ({ ...x, d: true }));
  drawEmbed();
  embedSoon(0);
});
// Per i dettagli dell'anteprima.
function insideText(s) {
  const f = s.file && nowFile(s.file), i = s.origin ? T.insideOf(s.origin.key) : f?.inside, now = tagsOfSource(s);
  if (f?.shot) return inFiles() && now.length ? 'Solo nell’app: è un’immagine del todo' : null;
  if (!inFiles() || (!now.length && !i)) return null;
  return T.alike(now, i?.w) ? 'Scritti anche nel file' : i?.x ? `Solo nell’app: ${whyNot(i.x)}` : i?.d ? 'Da scrivere nel file' : 'Solo nell’app';
}
const tagger = $('tagger');
let tagJob = null; // { items, did, picks: [{ name, was, on }] }, was e on: true, false o null (solo alcuni)
function openTags(items, did) {
  if (!items.length) return;
  const lists = items.map(tagsOfItem), all = T.union([...lists, ...files.filter((f) => !f.gone).map((f) => f.tags), ...T.lists()]);
  tagJob = { items, did, picks: all.map((name) => { const n = lists.filter((l) => T.has(l, name)).length, was = n === items.length ? true : n ? null : false; return { name, was, on: was }; }) };
  tagJob.picks.sort((a, b) => (a.was === false) - (b.was === false)); // prima quelli che hanno già
  $('tagger-title').textContent = items.length === 1 ? 'Tag del file' : `Tag di ${files_(items.length)}`;
  $('tagger-what').textContent = items.length === 1 ? items[0].pick?.name ?? nowFile(items[0].file).name : '';
  $('tagger-new').value = '';
  tinting(false);
  drawTagger();
  tagger.showModal();
  if (all.length) $('tagger-title').focus(); else $('tagger-new').focus();
}
function drawTagger() {
  const { picks } = tagJob;
  $('tagger-list').replaceChildren(...picks.map((p) => {
    const b = el('button', 'tag-pick', `#${p.name}`);
    b.type = 'button';
    tintTag(b, p.name);
    b.setAttribute('aria-pressed', p.on ?? 'mixed');
    b.onclick = () => { if (tinting()) return colorTag(p.name); p.on = p.on === true ? false : true; for (const x of $('tagger-list').children) if (x === b) x.setAttribute('aria-pressed', p.on); note(); };
    return b;
  }));
  $('tagger-tint').hidden = !picks.length;
  const note = () => { $('tagger-note').textContent = tinting() ? 'Tocca un tag per scegliere il suo colore.' : picks.some((p) => p.on === null) ? 'Quelli tratteggiati li hanno solo alcuni dei file.' : ''; };
  note();
}
const tinting = (on) => { if (on !== undefined) { $('tagger-tint').setAttribute('aria-pressed', on); $('tagger-tint').textContent = on ? 'Fine colori' : 'Cambia colori'; } return $('tagger-tint').getAttribute('aria-pressed') === 'true'; };
$('tagger-tint').onclick = () => { tinting(!tinting()); drawTagger(); };
function colorTag(t) {
  const now = T.colorOf(t, tagsInUse), used = new Map(tagsInUse().filter((x) => x !== t).map((x) => [T.colorOf(x, tagsInUse), x]));
  $('colors-title').textContent = `Colore di #${t}`;
  $('colors-note').textContent = 'I colori con il punto sono già di altri tag: puoi usarli lo stesso.';
  $('color-list').replaceChildren(...Array.from({ length: C.SIZE }, (_, c) => {
    const b = el('button', 'swatch'), other = used.get(c);
    b.type = 'button';
    b.style.setProperty('--c', C.css(c));
    b.setAttribute('aria-pressed', c === now);
    b.setAttribute('aria-label', C.nameOf(c) + (other ? `, usato da #${other}` : ''));
    if (other) b.classList.add('taken');
    b.onclick = () => {
      colors.close();
      T.paint(t, c);
      drawTagger();
      render();
      if (sheet.open) renderAtts();
      redrawSea(true);
      if (peek.open && infoOpen) drawInfo();
    };
    return b;
  }));
  colors.showModal();
}
function addTag() {
  const list = $('tagger-new').value.split(',').map(T.name).filter(Boolean);
  for (const name of list) {
    const p = tagJob.picks.find((x) => T.has([x.name], name));
    if (p) p.on = true; else tagJob.picks.unshift({ name, was: false, on: true });
  }
  $('tagger-new').value = '';
  if (list.length) drawTagger();
}
$('tagger-add').onclick = () => { addTag(); $('tagger-new').focus(); };
$('tagger-new').onkeydown = (e) => { if (e.key === 'Enter' && $('tagger-new').value.trim()) { e.preventDefault(); addTag(); } };
$('tagger-no').onclick = () => tagger.close();
$('tagger-form').onsubmit = (e) => {
  e.preventDefault();
  addTag();
  const { items, did, picks } = tagJob, add = picks.filter((p) => p.on === true && p.was !== true).map((p) => p.name), del = picks.filter((p) => p.on === false && p.was !== false).map((p) => p.name);
  const full = items.filter((x) => tagsOfItem(x).filter((t) => !T.has(del, t)).length + add.filter((t) => !T.has(tagsOfItem(x), t)).length > T.MAX).length;
  if (full) return void ($('tagger-note').textContent = `Un file può avere al massimo ${T.MAX} tag.`);
  tagger.close();
  if (!add.length && !del.length) return;
  const back = retag(items, add, del);
  did(items.length === 1 ? 'Tag aggiornati' : `Tag aggiornati in ${files_(items.length)}`, back);
};
const tagPeek = () => {
  const s = peekList[peekAt];
  openTags([s.origin ? { pick: s.origin.pick() } : { file: s.file }], (text, back) => { peekDid(text, () => { peekDid(''); back(); }); });
};

/* ---------- copie e originali ---------- */
const libNames = new Map(); // librerie Seafile viste in questa sessione: { name, encrypted }
const libOf = (id) => libNames.get(id) ?? X.all().find((l) => l.id === id);
// Nextcloud è una libreria sola, che si chiama come il servizio.
const cloudPath = (id) => (S.serviceOf(id) === 'nextcloud' ? ['Nextcloud'] : ['Seafile', libOf(id)?.name]);
const cloudPlace = (at) => (S.serviceOf(at.id) === 'nextcloud' ? '' : `${S.nameOf(at.id)} `);
// "su Seafile", "su Seafile e Nextcloud". keys: id di librerie, anche con il percorso.
const onCloud = (keys) => `su ${[...new Set(keys.filter((k) => !k.startsWith(`${D.ID}/`) && k !== D.ID).map(S.nameOf))].join(' e ')}`;
// Cosa succede a quello che si elimina su un server.
const binText = (keys) => {
  const list = keys.filter((k) => !k.startsWith(`${D.ID}/`) && k !== D.ID), no = list.filter((k) => !S.hasTrash(k));
  return `Quelli ${onCloud(list)} spariscono anche dagli altri dispositivi e per chi li condivide${no.length === list.length ? ', e si eliminano per sempre' : `, e restano nel cestino del server${no.length ? ', tranne su Nextcloud, che non ne ha uno' : ''}`}.`;
};
function originText(f) {
  const { repo: r, path: p } = f.src, parts = p.split('/').filter(Boolean), last = parts.pop();
  return [...(r === D.ID ? [D.NAME] : cloudPath(r)), ...parts, A.cleanName(last) !== f.name && last].filter(Boolean).join(' / ');
}
// L'originale da modificare insieme alla copia. null se non si conosce, non c'è più o da qui non si può cambiare.
function originalOf(f) {
  const s = f?.src, phone = s?.repo === D.ID;
  if (!s || f.shot || sheet.open || linkedFile(f) || checks.get(f.id)?.kind === 'missing' || !(phone ? D.available && D.state.granted && D.state.edit : S.account(s.repo))) return null;
  const cut = s.path.lastIndexOf('/') + 1, name = s.path.slice(cut), now = checks.get(f.id)?.x ?? s, at = phone ? PHONE : { id: s.repo, name: libOf(s.repo)?.name ?? (S.serviceOf(s.repo) === 'nextcloud' ? 'Nextcloud' : 'Libreria'), encrypted: !!libOf(s.repo)?.encrypted };
  return { repo: s.repo, path: s.path, dir: s.path.slice(0, cut), name, source: originalSource(at, s.path, { name, dir: false, size: now.size, time: now.time, id: s.id }) };
}
const alsoText = (list, verb) => {
  const n = new Set(list.map(originalOf).filter(Boolean).map((o) => o.repo + o.path)), phone = [...n].some((k) => k.startsWith(`${D.ID}/`)), server = [...n].some((k) => !k.startsWith(`${D.ID}/`));
  if (!n.size) return null;
  return [`${verb} anche ${n.size === 1 ? '1 originale' : `${n.size} originali`}`, verb === 'Elimina'
    ? [phone && (D.state.trash ? 'Quelli del telefono restano 30 giorni nel cestino.' : 'Quelli del telefono si eliminano per sempre.'), server && binText([...n])].filter(Boolean).join(' ')
    : [phone && (server ? 'Cambiano sul telefono' : 'Sul telefono'), server && `${phone ? 'e' : 'Cambiano'} ${onCloud([...n])}, anche per chi li condivide`].filter(Boolean).join(' ') + '.'];
};
const alsoEnd = (n, bad) => (!n ? '' : bad.length ? `. Originali non riusciti: ${bad[0] ? `${bad.length}. ${originalText(bad[0])}` : 'riprova tra poco.'}` : n === 1 ? ', con l’originale' : ', con gli originali');

// "Solo la copia" o "Anche l'originale". j: { title, text, late, original() -> annulla, copy(annulla) }
const both = $('both');
let bothJob = null;
function askBoth(j) {
  bothJob = j;
  $('both-title').textContent = j.title;
  $('both-text').textContent = j.text;
  $('both-yes').classList.toggle('danger', !!j.late);
  $('both-no').hidden = !!j.kept; // è già salvata: non c'è niente da annullare
  $('both-only').hidden = !j.copy; // senza: una domanda sola
  $('both-only').textContent = j.only ?? 'Solo la copia qui';
  $('both-yes').textContent = j.yes ?? 'Anche l’originale';
  $('both-error').hidden = true;
  $('both-busy').textContent = '';
  for (const b of ['only', 'yes', 'no']) $(`both-${b}`).disabled = false;
  both.showModal();
  $('both-title').focus();
}
$('both-form').onsubmit = (e) => { e.preventDefault(); if ($('both-only').disabled || !bothJob.copy) return; const j = bothJob; both.close(); j.copy(null); };
$('both-no').onclick = () => both.close();
both.oncancel = (e) => { if ($('both-no').disabled) e.preventDefault(); }; // l'originale sta cambiando
$('both-yes').onclick = async () => {
  const j = bothJob, fail = (t) => { $('both-error').textContent = t; $('both-error').hidden = false; };
  if (j.other) { both.close(); return j.other(); }
  for (const b of ['only', 'yes', 'no']) $(`both-${b}`).disabled = true;
  $('both-error').hidden = true;
  $('both-busy').textContent = 'Cambio l’originale…';
  let undo = null, error = null;
  await manyOriginals(async () => { try { undo = await j.original(); } catch (e) { console.warn(e); error = e; } });
  $('both-busy').textContent = '';
  for (const b of ['only', 'yes', 'no']) $(`both-${b}`).disabled = false;
  if (error) return fail(`${originalText(error)} ${j.kept ?? 'La copia non è cambiata.'}`);
  both.close();
  j.copy(undo ?? (() => {}));
};
const undoOriginal = (fn) => () => manyOriginals(async () => { try { await fn(); } catch (e) { console.warn(e); toast(`Originale: ${originalText(e)}`); } });
function askDelete(f, copy) {
  const o = originalOf(f);
  if (!o) return copy(null);
  askBoth({
    title: `Eliminare "${f.name}"?`, late: true, copy,
    text: `L’originale è in ${o.source.origin.where}${o.name === f.name ? '' : ` e si chiama "${o.name}"`}.${checks.get(f.id)?.kind === 'changed' ? ' È cambiato dopo che l’hai copiato.' : ''} Se elimini anche quello: ${o.source.origin.trash().replace(/^./, (c) => c.toLowerCase())}`,
    original: async () => { const back = await o.source.origin.remove(); return back && undoOriginal(back); },
  });
}
function askRename(f, old, copy) {
  const o = originalOf(f), name = o && A.cleanName(stem(f.name) + extension(o.name), 200);
  if (!o || name === o.name) return copy();
  askBoth({
    title: `Rinominare in "${f.name}"?`, copy, text: `L’originale è in ${o.source.origin.where}${o.name === old ? '' : ` e si chiama "${o.name}"`}.`,
    original: async () => { const got = await o.source.origin.rename(name); toast(got === name ? 'Rinominati copia e originale' : `L’originale ora si chiama "${got}"`); },
  });
}

/* A ogni apertura di una relazione si guarda se gli originali sono ancora quelli copiati. Niente cambia da solo. */
// checks: id della copia -> { kind: changed | missing | moved, x: l'originale di ora, quiet: avviso ignorato, from }
let checks = new Map(), checkedFor = null, checkRun = 0, checkState = null; // checkState: { busy, left: motivo -> quanti, at }
function endCheck() {
  if (checkedFor === null) return;
  checkedFor = null;
  checkState = null;
  checkRun++;
  checks = new Map();
}
const withSrc = () => markable().filter((f) => f.src && !f.shot && !linkedFile(f)); // le cartelle sincronizzate si controllano intere
const dirOf = (p) => p.slice(0, p.lastIndexOf('/') + 1);
async function checkOriginals() {
  const run = ++checkRun, live = () => run === checkRun, list = withSrc(), left = new Map(), next = new Map(), facts = [];
  if (checkedFor !== inside) checks = new Map();
  checkedFor = inside;
  checkLinks(inside);
  checkState = markable().some((f) => !f.shot) ? { busy: true, left } : null;
  if (!checkState) return;
  const skip = (why, l) => { if (l.length) left.set(why, (left.get(why) ?? 0) + l.length); };
  const judge = async (f, x, bytes) => {
    if (!x) return void next.set(f.id, { kind: 'missing', search: true, quiet: f.src.skip === 'gone' });
    let r = O.compare(f.src, x);
    if (r === 'maybe') r = bytes && await sameBytes(await bytes(), await blobOf(f)) ? 'same' : 'changed';
    if (r === 'changed') next.set(f.id, { kind: 'changed', x, quiet: f.src.skip === O.mark(x) });
    else if (f.src.skip || f.src.time !== x.time || (x.id && !f.src.id)) facts.push([f, O.clean({ repo: f.src.repo, path: f.src.path, size: x.size, time: x.time, id: x.id ?? f.src.id })]);
  };
  const phone = async () => {
    const mine = list.filter((f) => f.src.repo === D.ID);
    if (!D.available) return skip('I file del telefono si controllano solo nell’app Android', mine);
    await D.refresh();
    if (!D.state.granted) return skip('Manca l’accesso ai file del telefono', mine);
    if (D.state.error || !D.state.ready) return skip('Non riesco a leggere i file del telefono', mine);
    for (const f of mine) {
      if (!D.mounted(f.src.path)) { skip('La scheda SD non c’è', [f]); continue; }
      if (D.isHidden(f.src.path) && !(hiddenOn() && D.state.hidden)) { skip('È tra i file nascosti, che ora non si leggono', [f]); continue; }
      try { await judge(f, D.find(f.src.path), () => D.read(f.src.path)); } catch (e) { console.warn(e); skip('Non riesco a leggere i file del telefono', [f]); }
    }
  };
  // Solo una risposta del server che elenca la cartella, o dice che non esiste, vale come "non c'è più".
  const server = async () => {
    const mine = list.filter((f) => f.src.repo !== D.ID);
    if (!mine.length && !S.account()) return;
    for (const [name, l] of Map.groupBy(mine.filter((f) => !S.account(f.src.repo)), (f) => S.nameOf(f.src.repo))) skip(`${name} non è collegato`, l);
    if (!S.account()) return;
    X.load().then(() => { if (live()) render(); });
    const on = mine.filter((f) => S.account(f.src.repo));
    if (!on.length) return;
    const why = (e, name) => ({ net: `${name} non risponde`, login: `L’accesso a ${name} non è più valido`, password: 'La libreria cifrata è chiusa: aprila da "Aggiungi file"', denied: `${name} non dà il permesso di leggere la cartella`, closed: `${name} è in manutenzione` }[e?.code] ?? `${name} non ha risposto bene`), nameOf = (f) => S.nameOf(f.src.repo);
    let libs;
    let down;
    try { const l = await S.libraries(); libs = new Map(l.map((x) => [x.id, x])); down = new Map(l.failed.map((x) => [x.service, x.error])); } catch (e) { console.warn(e); for (const [name, l] of Map.groupBy(on, nameOf)) skip(why(e, name), l); return; }
    for (const [name, l] of Map.groupBy(on.filter((f) => down.has(S.serviceOf(f.src.repo))), nameOf)) skip(why(down.get(S.serviceOf(l[0].src.repo)), name), l);
    for (const [id, l] of libs) libNames.set(id, l);
    for (const [name, l] of Map.groupBy(on.filter((f) => !libs.has(f.src.repo) && !down.has(S.serviceOf(f.src.repo))), nameOf)) skip(name === 'Nextcloud' ? 'Il file viene da un altro accesso a Nextcloud' : 'La libreria non è tra quelle di questo accesso a Seafile', l);
    const dirs = [...Map.groupBy(on.filter((f) => libs.has(f.src.repo)), (f) => f.src.repo + dirOf(f.src.path)).values()];
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let l; live() && (l = dirs.shift());) {
        const { repo: r, path: p } = l[0].src;
        let all;
        try { all = new Map((await S.folder(r, dirOf(p))).filter((x) => !x.dir).map((x) => [x.name, { ...x, id: typeof x.id === 'string' ? x.id : null }])); } catch (e) {
          if (e.code !== 'gone') { console.warn(e); skip(why(e, nameOf(l[0])), l); continue; }
          all = new Map();
        }
        for (const f of l) {
          const x = all.get(f.src.path.slice(dirOf(f.src.path).length));
          try { await judge(f, x, x?.size <= 100 * 1024 && (() => S.download(r, f.src.path, x.size))); } catch (e) { console.warn(e); skip(why(e, nameOf(f)), [f]); }
        }
      }
    }));
  };
  const show = (part_) => part_().catch((e) => console.warn(e)).then(() => { if (!live()) return; checks = new Map(next); render(); });
  await Promise.all([show(phone), show(server)]);
  if (!live()) return;
  const same = (f) => { const now = files.find((x) => x.id === f.id); return now?.src && now.src.repo === f.src.repo && now.src.path === f.src.path ? now : null; };
  if (facts.length) await serial(async () => { const l = facts.map(([f, src]) => { const now = same(f); return now && { ...now, src }; }).filter(Boolean); for (const f of l) await db.putFile(f); putFiles(l); });
  // Quelli che mancano si cercano altrove, e così anche gli originali delle copie senza provenienza.
  const lost = list.filter((f) => next.get(f.id)?.kind === 'missing');
  if (lost.length || markable().some((f) => !f.src && !f.shot)) {
    if (lost.some((f) => f.src.repo !== D.ID)) { while (syncing) await syncing; await resync(); }
    while (relinking) await new Promise((r) => setTimeout(r, 100));
    await relink(true).catch(console.warn);
  }
  if (!live()) return;
  for (const f of lost) {
    const now = files.find((x) => x.id === f.id);
    if (now?.src && !same(f)) next.set(f.id, { kind: 'moved', from: originText(f), old: f.src.path.split('/').at(-1) });
    else next.get(f.id).search = false;
  }
  for (const f of list) if (next.get(f.id)?.kind === 'changed' && !same(f)) next.delete(f.id);
  checks = new Map(next);
  checkState = { busy: false, left, at: Date.now() };
  render();
}
function renderCheck(list) {
  const s = checkState, on = list.map((f) => checks.get(f.id)).filter((c) => c && !c.quiet), n = (k) => on.filter((c) => c.kind === k).length, [a, b, c] = ['changed', 'missing', 'moved'].map(n);
  const news = [a && (a === 1 ? '1 originale è cambiato' : `${a} originali sono cambiati`), b && (b === 1 ? '1 originale non c’è più' : `${b} originali non ci sono più`), c && (c === 1 ? '1 originale è stato spostato' : `${c} originali sono stati spostati`)].filter(Boolean);
  const left = s ? [...s.left].map(([why, k]) => `${why}: ${k === 1 ? '1 originale non controllato' : `${k} originali non controllati`}.`) : [], known = list.some((f) => f.src && !f.shot);
  const text = [news.length && `${news.join(', ')}.`, ...(part === 'file' ? left : []), s?.busy && known ? 'Controllo gli originali…' : part === 'file' && s && known && !news.length && !left.length && `Originali controllati alle ${new Date(s.at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}: nessuna novità.`].filter(Boolean).join(' ');
  $('d-check').hidden = !text || (part !== 'file' && !news.length);
  $('d-check-text').textContent = text;
  const go = $('d-check-go');
  go.hidden = part === 'file' && (a < 2 || !!marks);
  go.textContent = part === 'file' ? `Aggiorna ${a} copie` : 'Vedi i file';
  go.onclick = () => { if (part !== 'file') { part = 'file'; cwd = null; return render(); } updateCopies(list.filter((f) => { const k = checks.get(f.id); return k?.kind === 'changed' && !k.quiet; })); };
}
const updating = new Set();
function differs(f) {
  const c = checks.get(f.id);
  if (!c || c.quiet || !f.src) return null;
  const box = el('div', 'differs'), chip = (text, act) => { const b = el('button', 'chip', text); b.type = 'button'; b.disabled = updating.has(f.id); b.onclick = act; if (!marks) box.append(b); };
  const ignore = (what) => chip('Ignora', () => serial(async () => {
    const now = files.find((x) => x.id === f.id);
    if (!now?.src) return;
    const next = { ...now, src: { ...now.src, skip: what } };
    await db.putFile(next);
    putFiles([next]);
    checks.set(f.id, { ...c, quiet: true });
    render();
  }));
  if (c.kind === 'changed') {
    box.append(el('p', '', `L’originale è cambiato${c.x.time ? `: ora è del ${new Date(c.x.time * 1000).toLocaleString('it-IT', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}, ${A.fmtSize(c.x.size)}.`));
    chip(updating.has(f.id) ? 'Aggiorno…' : 'Aggiorna la copia', () => updateCopies([f]));
    ignore(O.mark(c.x));
  } else if (c.kind === 'missing') {
    box.append(el('p', '', c.search ? 'L’originale non è più al suo posto. Lo cerco…' : 'L’originale non c’è più, e non lo trovo altrove. La copia qui resta.'));
    if (!c.search) ignore('gone');
  } else {
    const name = f.src.path.split('/').at(-1), to = A.cleanName(name), renamed = name !== c.old;
    box.append(el('p', 'calm', `L’originale è stato ${renamed ? 'spostato o rinominato' : 'spostato'}. Prima era in ${c.from}${c.from.endsWith(c.old) ? '' : ` / ${c.old}`}.`));
    if (renamed && f.name === A.cleanName(c.old) && to !== f.name) chip('Rinomina anche la copia', () => { const back = changeFiles([f], (x) => ({ ...x, name: to })); toast('1 file rinominato', back); });
  }
  return box;
}
const updateCopies = (list) => addJob(`Aggiorno ${list.length === 1 ? '1 copia' : `${list.length} copie`}`, (tick) => refreshCopies(list, tick));
async function refreshCopies(list, tick) {
  const todo = list.filter((f) => !updating.has(f.id)), backs = [], bad = [];
  for (const f of todo) updating.add(f.id);
  render();
  for (const [i, f] of todo.entries()) {
    const c = checks.get(f.id);
    if (!(await tick(i, todo.length, f.name))) { for (const x of todo.slice(i)) updating.delete(x.id); break; }
    try {
      if (c?.kind !== 'changed') continue;
      if (c.x.size > S.maxSize({ id: f.src.repo, encrypted: !!libOf(f.src.repo)?.encrypted }, A.MAX)) throw Object.assign(new Error('grande'), { big: true });
      const { meta, blob } = await A.fromFile(await readOriginal({ repo: f.src.repo, path: f.src.path, size: c.x.size })), old = await db.blob(f.id);
      await serial(async () => {
        const now = files.find((x) => x.id === f.id);
        if (!now?.src || now.src.path !== f.src.path || now.src.repo !== f.src.repo) return;
        const { inside: _, ...kept } = now, i = T.insideOf(f.src.repo + f.src.path), next = { ...kept, ...(i && { inside: i }), size: meta.size, type: meta.type, src: O.clean({ ...now.src, size: meta.size, time: c.x.time, id: c.x.id, skip: undefined }) };
        await db.addFile(next, blob);
        putFiles([next]);
        checks.delete(f.id);
        backs.push(() => serial(async () => {
          const last = files.find((x) => x.id === f.id);
          if (!last || !old) return;
          const was = { ...last, size: now.size, type: now.type, src: now.src };
          await db.addFile(was, old);
          putFiles([was]);
          checks.set(f.id, c);
          render();
        }));
      });
    } catch (e) { console.warn(e); bad.push(e); } finally { updating.delete(f.id); }
  }
  render();
  const why = bad.length && (bad[0].big || bad[0] instanceof RangeError ? 'L’originale ora è troppo grande.' : seaText(bad[0]));
  const text = [backs.length && (backs.length === 1 ? 'Copia aggiornata' : `${backs.length} copie aggiornate`), bad.length && `${files_(bad.length)} no. ${why}`].filter(Boolean).join('. ') || 'Niente da aggiornare', undo = backs.length ? () => { for (const b of backs) b(); } : undefined;
  toast(text, undo);
  return { text, bad: bad.length };
}

/* ---------- cartelle sincronizzate (il confronto è in sync.js) ---------- */
// at: { rel, id }, la relazione e la cartella legata. Le modifiche nascono sempre da un solo lato; l'altro cambia solo se l'utente dice di sì.
const relFiles = (rel) => files.filter((f) => F.placeOf(f, todos) === rel);
const linkOf = (rel, dir) => (rel && dir ? Y.rootOf(dirsOf(rel), dir) : null);
const linkedFile = (f) => (f ? linkOf(F.placeOf(f, todos), f.dir) : null);
const rootNow = (at) => dirsOf(at.rel).find((d) => d.id === at.id && d.link);
const onPhone = (l) => l.repo === D.ID;
const sideName = (l) => (onPhone(l) ? 'sul telefono' : `su ${S.nameOf(l.repo)}`);
const upper = (t) => t[0].toUpperCase() + t.slice(1);
const sideOf = (l) => (onPhone(l) ? 'telefono' : S.nameOf(l.repo));
const linkWhere = (l) => [...(onPhone(l) ? [D.NAME] : cloudPath(l.repo)), ...l.path.split('/')].filter(Boolean).join(' / ');
const tooBig = (l) => (x) => x.size > S.maxSize({ id: l.repo, encrypted: !!libOf(l.repo)?.encrypted }, A.MAX);
const safeName = (n) => A.cleanName(n, 120);
const LINK_ERRORS = { gone: 'La cartella non è più al suo posto. Forse è stata spostata, rinominata o eliminata.', DENIED: 'Manca l’accesso ai file del telefono: si dà da "Aggiungi file".', FAILED: 'Non riesco a leggere i file del telefono.', CARD: 'La scheda SD non c’è.', login: 'Il server non è collegato. Entra da "Aggiungi file".', password: 'La libreria cifrata è chiusa: aprila da "Aggiungi file".', APK: 'Per creare file e spostare cartelle sul telefono serve l’APK 1.28.0: lo trovi in Impostazioni.', WAIT: 'Prima serve la cartella che lo contiene.', web: 'Le cartelle del telefono si sincronizzano solo nell’app Android.' };
const linkError = (e) => LINK_ERRORS[e?.code] ?? (e?.name === 'QuotaExceededError' ? 'Lo spazio per l’app è finito.' : originalText(e));

const sides = new Map(), derived = new Map(); // id della cartella legata -> com'è di là { there, busy, error, at, rev }, e il confronto già fatto
let linking = false; // si sta allineando: una cartella alla volta
function linkState(rel, root) {
  const s = sides.get(root.id), had = derived.get(root.id);
  if (had && had.files === files && had.folders === folders && had.todos === todos && had.there === s?.there && had.rev === s?.rev) return had.out;
  const mine = relFiles(rel), dirs = dirsOf(rel), out = { clash: new Map(), ops: [], maybe: [], fix: [], big: 0, ...(s?.there && Y.pull(root, dirs, mine, s.there, tooBig(root.link))) };
  out.push = Y.push(root, dirs, mine).filter((o) => !(o.k === 'upd' && out.clash.has(o.id)));
  out.news = out.ops.filter((o) => !o.quiet);
  out.mine = out.push.filter((o) => !o.in);
  derived.set(root.id, { files, folders, todos, there: s?.there, rev: s?.rev, out });
  return out;
}
// Cambia il legame, e se serve le cartelle (edit le restituisce nuove) e i file, tutto insieme.
const linkEdit = (at, edit) => serial(async () => {
  const f = folders.find((x) => x.id === at.rel), d = rootNow(at);
  if (!d) return;
  const link = { ...d.link, base: Object.fromEntries(Object.entries(d.link.base).map(([r, e]) => [r, { ...e }])), solo: [...d.link.solo] }, dirs = await edit(link, f.dirs) ?? f.dirs;
  const next = { ...f, dirs: dirs.map((x) => (x.id === d.id ? { ...x, link } : x)) };
  await db.putFolder(next);
  folders = folders.map((x) => (x.id === next.id ? next : x));
});
async function readThere(l) {
  if (onPhone(l) && !D.available) throw Object.assign(new Error('web'), { code: 'web' });
  if (!onPhone(l) && !S.account(l.repo)) throw new S.SeaError('login');
  if (!onPhone(l) && !libOf(l.repo)) for (const x of await S.libraries()) libNames.set(x.id, x);
  const there = { files: new Map(), dirs: new Set() };
  for (const x of onPhone(l) ? await D.under(l.path) : await S.under(l.repo, l.path)) {
    if (`/${x.rel}`.includes('/.')) continue; // i nascosti restano fuori
    if (x.dir) there.dirs.add(`${x.rel}/`); else there.files.set(x.rel, { size: x.size, time: x.time, id: x.id });
  }
  return there;
}
async function lookThere(at) {
  const root = rootNow(at), s = { rev: 0, ...sides.get(at.id) };
  if (!root || s.busy) return;
  Object.assign(s, { busy: true, error: null });
  sides.set(at.id, s);
  render();
  const l = root.link, read = (rel, x) => readOriginal({ repo: l.repo, path: l.path + rel, size: x.size }), put = async (edit) => { await linkEdit(at, edit); s.rev++; };
  try {
    s.there = await readThere(l);
    s.rev++;
    // Stessa dimensione ma altra data: decide il contenuto.
    for (const m of linkState(at.rel, rootNow(at)).maybe) {
      const f = files.find((x) => x.id === m.id);
      m.x.diff = !(f && Y.version(f) === root.link.base[m.rel]?.v && await sameBytes(await read(m.rel, m.x), await blobOf(f)));
      if (!m.x.diff) await put((k) => { const e = k.base[m.rel]; if (e) Object.assign(e, { t: m.x.time, h: m.x.id }); });
    }
    s.rev++;
    const { fix } = linkState(at.rel, rootNow(at));
    if (fix.length) await put((k) => { for (const fn of fix) fn(k.base); });
    // Quello che c'è già, uguale, dai due lati si abbina da solo.
    const ours = () => Y.push(rootNow(at), dirsOf(at.rel), relFiles(at.rel));
    if (ours().some((o) => o.k === 'mkdir')) await put((k, dirs) => {
      for (const o of ours().filter((x) => x.k === 'mkdir')) {
        const d = dirs.find((x) => x.id === o.id), up_ = d.parent === at.id ? '' : Y.whereIs(k.base).get(d.parent), r = `${up_}${d.name}/`;
        if (up_ !== undefined && s.there.dirs.has(r) && !k.base[r]) k.base[r] = { i: d.id, u: d.parent, n: d.name };
      }
    });
    for (const o of ours().filter((x) => x.k === 'up')) {
      const { base } = rootNow(at).link, f = files.find((x) => x.id === o.id), up_ = f.dir === at.id ? '' : Y.whereIs(base).get(f.dir), r = `${up_}${f.src?.repo === l.repo && A.cleanName(Y.leafOf(f.src.path)) === f.name ? Y.leafOf(f.src.path) : f.name}`, x = s.there.files.get(r);
      if (up_ === undefined || !x || base[r] || x.size !== f.size) continue;
      const known = f.src?.repo === l.repo && f.src.path === l.path + r && !f.edited && O.compare(f.src, x) === 'same';
      if (known || await sameBytes(await read(r, x), await blobOf(f))) await put((k) => { k.base[r] = { i: f.id, u: f.dir, n: f.name, v: Y.version(f), s: x.size, t: x.time, h: x.id }; });
    }
    s.at = Date.now();
  } catch (e) { console.warn(e); s.error = e; if (e.code === 'gone') s.there = null; } finally {
    s.busy = false;
    s.rev++;
    render();
  }
}

/* Da qui a di là. Si controlla prima com'è adesso: quello che è cambiato di là nel frattempo non si tocca. */
async function sendLink(at, keys, tick) {
  const s = sides.get(at.id) ?? { rev: 0 }, bad = [], failed = new Set(), l = rootNow(at).link, phone = onPhone(l), abs = (r) => l.path + r, place = phone ? PHONE : { id: l.repo, name: libOf(l.repo)?.name ?? 'Libreria', encrypted: !!libOf(l.repo)?.encrypted };
  const there = await readThere(l), no = (code) => { throw Object.assign(new Error(code), { code }); };
  sides.set(at.id, Object.assign(s, { there, error: null, rev: s.rev + 1 }));
  let n = 0, stay = 0;
  const list = () => Y.push(rootNow(at), dirsOf(at.rel), relFiles(at.rel)), total = list().filter((o) => keys.has(o.key) || keys.has(o.in)).length;
  const edit = async (fn) => { await linkEdit(at, fn); s.rev++; };
  const where = (id, base) => (id === at.id ? '' : Y.whereIs(base).get(id)) ?? no('WAIT');
  const same = (e, x) => { const how = O.compare({ size: e.s, time: e.t, id: e.h }, x); return how === 'same' || (how === 'maybe' && x.diff === false); };
  // Stessa dimensione ma altra data: è ancora lui se è uguale alla copia appena tolta.
  const asBefore = async (r, e, x) => { const b = O.compare({ size: e.s, time: e.t, id: e.h }, x) === 'maybe' && await db.blob(e.i); return !!b && sameBytes(await readOriginal({ repo: l.repo, path: abs(r), size: x.size }), b); };
  const fresh = async (r) => { const x = (await S.folder(l.repo, abs(Y.upOf(r)))).find((y) => !y.dir && y.name === Y.leafOf(r)) ?? no('GONE'); return { size: x.size, time: x.time, id: typeof x.id === 'string' ? x.id : null }; };
  const setSrc = async (id, r, x) => { const f = files.find((y) => y.id === id); if (!f) return; const next = { ...f, src: O.clean({ repo: l.repo, path: abs(r), size: x.size, time: x.time, id: x.id }) }; await db.putFile(next); putFiles([next]); };
  // Un file o una cartella ha già cambiato posto di là.
  const moved = async (from, to) => {
    const dir = from.endsWith('/');
    for (const r of [...there.files.keys()].filter((r) => (dir ? r.startsWith(from) : r === from))) { const x = there.files.get(r), t = to + r.slice(from.length); there.files.delete(r); there.files.set(t, x); follow(l.repo, abs(r), l.repo, abs(t)); if (!dir) { listChanged(place, abs(Y.upOf(r)), Y.leafOf(r), null); listChanged(place, abs(Y.upOf(t)), null, { ...x, name: Y.leafOf(t), dir: false }); } }
    for (const r of [...there.dirs].filter((r) => dir && r.startsWith(from))) { there.dirs.delete(r); there.dirs.add(to + r.slice(from.length)); }
    for (const k of [...keys]) if (dir && k.startsWith(`del ${from}`)) { keys.delete(k); keys.add(`del ${to}${k.slice(4 + from.length)}`); }
    await edit((k) => { k.base = Y.reroute(k.base, from, to); });
  };
  const run = {
    mkdir: async (o, base) => {
      const d = dirsOf(at.rel).find((x) => x.id === o.id), up_ = where(d.parent, base), name = safeName(d.name), free = there.dirs.has(`${up_}${name}/`) && !base[`${up_}${name}/`]?.i;
      const r = `${up_}${free ? name : await (phone ? D.mkdir(abs(up_), name) : S.mkdir(l.repo, abs(up_), name))}/`;
      there.dirs.add(r);
      await edit((k) => { k.base[r] = { i: d.id, u: d.parent, n: d.name }; });
    },
    mvdir: async (o, base) => {
      const d = dirsOf(at.rel).find((x) => x.id === o.id), e = base[o.rel], up_ = where(d.parent, base), name = e.n === d.name ? Y.leafOf(o.rel) : safeName(d.name), to = `${up_}${name}/`;
      if (to !== o.rel) {
        if (there.dirs.has(to) && to.toLowerCase() !== o.rel.toLowerCase()) no('EXISTS');
        if (phone) { await D.moveDir(abs(o.rel), abs(to)); await moved(o.rel, to); } else {
          let now = o.rel;
          if (up_ !== Y.upOf(now)) {
            const mid = `${up_}${Y.leafOf(now)}/`;
            if (there.dirs.has(mid)) no('EXISTS');
            await S.moveDir(l.repo, abs(Y.upOf(now)), Y.leafOf(now), abs(up_));
            await moved(now, mid);
            now = mid;
          }
          if (now !== to) await moved(now, `${up_}${await S.renameDir(l.repo, abs(now), name)}/`);
        }
      }
      await edit((k) => { const x = k.base[Y.whereIs(k.base).get(o.id)]; Object.assign(x, { u: d.parent, n: d.name }); });
    },
    mv: async (o, base) => {
      const f = files.find((x) => x.id === o.id), e = base[o.rel], up_ = where(f.dir, base), name = e.n === f.name ? Y.leafOf(o.rel) : safeName(f.name);
      if (!there.files.has(o.rel)) no('GONE');
      let now = o.rel;
      if (up_ !== Y.upOf(now)) { const to = up_ + await (phone ? D.transfer(abs(now), abs(up_), true) : S.transfer(l.repo, abs(now), l.repo, abs(up_), true)); await moved(now, to); now = to; }
      if (e.n !== f.name && Y.leafOf(now) !== name) await moved(now, up_ + await (phone ? D.rename(abs(now), name) : S.rename(l.repo, abs(now), name)));
      await edit((k) => { const x = k.base[Y.whereIs(k.base).get(o.id)]; Object.assign(x, { u: f.dir, n: f.name }); });
    },
    up: async (o, base) => {
      const f = files.find((x) => x.id === o.id), v = Y.version(f), blob = await blobOf(f), up_ = where(f.dir, base), name = safeName(f.name);
      let r = up_ + name, x = there.files.get(r);
      if (x && !base[r]?.i && x.size === blob.size && await sameBytes(await readOriginal({ repo: l.repo, path: abs(r), size: x.size }), blob)) { /* c'è già, uguale */ }
      else if (phone) { const got = await D.create(abs(up_), name, D.state.sync ? await A.toCache(blob, 'file') : ''); r = up_ + got.name; x = { size: got.size, time: got.time, id: null }; } else { r = up_ + await S.create(l.repo, abs(up_), name, blob); x = await fresh(r); }
      there.files.set(r, x);
      await edit(async (k) => { k.base[r] = { i: f.id, u: f.dir, n: f.name, v, s: x.size, t: x.time, h: x.id }; await setSrc(f.id, r, x); });
      listChanged(place, abs(up_), null, { ...x, name: Y.leafOf(r), dir: false });
    },
    upd: async (o, base) => {
      const f = files.find((x) => x.id === o.id), v = Y.version(f), x = there.files.get(o.rel) ?? no('GONE');
      if (!same(base[o.rel], x)) no('NEWER');
      if (phone && !D.state.write) no('APK');
      const blob = await blobOf(f);
      let now;
      if (phone) now = { ...await D.write(abs(o.rel), await A.toCache(blob, 'file'), x), id: null }; else { await S.update(l.repo, abs(o.rel), blob); now = await fresh(o.rel); }
      there.files.set(o.rel, now);
      await edit(async (k) => { const { d: _, ...e } = k.base[o.rel]; k.base[o.rel] = { ...e, v, s: now.size, t: now.time, h: now.id }; await setSrc(f.id, o.rel, now); });
      listChanged(place, abs(Y.upOf(o.rel)), Y.leafOf(o.rel), { ...now, name: Y.leafOf(o.rel), dir: false });
    },
    del: async (o, base) => {
      const x = there.files.get(o.rel);
      if (x) {
        if (!same(base[o.rel], x) && !(await asBefore(o.rel, base[o.rel], x))) no('NEWER');
        await (phone ? D.remove(abs(o.rel)) : S.remove(l.repo, abs(o.rel), '-'));
        there.files.delete(o.rel);
        listChanged(place, abs(Y.upOf(o.rel)), Y.leafOf(o.rel), null);
      }
      await edit((k) => { delete k.base[o.rel]; });
    },
    rmdir: async (o, base) => {
      const inner = [...there.files.keys(), ...there.dirs].filter((r) => r !== o.rel && r.startsWith(o.rel)), empty = !inner.length;
      try { if (!there.dirs.has(o.rel)) { /* già tolta */ } else if (empty || whole(o, base)) await (phone ? D : S).rmdir(...(phone ? [abs(o.rel)] : [l.repo, abs(o.rel)])); else no('FULL_DIR'); } catch (e) {
        if (e.code !== 'FULL_DIR') throw e;
        stay++; // dentro c'è altro: resta di là, e non se ne parla più
        return edit((k) => { for (const r of Object.keys(k.base)) if (r.startsWith(o.rel)) delete k.base[r]; k.base[o.rel] = {}; });
      }
      for (const r of inner) { there.files.delete(r); there.dirs.delete(r); }
      there.dirs.delete(o.rel);
      await edit((k) => { for (const r of Object.keys(k.base)) if (r.startsWith(o.rel)) delete k.base[r]; });
    },
  };
  // Su Seafile una cartella va via intera, se dentro c'è solo quello che si è tolto qui.
  const whole = (o, base) => {
    if (phone) return false;
    const out = new Set(list().filter((x) => x.k === 'del' || x.k === 'rmdir').map((x) => x.rel));
    return [...there.dirs].every((r) => !r.startsWith(o.rel) || out.has(r)) && [...there.files].every(([r, x]) => !r.startsWith(o.rel) || (out.has(r) && same(base[r], x)));
  };
  await manyOriginals(async () => {
    if (!phone) stale = true;
    for (;;) {
      const ops = list().filter((o) => (keys.has(o.key) || keys.has(o.in)) && !failed.has(o.key)), { base } = rootNow(at).link;
      let o = ops[0];
      if (!o || !(await tick(Math.min(n, total), total, opName(at, o)))) break;
      if (o.in && !failed.has(o.in)) { const top = ops.find((x) => x.key === o.in); if (top && whole(top, base)) o = top; }
      try { await run[o.k](o, base); n++; } catch (e) {
        console.warn(e);
        failed.add(o.key);
        if (!(e.code === 'WAIT' && bad.length)) bad.push(e);
        if (hopeless(e) || e.code === 'SEA_FULL' || e.code === 'FULL') break;
      }
    }
  }, tick);
  return { n, bad, stay };
}

/* Da di là a qui. Gli originali non cambiano. */
async function takeLink(at, keys, tick) {
  const s = sides.get(at.id), l = rootNow(at).link, bad = [], backs = [], ops = linkState(at.rel, rootNow(at)).ops.filter((o) => keys.has(o.key) || (o.quiet && o.k === 'rrmdir' && [...keys].some((k) => k.startsWith('rrmdir ') && o.rel.startsWith(k.slice(7)))));
  let n = 0;
  const edit = async (fn) => { await linkEdit(at, fn); s.rev++; }, xOf = (r) => s.there.files.get(r);
  const dirFor = async (r) => {
    if (!r) return at.id;
    const had = rootNow(at)?.link.base[r]?.i;
    if (had && dirsOf(at.rel).some((d) => d.id === had)) return had;
    const parent = await dirFor(Y.upOf(r)), id = crypto.randomUUID(), name = Y.leafOf(r).slice(0, 60);
    await edit((k, dirs) => { k.base[r] = { i: id, u: parent, n: name }; return [...dirs, { id, name, parent }]; });
    return id;
  };
  const entry = (f, x) => ({ i: f.id, u: f.dir, n: f.name, v: Y.version(f), s: x.size, t: x.time, h: x.id }), srcOf_ = (r, x) => O.clean({ repo: l.repo, path: l.path + r, size: x.size, time: x.time, id: x.id });
  const read = async (r, x) => A.fromFile(await readOriginal({ repo: l.repo, path: l.path + r, size: x.size }));
  const run = {
    rdir: (o) => dirFor(o.rel),
    radd: async (o) => {
      const x = xOf(o.rel), { meta, blob } = await read(o.rel, x), dir = await dirFor(Y.upOf(o.rel)), key = l.repo + l.path + o.rel, tags = T.of(key), i = T.insideOf(key);
      const f = { ...meta, src: srcOf_(o.rel, x), ...(tags.length && { tags }), ...(i && { inside: i }), todo: null, title: null, folder: at.rel, dir };
      await edit(async (k) => { if (!rootNow(at)) return; await db.addFile(f, blob); putFiles([f]); k.base[o.rel] = entry(f, x); });
    },
    rupd: async (o) => {
      const x = xOf(o.rel), { meta, blob } = await read(o.rel, x), i = T.insideOf(l.repo + l.path + o.rel), old = await db.blob(o.id), was = files.find((f) => f.id === o.id);
      await edit(async (k) => {
        const now = files.find((f) => f.id === o.id);
        if (!now || now.size !== was.size || now.edited !== was.edited) return; // cambiato qui proprio adesso
        const { inside: _, edited: __, ...kept } = now, f = { ...kept, ...(i && { inside: i }), size: meta.size, type: meta.type, src: srcOf_(o.rel, x) };
        await db.addFile(f, blob);
        putFiles([f]);
        const { d: ___, ...e } = k.base[o.rel];
        k.base[o.rel] = { ...e, v: Y.version(f), s: x.size, t: x.time, h: x.id };
      });
      if (old) backs.push(() => serial(async () => { const f = files.find((y) => y.id === o.id); if (!f) return; const next = { ...f, size: old.size, type: was.type, edited: Date.now() }; await db.addFile(next, old); putFiles([next]); render(); }));
    },
    rmv: async (o) => {
      const x = xOf(o.rel), dir = await dirFor(Y.upOf(o.rel));
      await edit(async (k) => {
        const f = files.find((y) => y.id === o.id), e = k.base[o.from];
        if (!f || !e) return;
        const next = { ...f, ...(!o.mine && { dir, ...(Y.leafOf(o.rel) !== Y.leafOf(o.from) && { name: A.cleanName(Y.leafOf(o.rel)) }) }), src: srcOf_(o.rel, x) };
        await db.putFile(next);
        putFiles([next]);
        delete k.base[o.from];
        k.base[o.rel] = { ...e, ...(!o.mine && { u: dir, n: next.name }), s: x.size, t: x.time, h: x.id };
      });
    },
    rdel: async (o) => { const f = files.find((x) => x.id === o.id); await edit((k) => { delete k.base[o.rel]; }); if (f) backs.push(deleteFile(f, false)); await queue; },
    // Una cartella in cui qui c'è ancora qualcosa resta, e torna a essere nuova.
    rrmdir: (o) => edit((k, dirs) => { delete k.base[o.rel]; if (!dirs.some((d) => d.parent === o.id) && !relFiles(at.rel).some((f) => f.dir === o.id)) return dirs.filter((d) => d.id !== o.id); }),
  };
  const one = async (o) => { try { await run[o.k](o); n++; } catch (e) { console.warn(e); bad.push(e); } };
  const stop = async (o) => !rootNow(at) || bad.some((e) => hopeless(e) || e.name === 'QuotaExceededError') || !(await tick(Math.min(n, ops.length), ops.length, opName(at, o)));
  const slow = ops.filter((o) => o.k === 'radd' || o.k === 'rupd');
  for (const r of new Set(slow.map((o) => Y.upOf(o.rel)))) await dirFor(r);
  for (const o of ops.filter((x) => x.k === 'rdir' || x.k === 'rmv')) { if (await stop(o)) break; await one(o); }
  await Promise.all(Array.from({ length: 3 }, async () => { for (let o; (o = slow.shift()) && !(await stop(o));) await one(o); }));
  for (const o of ops.filter((x) => x.k === 'rdel' || x.k === 'rrmdir')) { if (await stop(o)) break; await one(o); }
  return { n, bad, backs };
}

/* La proposta: cosa cambierebbe, con una spunta per ogni voce. way: 'push' (di là) o 'pull' (qui). */
const syncBox = $('sync');
let syncJob = null;
const localPath = (at, dir, name) => [...F.dirPath(dirsOf(at.rel), dir).slice(F.dirPath(dirsOf(at.rel), at.id).length), name].join(' / ');
function opText(at, root, o) {
  const f = files.find((x) => x.id === o.id), d = dirsOf(at.rel).find((x) => x.id === o.id), nice = (r) => r.split('/').filter(Boolean).join(' / '), side = sideName(root.link), sized = o.size !== undefined ? ` · ${A.fmtSize(o.size)}` : '', bin = onPhone(root.link) ? (D.state.trash ? 'Va nel cestino del telefono per 30 giorni' : 'Si elimina per sempre') : S.hasTrash(root.link.repo) ? `Va nel cestino di ${S.nameOf(root.link.repo)}` : 'Si elimina per sempre';
  return {
    mkdir: () => [localPath(at, d.parent, d.name), 'Cartella nuova'], mvdir: () => [localPath(at, d.parent, d.name), `Cartella spostata o rinominata. Era ${nice(o.rel)}`], mv: () => [localPath(at, f.dir, f.name), `Spostato o rinominato. Era ${nice(o.rel)}`],
    up: () => [localPath(at, f.dir, f.name), `File nuovo${sized}`], upd: () => [localPath(at, f.dir, f.name), `Modificato qui${sized}`], del: () => [nice(o.rel), `Tolto da qui. ${bin}`, true], rmdir: () => [nice(o.rel), `Cartella tolta da qui${o.n ? `, con ${files_(o.n)}. ${bin}` : ''}`, true],
    radd: () => [nice(o.rel), `File nuovo${sized}`], rupd: () => [nice(o.rel), `Modificato ${side}${sized}`], rmv: () => [nice(o.rel), `Spostato o rinominato ${side}. Era ${nice(o.from)}`], rdel: () => [nice(o.rel), `Non c’è più ${side}. Si elimina anche qui`, true], rdir: () => [nice(o.rel), 'Cartella nuova'], rrmdir: () => [nice(o.rel), `Cartella che non c’è più ${side}. Si elimina anche qui, se resta vuota`, true],
  }[o.k]();
}
function openSync(at, way) {
  const root = rootNow(at);
  if (!root || syncBox.open) return;
  syncJob = { at, way, off: new Set() };
  drawSync();
  countSync();
  syncBox.showModal();
  syncBox.scrollTop = 0;
  $('sync-title').focus();
}
const syncOps = () => { const root = rootNow(syncJob.at); return root ? linkState(syncJob.at.rel, root)[syncJob.way === 'push' ? 'mine' : 'news'] : []; };
const syncPicked = () => syncOps().filter((o) => !syncJob.off.has(o.key));
function countSync() {
  const n = syncPicked(), load = n.reduce((a, o) => a + (o.k === 'radd' || o.k === 'rupd' ? o.size : 0), 0), { link } = rootNow(syncJob.at) ?? {};
  $('sync-go').disabled = $('sync-skip').disabled = !n.length;
  $('sync-go').textContent = syncJob.way === 'push' ? (link ? `Fallo anche ${sideName(link)}` : 'Fallo') : load ? `Aggiorna qui (${A.fmtSize(load)})` : 'Aggiorna qui';
}
function drawSync() {
  const { at, way, off } = syncJob, root = rootNow(at), ops = syncOps(), { big } = linkState(at.rel, root), side = sideName(root.link);
  $('sync-title').textContent = way === 'push' ? `Replicare anche ${side}?` : `Novità ${side}`;
  $('sync-text').textContent = way === 'push' ? `Hai cambiato la cartella sincronizzata "${root.name}". Scegli cosa fare anche in ${linkWhere(root.link)}.` : `Scegli cosa portare in "${root.name}". ${upper(sideName(root.link))} non cambia niente.${big ? ` ${big === 1 ? '1 file è troppo grande e resta' : `${big} file sono troppo grandi e restano`} solo di là.` : ''}`;
  $('sync-skip').textContent = way === 'push' ? 'Solo qui' : 'Ignora';
  $('sync-list').replaceChildren(...ops.slice(0, 300).map((o) => {
    const li = el('li'), b = el('label', 'switch'), i = el('input', 'tick'), t = el('span', 'pick-text'), [name, what, bad] = opText(at, root, o);
    i.type = 'checkbox';
    i.checked = !off.has(o.key);
    i.onchange = () => { if (i.checked) off.delete(o.key); else off.add(o.key); countSync(); };
    t.append(el('span', '', name), el('span', bad ? 'due late' : 'due', what));
    b.append(i, t);
    li.append(b);
    return li;
  }), ...(ops.length > 300 ? [el('li', 'due', `e altre ${ops.length - 300} voci, comprese nella scelta`)] : []));
}
const opName = (at, o) => (o.rel !== undefined ? Y.leafOf(o.rel) : (files.find((x) => x.id === o.id) ?? dirsOf(at.rel).find((x) => x.id === o.id))?.name);
const lined = new Set(); // cartelle che aspettano in coda
function runSync(at, way, keys) {
  const root = rootNow(at);
  syncBox.close();
  lined.add(at.id);
  addJob(way === 'push' ? `Replico "${root.name}" ${sideName(root.link)}` : `Aggiorno "${root.name}" da ${sideOf(root.link)}`, async (tick) => {
    lined.delete(at.id);
    if (!rootNow(at)) return { text: 'La cartella non è più sincronizzata.' };
    linking = true;
    render();
    let r;
    try { r = await (way === 'push' ? sendLink : takeLink)(at, keys, tick); } catch (e) { console.warn(e); r = { n: 0, bad: [e] }; }
    await queue;
    linking = false;
    asked.delete(at.id); // quello che resta è già stato visto
    render();
    const undo = r.backs?.length ? () => { for (const b of r.backs) b(); serial(async () => render()); } : undefined;
    const text = r.bad.length ? `${r.n ? `${r.n === 1 ? '1 voce fatta' : `${r.n} voci fatte`}, ${r.bad.length} no. ` : ''}${linkError(r.bad[0])}`
      : r.n ? (way === 'push' ? `Replicato ${sideName(root.link)}${r.stay ? '. Una cartella resta di là, perché contiene altro' : ''}` : `"${root.name}" aggiornata`) : 'Niente da cambiare';
    toast(text, undo);
    return { text, bad: r.bad.length, retry: r.bad.length ? () => openSync(at, way) : undefined };
  }).over.then(() => { if (lined.delete(at.id)) render(); });
  render();
}
$('sync-form').onsubmit = (e) => { e.preventDefault(); if (!$('sync-go').disabled) runSync(syncJob.at, syncJob.way, new Set(syncPicked().map((o) => o.key))); };
$('sync-skip').onclick = async () => {
  const { at, way } = syncJob, ops = syncPicked(), all = linkState(at.rel, rootNow(at)), keys = new Set(ops.map((o) => o.key));
  syncBox.close();
  await linkEdit(at, (link, dirs) => { for (const o of way === 'push' ? all.push : all.ops) if (keys.has(o.key)) Y.accept(link, o, { dirs, files, there: sides.get(at.id)?.there }); });
  render();
  toast(way === 'push' ? 'Cambiato solo qui' : 'Ignorate: la cartella qui resta così');
};
$('sync-later').onclick = () => syncBox.close();
syncBox.onclose = () => { syncJob = null; render(); };

// Dopo ogni modifica fatta qui si chiede se replicarla, appena si chiudono le altre finestre.
const asked = new Map();
let askAt = 0;
function watchLinks() {
  if (linking) return;
  for (const f of folders) for (const d of f.dirs ?? []) {
    if (!d.link) continue;
    const keys = new Set(linkState(f.id, d).push.map((o) => o.key)), had = asked.get(d.id);
    asked.set(d.id, keys);
    if (had && [...keys].some((k) => !had.has(k))) askLink({ rel: f.id, id: d.id });
  }
}
function askLink(at) {
  clearTimeout(askAt);
  askAt = setTimeout(() => {
    if (topDialog() || linking || lined.has(at.id)) return askLink(at);
    const root = rootNow(at);
    if (root && linkState(at.rel, root).mine.length) openSync(at, 'push');
  }, 350);
}
// Le cartelle legate si guardano a ogni apertura della relazione.
const checkLinks = (rel) => Promise.all(dirsOf(rel).filter((d) => d.link).map((d) => lookThere({ rel, id: d.id })));
const count_ = (n, one, many) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
// Una riga sullo stato: novità di là, cose da replicare, conflitti.
function linkNews(rel, root) {
  const { news, mine, clash } = linkState(rel, root), side = sideName(root.link);
  return [news.length && `${count_(news.length, 'novità', 'novità')} ${side}`, mine.length && `${count_(mine.length, 'modifica', 'modifiche')} da replicare`, clash.size && count_(clash.size, 'file cambiato dai due lati', 'file cambiati dai due lati')].filter(Boolean).join(', ');
}
function renderLink() {
  const root = linkOf(inside, cwd);
  $('d-link').hidden = !root || !!marks;
  $('d-sync').hidden = !!root || !inside || inside === F.NONE;
  if (!root) return;
  const at = { rel: inside, id: root.id }, s = sides.get(root.id), { news, mine } = linkState(inside, root), lost = s?.error?.code === 'gone', skipped = Object.values(root.link.base).filter((e) => !e.i).length + root.link.solo.length, top = root.id === cwd, waits = linking || lined.has(root.id);
  $('link-where').textContent = `Sincronizzata con ${linkWhere(root.link)}`;
  $('link-state').textContent = waits ? 'La sto allineando…' : s?.busy ? 'Controllo…' : s?.error ? linkError(s.error) : [linkNews(inside, root) || (s?.at ? 'Nessuna novità' : ''), s?.at && `controllata alle ${new Date(s.at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`].filter(Boolean).join(', ');
  $('link-pull').hidden = !news.length || waits;
  $('link-pull').textContent = `Vedi le novità (${news.length})`;
  $('link-pull').onclick = () => openSync(at, 'pull');
  $('link-push').hidden = !mine.length || waits;
  $('link-push').textContent = `Da replicare (${mine.length})`;
  $('link-push').onclick = () => openSync(at, 'push');
  $('link-check').disabled = !!s?.busy || waits;
  $('link-check').onclick = () => lookThere(at);
  $('link-find').hidden = !lost || !top;
  $('link-find').onclick = () => openDest(`Dove si trova "${root.name}"?`, 'Ricollega', async ({ at: to, dir }) => {
    libNames.set(to.id, to);
    await linkEdit(at, async (k) => {
      const other = to.id !== k.repo, list = [];
      for (const [r, e] of Object.entries(k.base)) { if (other) { delete e.t; delete e.h; } const f = e.i && !r.endsWith('/') && files.find((x) => x.id === e.i); if (f) list.push({ ...f, src: O.clean({ repo: to.id, path: dir + r, size: e.s, time: e.t, id: e.h }) }); }
      for (const f of list) await db.putFile(f);
      putFiles(list);
      Object.assign(k, { repo: to.id, path: dir });
    });
    lookThere(at);
  });
  $('link-skipped').hidden = !skipped || !top;
  $('link-skipped').textContent = `Rivedi gli esclusi (${skipped})`;
  $('link-skipped').onclick = async () => { await linkEdit(at, (k) => { for (const [r, e] of Object.entries(k.base)) if (!e.i) delete k.base[r]; k.solo = []; }); asked.delete(at.id); await lookThere(at); };
  $('link-off').hidden = !top;
  $('link-off').onclick = () => askBoth({
    title: `Scollegare "${root.name}"?`, text: `Diventa una cartella normale, con tutti i suoi file. ${upper(sideName(root.link))} non cambia niente.`, yes: 'Scollega', copy: null,
    other: () => { const was = rootNow(at)?.link; changeDirs(at.rel, (l) => l.map((d) => { if (d.id !== at.id) return d; const { link, ...rest } = d; return rest; })); toast('Cartella scollegata', () => changeDirs(at.rel, (l) => l.map((d) => (d.id === at.id ? { ...d, link: was } : d)))); },
  });
}
$('d-sync').onclick = () => {
  const rel = inside, parent = cwd;
  if (!phoneReady() && !S.account()) return toast(isNative ? 'Prima collega un servizio cloud, o dai l’accesso ai file del telefono, da "Aggiungi file".' : 'Prima collega un servizio cloud da "Aggiungi file".');
  openDest('Quale cartella vuoi sincronizzare?', 'Sincronizza', async ({ at: to, dir }) => {
    if (dirsOf(rel).some((d) => d.link?.repo === to.id && (d.link.path.startsWith(dir) || dir.startsWith(d.link.path)))) return toast('In questa relazione c’è già una cartella sincronizzata che la contiene, o che sta al suo interno.');
    const first = (dir === '/' ? (to.id === D.ID ? D.NAME : to.name) : Y.leafOf(dir)).slice(0, 56), id = crypto.randomUUID();
    let name = first;
    for (let n = 2; dirTaken(rel, name, parent); n++) name = `${first} (${n})`;
    libNames.set(to.id, to);
    await changeDirs(rel, (l) => [...l, { id, name, parent, link: { repo: to.id, path: dir, base: {}, solo: [] } }]);
    if (inside === rel) openDir(id);
    lookThere({ rel, id }).then(() => { const root = rootNow({ rel, id }); if (root && !topDialog() && linkState(rel, root).news.length) openSync({ rel, id }, 'pull'); });
  });
};
// Lo stato di un file dentro una cartella sincronizzata.
function linkLine(f, root) {
  const rel = F.placeOf(f, todos), side = sideName(root.link), o = linkState(rel, root).push.find((x) => x.id === f.id);
  return o ? { up: `Non ancora ${side}`, upd: `Modificato qui, non ancora ${side}`, mv: `Spostato o rinominato qui, non ancora ${side}` }[o.k] : root.link.solo.includes(f.id) ? 'Solo qui' : null;
}
function linkClash(f) {
  const rel = F.placeOf(f, todos), root = linkedFile(f), c = root && linkState(rel, root).clash.get(f.id);
  if (!c) return null;
  const at = { rel, id: root.id }, side = sideName(root.link), box = el('div', 'differs'), chip = (text, way, before) => { const b = el('button', 'chip', text); b.type = 'button'; b.onclick = async () => { await before(); openSync(at, way); if (syncJob) { syncJob.off = new Set(syncOps().filter((o) => o.id !== f.id).map((o) => o.key)); drawSync(); countSync(); } }; if (!marks) box.append(b); };
  box.append(el('p', '', `È cambiato sia qui sia ${side}. Quale tieni?`));
  // Chi vince riparte dalla versione dell'altro lato: così non resta più un conflitto.
  chip('Quello di qui', 'push', () => linkEdit(at, (k) => { const { d: _, ...e } = k.base[c.rel]; k.base[c.rel] = { ...e, v: 'x', s: c.x.size, t: c.x.time, h: c.x.id }; }));
  chip(`Quello ${side}`, 'pull', () => linkEdit(at, (k) => { const { d: _, ...e } = k.base[c.rel]; k.base[c.rel] = { ...e, v: Y.version(f) }; }));
  return box;
}

/* ---------- griglia dei file selezionati ---------- */
// g: { list() -> { key, name, source, on }, toggle(key, on), done(), rename, remove (i tasti che avviano l'azione) }
const grid = $('grid');
let gridOf = null, tiles = new Map(); // tiles: miniature già fatte
const gridEye = new IntersectionObserver((list) => {
  for (const { target, isIntersecting } of list) {
    if (!isIntersecting) continue;
    gridEye.unobserve(target);
    const { source } = target.item, side = sharp, key = `${target.item.key} ${side}`;
    if (!tiles.has(key)) tiles.set(key, K.tile(source, side).then((r) => (r instanceof Blob ? URL.createObjectURL(r) : { text: r })).catch((e) => { if (gridOf) console.warn(e); return null; }));
    tiles.get(key).then((r) => {
      if (!r || !target.isConnected || target.side > side || (typeof r !== 'string' && r.text === null)) return;
      const n = typeof r === 'string' ? el('img') : el('pre', '', r.text || 'Vuoto');
      if (n.tagName === 'IMG') { n.alt = ''; n.src = r; }
      target.side = side;
      target.replaceChildren(n);
    });
  }
}, { root: grid, rootMargin: '50% 0px' });
let sharp = 400; // lato delle miniature: di più quando le caselle sono larghe
const gridSize = resizable(grid, $('grid-list'), {
  // Le colonne scelte valgono a schermo dritto: girandolo, le caselle restano grandi più o meno uguali.
  start: (w) => { const size = Number(localStorage.getItem('griglia')) || 168; return nearest(w, size, 1); },
  changed: (n, auto) => {
    const list = $('grid-list'), size = sizeOf(list.clientWidth, n), was = sharp;
    if (!auto) localStorage.setItem('griglia', Math.round(size));
    list.classList.toggle('tight', size < 100);
    sharp = size * devicePixelRatio > 600 ? 1000 : 400;
    if (sharp > was) for (const v of list.querySelectorAll('.view:has(img)')) { gridEye.unobserve(v); gridEye.observe(v); }
    const can = gridSize?.limits();
    if (can) { $('grid-more').disabled = !can.bigger; $('grid-less').disabled = !can.smaller; }
  },
});
$('grid-more').onclick = () => gridSize.step(1);
$('grid-less').onclick = () => gridSize.step(-1);
function openGrid(g) {
  gridOf = g;
  drawGrid();
  grid.showModal();
  grid.scrollTop = 0;
  $('grid-title').focus();
}
function drawGrid() {
  const list = gridOf.list();
  if (!list.length) return grid.close();
  $('grid-list').replaceChildren(...list.map((x) => {
    const li = el('li'), l = el('label', 'tile'), v = el('div', 'view'), i = el('input');
    v.append(el('span', '', A.ext(x.name)));
    v.item = { key: x.source.key + x.source.name, source: x.source };
    i.type = 'checkbox';
    i.setAttribute('aria-label', x.name);
    i.checked = !!x.on;
    i.onchange = () => { gridOf.toggle(x.key, i.checked); countGrid(); };
    l.title = x.name;
    l.append(v, el('span', 'name', x.name), i);
    peeks.set(l, x.source);
    gridEye.observe(v);
    li.append(l);
    return li;
  }));
  countGrid();
}
function countGrid() {
  const n = $('grid-list').querySelectorAll(':checked').length;
  $('grid-title').textContent = n === 1 ? '1 selezionato' : `${n} selezionati`;
  $('grid-name').disabled = $('grid-del').disabled = !n;
}
grid.onclose = () => {
  const g = gridOf;
  gridOf = null;
  K.dropTiles();
  gridEye.disconnect();
  $('grid-list').replaceChildren();
  for (const t of tiles.values()) t.then((u) => { if (typeof u === 'string') URL.revokeObjectURL(u); });
  tiles = new Map();
  g?.done();
};
const fromGrid = (what) => { const b = gridOf[what]; grid.close(); setTimeout(() => b.click()); };
$('grid-name').onclick = () => fromGrid('rename');
$('grid-del').onclick = () => fromGrid('remove');

/* ---------- finestra delle azioni in massa ---------- */
// job: { title, text, part: rules | where, names, go, late, run(tick, anche gli originali), job() -> titolo, se è un lavoro da mettere in coda }
const bulk = $('bulk');
let job = null;
function openBulk(j) {
  job = j;
  $('bulk-title').textContent = j.title;
  $('bulk-text').textContent = j.text;
  $('bulk-rules').hidden = j.part !== 'rules';
  $('bulk-where').hidden = j.part !== 'where';
  $('bulk-see').hidden = !j.see;
  $('bulk-also').hidden = !j.also;
  $('bulk-both').checked = false;
  $('bulk-also-text').textContent = j.also?.[0] ?? '';
  $('bulk-also-note').textContent = j.also?.[1] ?? '';
  $('bulk-see').onclick = () => { bulk.close(); setTimeout(() => j.see.click()); };
  bulkList((j.names ?? []).map((n) => [el('span', '', n)]));
  $('bulk-busy').textContent = '';
  bulkError('');
  $('bulk-go').textContent = j.go;
  $('bulk-go').classList.toggle('late', !!j.late);
  $('bulk-go').disabled = false;
  $('bulk-no').textContent = 'Annulla';
  j.ready?.();
  bulk.showModal();
  bulk.scrollTop = 0;
  $('bulk-title').focus();
}
const bulkError = (text) => { $('bulk-error').textContent = text; $('bulk-error').hidden = !text; };
function bulkList(rows) {
  $('bulk-list').replaceChildren(...rows.slice(0, 100).map((r) => { const li = el('li'); li.append(...r); return li; }), ...(rows.length > 100 ? [el('li', 'due', `e altri ${rows.length - 100}`)] : []));
}
$('bulk-form').onsubmit = async (e) => {
  e.preventDefault();
  if ($('bulk-go').disabled) return;
  const mine = job, title = mine.job?.(), both_ = $('bulk-both').checked;
  if (title) { bulk.close(); return void addJob(title, (tick) => mine.run(tick, both_)); } // un lavoro lungo va in coda
  $('bulk-go').disabled = true;
  $('bulk-no').textContent = 'Ferma';
  for (const x of bulk.querySelectorAll('input, select')) x.disabled = true;
  try {
    await mine.run(async () => job === mine, both_);
  } finally {
    for (const x of bulk.querySelectorAll('input, select')) x.disabled = false;
    if (job === mine) bulk.close();
  }
};
$('bulk-no').onclick = () => bulk.close();
bulk.onclose = () => { job = null; }; // a metà lavoro: si ferma dopo il file in corso

const RULE = { find: 'find', to: 'to', before: 'before', after: 'after', base: 'base', order: 'order', letters: 'letters', mode: 'mode' };
// items: { key, dir, name, time }. o: { text, max, date, taken, run(coppie, tick) }
function openRename(items, o) {
  let pairs = [];
  const draw = () => {
    const rule = Object.fromEntries(Object.entries(RULE).map(([k, id]) => [k, $(`b-${id}`).value]));
    rule.start = Math.min(999999, Math.max(0, Math.trunc(Number($('b-start').value)) || 0));
    for (const x of bulk.querySelectorAll('[data-mode]')) x.hidden = x.dataset.mode !== rule.mode;
    pairs = R.plan(items, rule, o.taken, o.max);
    const changed = pairs.filter((p) => p.name !== p.item.name);
    bulkList(changed.map((p) => [el('span', 'due', p.item.name), el('span', 'new', p.name)]));
    $('bulk-busy').textContent = changed.length === items.length ? '' : changed.length ? `${files_(items.length - changed.length)} con il nome di prima.` : 'Così nessun nome cambia.';
    $('bulk-go').textContent = changed.length ? `Rinomina ${changed.length}` : 'Rinomina';
    $('bulk-go').disabled = !changed.length;
  };
  openBulk({
    title: `Rinomina ${files_(items.length)}`, text: o.text, see: o.see, also: o.also, part: 'rules', go: 'Rinomina',
    ready: () => {
      for (const id of ['find', 'to', 'before', 'after', 'base']) $(`b-${id}`).value = '';
      $('b-start').value = '1';
      $('b-date').textContent = o.date;
      $('bulk-rules').oninput = draw;
      draw();
    },
    job: o.job, run: (tick, both_) => o.run(pairs, tick, both_),
  });
}

/* ---------- anteprima tenendo premuto ---------- */
const peek = $('peek'), peeks = new WeakMap(); // riga o tasto -> da dove leggere il file
// file: la copia nell'app. origin: l'originale sul telefono o su Seafile. Entrambi si rinominano ed eliminano dall'anteprima.
const localSource = (f) => ({ key: `${f.id} ${f.size} ${f.src?.time ?? ''} ${f.edited ?? ''}`, file: f, name: f.name, type: f.type, size: f.size, all: () => blobOf(f), head: async (n) => (await blobOf(f)).slice(0, n),
  video: { noFull: isNative && !S.nativeVideo(), play: async () => URL.createObjectURL(await blobOf(f)), other: async () => (isNative ? A.openNative(await blobOf(f), f) : A.download(await blobOf(f), f.name)) } });
// Un video su Seafile: in streaming, o scaricato nella cache (nel browser, in memoria).
const seaVideo = (at, full, x) => ({
  remote: true, encrypted: !!at.encrypted, noFull: isNative && !S.nativeVideo(), needsApk: () => S.needsApk(at.id), streams: () => S.streams(at.id, full), netError: S.streamError,
  pull: async (o) => {
    const type = S.typeOf(x.name);
    if (!isNative) {
      const parts = [];
      await S.pull(at.id, full, x.size, (b) => { parts.push(b); }, o);
      const blob = new Blob(parts, { type }), url = URL.createObjectURL(blob);
      return { url, other: async () => A.download(blob, x.name), free: () => URL.revokeObjectURL(url) };
    }
    const uri = await A.cacheParts(x.name, (put, file) => (at.encrypted ? S.withLink(at.id, full, (url) => A.downloadTo(file, url, x.size, o.onProgress)) : S.pull(at.id, full, x.size, put, o)));
    return { url: Capacitor.convertFileSrc(uri), other: () => A.openUri(uri, { name: x.name, type }) };
  },
});
const peekWidth = () => Math.round(Math.min(innerWidth, 640) * Math.min(devicePixelRatio, 2));
let peekRun = 0, peekList = [], peekAt = 0, unwatch = null, peekMarks = false, markedHere = false; // peekList: i file dello stesso elenco, per andare avanti e indietro
function openPeek({ src, row }) {
  peekList = [...(row.closest('ul') ?? row).querySelectorAll('.file-main, .sea-file, .tile')].map((n) => peeks.get(n)).filter(Boolean);
  peekAt = peekList.indexOf(src);
  if (peekAt < 0) { peekList = [src]; peekAt = 0; }
  peekMarks = !!src.origin || !!gridOf || !!row.closest('#d-list'); // qui si possono selezionare i file?
  markedHere = false;
  peekDid('');
  showPeek();
}
const zoom = zoomable($('peek-body'), { image: () => $('peek-body').querySelector(':scope > img') });
// Giù chiude i dettagli, se sono aperti, altrimenti l'anteprima. Su li apre.
droppable($('peek'), $('peek-body'), { can: () => !zoom.busy() && !infoOpen, close: () => peek.close(), up: () => { if (!zoom.busy()) showInfo(true); } });
let infoOpen = false;
$('peek-tag').onclick = () => tagPeek();
$('peek-more').onclick = () => showInfo(!infoOpen);
function showInfo(on) {
  infoOpen = on;
  $('peek-more').setAttribute('aria-expanded', on);
  $('peek-info').hidden = !on;
  zoom.reset(); // lo spazio per l'immagine cambia
  if (!on) return void $('peek-info').replaceChildren();
  $('peek-info').animate([{ transform: 'translateY(40%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 160, easing: 'ease-out' });
  $('peek-info').scrollTop = 0;
  drawInfo();
}
{ // un dito verso il basso li richiude
  let y = null;
  const from = (e) => { y = infoOpen && !zoom.busy() && e.touches.length === 1 && !($('peek-info').contains(e.target) && $('peek-info').scrollTop > 0) && !($('peek-body').contains(e.target) && $('peek-body').scrollTop > 0) ? [e.touches[0].clientX, e.touches[0].clientY] : null; };
  peek.addEventListener('touchstart', from, { passive: true });
  peek.addEventListener('touchmove', (e) => { if (y && e.touches[0].clientY > y[1] && e.cancelable && Math.abs(e.touches[0].clientX - y[0]) < e.touches[0].clientY - y[1]) e.preventDefault(); }, { passive: false });
  peek.addEventListener('touchend', (e) => { const t = e.changedTouches[0]; if (y && t.clientY - y[1] > 50 && t.clientY - y[1] > 1.5 * Math.abs(t.clientX - y[0])) showInfo(false); y = null; });
}
async function drawInfo() {
  const src = peekList[peekAt], run = peekRun, f = src.file, o = src.origin, when = (ms) => new Date(ms).toLocaleString('it-IT', { dateStyle: 'long', timeStyle: 'short' });
  const draw = (x = {}, px = null) => {
    const rel = f && folders.find((d) => d.id === f.folder), rows = [
      ['Nome', src.name],
      ['Tag', (() => { const t = tagsOfSource(src), b = el('button', 'text', t.length ? 'Modifica' : 'Aggiungi'); b.type = 'button'; b.onclick = tagPeek; const s = el('span'); s.append(...tagLine(t), b); return s; })()],
      ['Tag nel file', insideText(src)],
      ['Tipo', A.ext(src.name) + (src.type && src.type !== 'application/octet-stream' ? `, ${src.type}` : '')],
      ['Dimensione', A.fmtSize(src.size)],
      ['Risoluzione', px && `${px[0]} × ${px[1]}${px[0] * px[1] >= 1e6 ? ` (${(px[0] * px[1] / 1e6).toLocaleString('it-IT', { maximumFractionDigits: 1 })} megapixel)` : ''}`],
      ['Scattata', x.taken && when(x.taken)], ['Fotocamera', x.camera], ['Obiettivo', x.lens], ['Scatto', shotText(x)],
      ['Luogo', x.place && (() => { const t = x.place.map((v) => v.toFixed(5)).join(', '); return isNative ? Object.assign(el('a', '', `${t} (apri nelle mappe)`), { href: `geo:${x.place}?q=${x.place}` }) : t; })()],
      ['Modificato', o?.time ? when(o.time * 1000) : f?.src?.time ? when(f.src.time * 1000) : null],
      ['Aggiunto', f?.addedAt && when(f.addedAt)],
      ['Dove', o ? o.where : rel ? [F.pathOf(folders, rel.id), ...(f.dir ? [f.dir] : [])].join(' / ') : f && 'Nessuna relazione'],
      ['Todo', f?.todo && byId(f.todo)?.title],
      ['Originale', f?.src && `${f.src.repo === D.ID ? 'Telefono' : cloudPath(f.src.repo).filter(Boolean).join(' / ')}: ${f.src.path}`],
    ];
    $('peek-info').replaceChildren(...rows.filter(([, v]) => v).flatMap(([k, v]) => { const d = el('dd'); d.append(v); return [el('dt', '', k), d]; }));
  };
  draw();
  if (K.kindOf(src) !== 'image') return;
  try {
    const b = new Uint8Array(await (await src.head(Math.min(src.size, 2 ** 18))).arrayBuffer()), x = exifIn(b), px = sizeIn(b);
    if (run === peekRun && infoOpen) draw(x, px && x.turned ? px.toReversed() : px);
  } catch (e) { console.warn(e); } // senza rete restano le altre righe
}
// Una miniatura già pronta dello stesso file, da mostrare mentre arriva l'immagine.
async function quickOf(src) {
  const now = (p) => p && Promise.race([p, new Promise((ok) => setTimeout(ok, 0))]), id = src.key + src.name;
  for (const p of [tiles.get(`${id} 1000`), tiles.get(`${id} 400`), icons.get(src.key)]) { const u = await now(p); if (typeof u === 'string') return u; }
  if (src.file?.shot) return img.thumbUrl(src.file.id);
  const b = await src.mini?.();
  return b && URL.createObjectURL(b);
}
function clearPeek() {
  zoom.reset();
  peekRun++;
  unwatch?.();
  unwatch = null;
  $('peek-body').replaceChildren();
  $('peek-body').scrollTop = 0;
}
async function showPeek() {
  const src = peekList[peekAt];
  clearPeek();
  const run = peekRun;
  $('peek-name').textContent = src.name;
  $('peek-rename').hidden = true;
  $('peek-name').hidden = false;
  $('peek-note').textContent = 'Carico…';
  $('peek-prev').disabled = peekAt === 0;
  $('peek-next').disabled = peekAt === peekList.length - 1;
  $('peek-ask').hidden = true;
  drawPeek();
  if (!peek.open) { peek.showModal(); $('peek-body').focus({ preventScroll: true }); }
  if (infoOpen) drawInfo();
  if (K.kindOf(src) === 'image' && !src.big) quickOf(src).then((u) => {
    if (!u || run !== peekRun || $('peek-body').firstChild) return;
    const d = el('div', 'quick'), i = el('img');
    i.alt = '';
    i.src = u;
    d.append(i);
    $('peek-body').append(d);
  }).catch(() => {});
  try {
    const { node, note, watch } = await K.load(src, peekWidth());
    if (run !== peekRun) return;
    $('peek-body').replaceChildren(node);
    $('peek-note').textContent = note;
    unwatch = watch?.($('peek-body'), (t) => { $('peek-note').textContent = t; });
    // I vicini si preparano ora, così passare al prossimo è immediato.
    for (const x of [peekList[peekAt + 1], peekList[peekAt - 1]]) if (x && !x.slow) K.load(x, peekWidth()).catch(() => {});
  } catch (e) {
    console.warn(e);
    if (run !== peekRun) return;
    if (!$('peek-body').querySelector('.quick')) $('peek-body').replaceChildren();
    $('peek-note').textContent = e.name === 'PasswordException' ? 'Questo PDF è protetto da una password.' : e.code === 'locked' ? 'Questo file è protetto da una password.' : e.code === 'format' ? 'Questo formato non si può mostrare qui.'
      : e.code ? seaText(e) : 'Non riesco a mostrare questo file.';
  }
}
function stepPeek(by) {
  if (!peekList[peekAt + by]) return;
  peekAt += by;
  peekDid('');
  showPeek();
}
K.holdable(document.body, (at) => { const row = at.closest?.('.file-main, .sea-file, .tile'), src = row && peeks.get(row); return src && { src, row }; }, ({ src }) => K.load(src, peekWidth()).catch(() => {}), openPeek);
$('peek-prev').onclick = () => stepPeek(-1);
$('peek-next').onclick = () => stepPeek(1);
$('peek-close').onclick = () => peek.close();
peek.onclick = (e) => { if (e.target === peek) peek.close(); };
peek.onclose = () => { showInfo(false); clearPeek(); peekList = []; if (gridOf) drawGrid(); };
peek.onkeydown = (e) => {
  if (!e.target.matches('#peek-new, video') && ['+', '-'].includes(e.key)) return zoom.by(e.key === '+' ? 1.5 : 1 / 1.5);
  if (e.target.matches('#peek-new, video') || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  stepPeek(e.key === 'ArrowLeft' ? -1 : 1);
};
let swipe = null; // dito di lato: file precedente o successivo
$('peek-body').onpointerdown = (e) => { swipe = e.isPrimary && !e.target.closest('video, .video-ask') ? [e.clientX, e.clientY] : null; };
$('peek-body').onpointerup = (e) => {
  if (!swipe) return;
  const x = e.clientX - swipe[0], y = e.clientY - swipe[1];
  swipe = null;
  if (!zoom.busy() && Math.abs(x) > 50 && Math.abs(x) > 2 * Math.abs(y)) stepPeek(x < 0 ? 1 : -1);
};
$('peek-body').onpointercancel = () => { swipe = null; };

/* I comandi dell'anteprima valgono solo per il file mostrato. */
function peekDid(text, undo) {
  $('peek-did').hidden = !text;
  $('peek-did-text').textContent = text;
  $('peek-undo').hidden = !undo;
  $('peek-undo').onclick = undo || null;
}
// Il file non fa più parte dell'elenco: si passa al vicino. Risponde se l'anteprima è ancora aperta.
function outOfPeek(src) {
  const at = peekList.indexOf(src);
  if (at < 0 || !peek.open) return false;
  peekList.splice(at, 1);
  if (!peekList.length) { peek.close(); return false; }
  if (peekAt > at || peekAt === peekList.length) peekAt--;
  showPeek();
  return true;
}
function intoPeek(src, at) {
  if (!peek.open || at < 0) return;
  peekList.splice(at, 0, src);
  peekAt = at;
  showPeek();
}
function repick(p) {
  if (!p || !sea.open) return;
  picked.set(`${p.repo}${p.path}`, p);
  browseKeep();
  countSea();
}
const adds = new Set(); // originali che si stanno aggiungendo
function drawPeek() {
  const src = peekList[peekAt];
  if (!src) return;
  const o = src.origin, n = !peekMarks ? 0 : o ? picked.size : marks?.size ?? 0, here = o && !!seaSink?.has(o.key).length;
  $('peek-mark').hidden = !peekMarks;
  $('peek-on').checked = peekMarks && (o ? picked.has(o.key) : !!marks?.has(src.file.id));
  $('peek-count').textContent = [peekList.length > 1 && `File ${peekAt + 1} di ${peekList.length}`, n && (n === 1 ? '1 selezionato' : `${n} selezionati`)].filter(Boolean).join(', ');
  $('peek-add').hidden = !o || !seaSink;
  $('peek-add').textContent = here ? 'Già aggiunto' : o && adds.has(o.key) ? 'Aggiungo…' : 'Aggiungi';
  $('peek-add').setAttribute('aria-pressed', here);
  $('peek-add').disabled = !!o && adds.has(o.key);
  $('peek-move').hidden = !o && sheet.open; // un file della scheda segue il suo todo
  $('peek-copy').hidden = !o;
  $('peek-write').hidden = editorOf(src) ? !isNative : !!o || !W.isNote(src) || src.size >= 2 ** 20;
  $('peek-acts').dataset.n = [...$('peek-acts').children].filter((b) => !b.hidden).length;
}
$('peek-on').onchange = () => {
  const src = peekList[peekAt], on = $('peek-on').checked, o = src.origin;
  if (o) {
    if (on) picked.set(o.key, o.pick()); else picked.delete(o.key);
    browseKeep();
    countSea();
  } else {
    if (!marks) { marks = new Set(); marksIn = inside; markedHere = true; }
    if (on) marks.add(src.file.id); else marks.delete(src.file.id);
    if (!marks.size && markedHere) marks = null; // la selezione era cominciata qui
    render();
  }
  drawPeek();
};
$('peek-add').onclick = async () => {
  const src = peekList[peekAt], { key } = src.origin, to = seaSink, here = to.has(key), again = () => serial(async () => { redrawSea(true); drawPeek(); });
  const did = (text, undo) => { const back = undo && (() => { did(''); undo(); again(); }); seaDid(text, back); if (peek.open) peekDid(text, back); };
  if (here.length) {
    const back = to.drop(here);
    again();
    return did(`Tolto ${to.from}. L’originale resta dov’è.`, back);
  }
  const p = src.origin.pick();
  if (p.big) return peekDid(`Troppo grande da aggiungere: il massimo è ${S.maxSize(src.origin.at, A.MAX) / 2 ** 20} MB.`);
  if (adds.has(key)) return;
  adds.add(key);
  peekDid('');
  drawPeek();
  let text;
  try {
    await takeFiles([await readOriginal(p)], to, originOf(p));
    text = to.has(key).length ? `Aggiunto ${to.where}: ${p.name}` : 'Non aggiunto. Riprova.';
  } catch (e) { console.warn(e); text = `"${p.name}": ${seaText(e)}`; }
  adds.delete(key);
  if (to !== seaSink || !sea.open) return;
  did(text);
  again();
};
$('peek-move').onclick = () => {
  const src = peekList[peekAt];
  if (src.origin) return peekTransfer(src, true);
  const f = currentFile(src.file), on = marks?.has(f.id);
  moveLocal([f], (text, back) => {
    let at = -1;
    const undo = () => {
      $('toast').hidden = true;
      peekDid('');
      back();
      serial(async () => { if (on && peek.open) { (marks ??= new Set()).add(f.id); marksIn = inside; render(); } intoPeek(src, at); drawPeek(); });
    };
    toast(text, undo);
    peekDid(`${f.name}: ora è ${text.replace('1 file ', '')}`, undo);
    serial(async () => { // se non è più nella cartella aperta, si passa al prossimo
      if (gridOf || shownFiles().some((x) => x.id === f.id)) return drawPeek();
      const i = peekList.indexOf(src);
      if (i < 0) return;
      at = i;
      if (outOfPeek(src)) peekDid(`${f.name}: ora è ${text.replace('1 file ', '')}`, undo);
    });
  });
};
$('peek-copy').onclick = () => peekTransfer(peekList[peekAt], false);
function peekTransfer(src, move) {
  const p = src.origin.pick(), key = src.origin.key;
  if (p.repo === D.ID && !D.state.move) return peekDid('Per spostare e copiare i file del telefono serve l’APK 1.19.');
  const did = (text, undo) => { seaDid(text, undo); if (peek.open) peekDid(text, undo); };
  did('');
  openDest(`${move ? 'Sposta' : 'Copia'} 1 file`, move ? 'Sposta qui' : 'Copia qui', (to) => { addJob(`${move ? 'Sposto' : 'Copio'} ${p.name} in ${placeText(to.at, to.dir)}`, (tick) => manyOriginals(async () => {
    if (!(await tick(0, 1, A.fmtSize(p.size)))) return;
    const was = picked.get(key), at = peekList.indexOf(src);
    let r;
    try { r = await transferOne(p, to, move); } catch (e) { console.warn(e); did(originalText(e)); return { text: originalText(e), bad: 1 }; }
    if (!r) { did('Il file era già lì.'); return { text: 'Il file era già lì.' }; }
    gridPicks?.delete(`${to.at.id}${to.dir}${r.name}`); // la griglia resta sui file scelti
    const text = `${move ? 'Spostato' : 'Copiato'} in ${placeText(to.at, to.dir)}: ${r.name}`, undo = r.undo && once(() => manyOriginals(async () => {
      did('');
      $('peek-note').textContent = $('sea-busy').textContent = 'Torno indietro…';
      let end = 'Tutto come prima.';
      try { await r.undo(); if (move) { repick(was); intoPeek(src, at); } } catch (e) { console.warn(e); end = originalText(e); }
      $('sea-busy').textContent = '';
      if ($('peek-note').textContent === 'Torno indietro…') $('peek-note').textContent = '';
      did(end);
    }));
    if (move && peek.open) outOfPeek(src);
    did(text, undo);
    if (!sea.open && !peek.open) toast(text, undo || undefined);
    return { text, undo };
  }, tick)); });
}
$('peek-share').onclick = async () => {
  const src = peekList[peekAt], p = src.origin?.pick(), note = $('peek-note'), before = note.textContent, wait = 'Preparo il file…';
  if (p?.big && !direct(p)) return peekDid('Questo file è troppo grande da condividere da qui.');
  peekDid('');
  note.textContent = wait;
  $('peek-share').disabled = true;
  try {
    const f = p ? null : currentFile(src.file), item = p ? await shareItem(p) : { blob: await contentOf(f), name: f.name };
    leaving();
    await (isNative ? A.shareAll : A.shareWeb)([item]);
  } catch (e) { console.warn(e); peekDid(p ? originalText(e) : 'Non riesco a condividere questo file.'); } finally {
    $('peek-share').disabled = false;
    if (note.textContent === wait) note.textContent = before;
  }
};

const stem = (name) => name.slice(0, name.length - extension(name).length);
const extension = (name) => { const i = name.lastIndexOf('.'); return i > 0 && name.length - i <= 12 ? name.slice(i) : ''; };
$('peek-edit').onclick = () => {
  const { name } = peekList[peekAt], on = $('peek-rename').hidden;
  $('peek-rename').hidden = !on;
  $('peek-name').hidden = on;
  if (!on) return;
  $('peek-ext').textContent = extension(name); // il tipo non si tocca: senza, il file non si aprirebbe più
  $('peek-new').maxLength = peekList[peekAt].origin ? 200 : 60;
  $('peek-new').value = name.slice(0, name.length - extension(name).length);
  $('peek-new').focus();
  $('peek-new').select();
};
$('peek-rename').onsubmit = (e) => {
  e.preventDefault();
  const src = peekList[peekAt], base = $('peek-new').value.trim();
  if (!base) return $('peek-new').focus();
  if (src.origin) return renameOriginal(src, base);
  const name = A.cleanName(base + extension(src.name)), at = peekAt;
  let f = { ...currentFile(src.file), name };
  $('peek-rename').hidden = true;
  $('peek-name').hidden = false;
  if (name === src.name) return;
  askRename(f, src.name, () => serial(async () => {
    f = { ...currentFile(f), name };
    if (!swapFresh(f)) { await db.putFile(f); putFiles([f]); }
    atts = atts.map((x) => (x.id === f.id ? f : x));
    if (peekList[at] === src) peekList[at] = localSource(f);
    if (peekList[peekAt]?.file === f) $('peek-name').textContent = name;
    render();
    if (sheet.open) renderAtts();
  }));
};

/* Originali sul telefono e su Seafile. origin: { where, trash, ready(), rename(nome), remove() -> annulla | null, moved(nome) } */
const ORIGINAL_ERRORS = { NEWER: 'L’originale è cambiato dopo che l’hai copiato, quindi non lo sovrascrivo.', denied: 'Sul server non hai il permesso di modificare questo file.', EXISTS: 'Lì c’è già un file con questo nome.', GONE: 'Il file non c’è più: forse è stato spostato o eliminato.', DENIED: 'Android non permette di modificare questo file.', FAILED: 'Non riesco a modificare questo file.', FULL_DIR: 'La cartella non è vuota.', NO_DIR: 'La cartella di arrivo non c’è più.', FULL: 'Nella cartella di arrivo non c’è abbastanza spazio.', SEA_FULL: 'Sul server non c’è abbastanza spazio.', CUT: 'La copia si è interrotta. L’originale è rimasto al suo posto.', SEA_DENIED: 'Su Seafile non hai il permesso di scrivere in questa cartella.', SERVER: 'Il server non ha accettato il file.' };
const originalText = (e) => ORIGINAL_ERRORS[e?.code] ?? (e?.code ? seaText(e) : ORIGINAL_ERRORS.FAILED);
let changing = false, holding = null, idle = Promise.resolve(), freed = () => {}; // una modifica alla volta. holding: la sta facendo un lavoro in coda, che tra un file e l'altro lascia passare le altre (urgent)
const urgent = [];
const take_ = () => { changing = true; idle = new Promise((r) => { freed = r; }); };
const leave_ = () => { changing = false; freed(); };
const squeeze = (fn) => new Promise((ok, no) => { urgent.push(async () => { try { ok(await fn()); } catch (e) { no(e); } }); });
const letPass = async () => { while (urgent.length) await urgent.shift()(); };
async function original(src, text, fn) {
  if (changing && !holding) return;
  if (!src.origin.ready()) return void ($('peek-note').textContent = 'Per modificare i file del telefono serve l’APK 1.17.');
  const go = async () => {
    $('peek-note').textContent = text;
    try { await fn(); } catch (e) {
      console.warn(e);
      if (peek.open) $('peek-note').textContent = originalText(e); else toast(originalText(e));
    }
  };
  if (holding) { $('peek-note').textContent = 'Lo faccio appena finisce il file in corso…'; await squeeze(go); return redrawSea(true); }
  take_();
  try { await go(); } finally { leave_(); }
}
function renameOriginal(src, base) {
  const ext = extension(src.name), name = A.cleanName(base + ext, 200);
  $('peek-rename').hidden = true;
  $('peek-name').hidden = false;
  if (base + ext === src.name || name === src.name) return;
  return original(src, 'Rinomino…', async () => {
    const got = await src.origin.rename(name), at = peekList.indexOf(src);
    if (at < 0) return;
    peekList[at] = src.origin.moved(got);
    if (at !== peekAt) return;
    await showPeek();
    if (got !== name) $('peek-note').textContent = `Il nome era già usato: ora è "${got}".`;
  });
}
function askOriginal(src) {
  if (!src.origin.ready()) return original(src);
  $('peek-question').textContent = `Eliminare "${src.name}" da ${src.origin.where}? ${src.origin.trash()}`;
  $('peek-ask').hidden = false;
  $('peek-no').focus();
  $('peek-yes').onclick = () => {
    $('peek-ask').hidden = true;
    original(src, 'Elimino…', async () => {
      const was = picked.get(src.origin.key), undo = await src.origin.remove(), at = peekList.indexOf(src);
      const back = undo && (() => {
        $('toast').hidden = true;
        peekDid('');
        original({ ...src }, 'Ripristino…', async () => {
          await undo();
          repick(was);
          if (!peek.open) return toast('File ripristinato');
          intoPeek(src, at);
        });
      });
      toast('Originale eliminato', back);
      if (outOfPeek(src)) peekDid(`Eliminato: ${src.name}`, back);
    });
  };
}
$('peek-no').onclick = () => { $('peek-ask').hidden = true; $('peek-body').focus({ preventScroll: true }); };

const currentFile = (f) => files.find((x) => x.id === f.id) ?? f;
// Un file appena aggiunto a un todo non ancora salvato esiste solo nella scheda aperta.
function swapFresh(f) {
  const n = freshFiles.find((x) => x.meta.id === f.id);
  if (n) n.meta = f;
  return !!n;
}
$('peek-delete').onclick = () => {
  const src = peekList[peekAt];
  if (src.origin) return askOriginal(src);
  askDelete(currentFile(src.file), (undo) => deletePeeked(src, undo));
};
function deletePeeked(src, undoOriginal) {
  const at = peekAt, f = currentFile(src.file), n = freshFiles.findIndex((x) => x.meta.id === f.id), a = atts.findIndex((x) => x.id === f.id), mine = freshFiles, kept = freshFiles[n], on = marks?.has(f.id);
  if (n >= 0) freshFiles.splice(n, 1);
  const back = n >= 0 ? () => { if (mine === freshFiles) freshFiles.push(kept); } : deleteFile(f);
  atts = atts.filter((x) => x.id !== f.id);
  if (sheet.open) renderAtts();
  const undo = () => {
    $('toast').hidden = true;
    peekDid('');
    if (on) marks?.add(f.id);
    back();
    undoOriginal?.();
    if (a >= 0 && mine === freshFiles) { atts = atts.toSpliced(a, 0, f); if (sheet.open) renderAtts(); }
    intoPeek(src, at);
  };
  toast(undoOriginal ? 'Copia e originale eliminati' : 'File eliminato', undo);
  if (outOfPeek(src)) peekDid(`${undoOriginal ? 'Eliminati copia e originale' : 'Eliminato'}: ${f.name}`, undo); // l'avviso in basso resta coperto dall'anteprima
}
const fileFailed = (e) => { console.error(e); const m = 'Non riesco ad aprire questo file.'; if (sheet.open) sheetError(m); else toast(m); };
async function sendFile(f) {
  try {
    const b = await contentOf(f);
    if (isNative) await A.share(b, f.name); else A.download(b, f.name);
  } catch (e) { fileFailed(e); }
}
async function openFile(f) {
  if (W.isNote(f) && f.size < 2 ** 20) return openNote(nowFile(f));
  try {
    const b = await contentOf(f);
    if (A.isImage(f)) return showImages([b], 0);
    if (isNative) return await A.openNative(b, f);
    A.download(b, f.name, f.type === 'application/pdf');
  } catch (e) { fileFailed(e); }
}

/* ---------- notifiche delle altre app ---------- */
async function takeArrivals() {
  if (!isNative) return;
  let list;
  try {
    reading = await N.reader.state();
    list = (await N.reader.list()).items.reverse();
  } catch (e) { console.warn(e); return; }
  const rules = N.loadRules(), ruled = rules.length ? list.map((a) => [a, N.ruleFor(rules, a)]).filter(([, r]) => r) : [];
  arrivals = list.filter((a) => !ruled.some(([x]) => x === a)); // quelle con una regola non si vedono nemmeno per un attimo
  let made = 0;
  for (const [a, rule] of ruled) {
    if (rule.hide) { await dropArrivals([a.id], 'scartata'); continue; }
    const t = { ...N.toTodo(a), proposed: false, folder: folders.some((f) => f.id === rule.folder) ? rule.folder : null };
    // La stessa cosa già da fare non si ripete.
    if (!byId(t.id) && !todos.some((x) => !x.done && x.mail?.app === a.app && x.title === t.title)) {
      await db.put(t);
      todos = [...todos, t];
      made++;
    }
    await dropArrivals([a.id], 'todo');
  }
  if (made) toast(made === 1 ? 'Creato 1 todo da una notifica' : `Creati ${made} todo dalle notifiche`);
  await findWays(arrivals);
  if (arriving === 'past' && view === 'arrivi') await loadPast(past.items.length);
}
// Dall'APK 1.22 le regole di scarto valgono anche ad app chiusa: la notifica non entra proprio.
const sendRules = async () => { if (reading?.history) await N.reader.rules({ rules: N.loadRules().map(({ pkg, words, except, hide }) => ({ pkg, words, except, hide })) }); };
const keepRules = (list) => { N.saveRules(list); serial(sendRules); };
async function dropArrivals(ids, outcome = 'tolta') {
  await N.reader.remove({ ids, outcome });
  arrivals = arrivals.filter((a) => !ids.includes(a.id));
  past.items = past.items.map((a) => (ids.includes(a.id) ? { ...a, outcome } : a));
}
const discard = (list) => {
  serial(async () => { await dropArrivals(list.map((a) => a.id)); render(); });
  toast(list.length === 1 ? 'Tolta' : 'Elenco svuotato', () => putBack(list));
};
const putBack = (list) => putBackLater(() => list);
const putBackLater = (get) => serial(async () => { await N.reader.putBack({ items: get() }); await takeArrivals(); render(); });

/* Aprire l'origine di una notifica, da qui o dal todo che ne è nato. */
const ways = { live: new Set(), installed: new Set() };
async function findWays(list) {
  if (!reading?.open || !list.length) return;
  const ids = [...new Set(list.map((a) => a.id).filter(Boolean))], pkgs = [...new Set(list.map((a) => a.pkg))], r = await N.reader.links({ ids, pkgs });
  for (const i of ids) ways.live.delete(i);
  for (const i of r.ids) ways.live.add(i);
  for (const i of pkgs) ways.installed.delete(i);
  for (const i of r.pkgs) ways.installed.add(i);
}
const waysOf = (a) => N.waysTo(a, { ...ways, people });
function wayButton(a, way, short) {
  const b = el(way.href ? 'a' : 'button', short ? 'text' : 'chip', short ? way.short : way.label);
  b.setAttribute('aria-label', short ? `${way.label}: ${N.titleOf(a)}` : way.label);
  if (way.href) return Object.assign(b, { href: way.href, target: '_blank', rel: 'noreferrer' });
  b.type = 'button';
  b.onclick = async () => {
    // Se un modo non va più, si passa al successivo.
    const rest = waysOf(a), from = Math.max(0, rest.findIndex((w) => w.label === way.label));
    for (const w of rest.slice(from).filter((w) => !w.href)) {
      try { await N.reader.open(w.args); if (w.label !== way.label) toast(w.args.pkg && !w.args.kind ? `Quel punto non si apre più: ecco ${a.app}` : 'Il collegamento della notifica è scaduto: ecco il più vicino'); return; } catch (e) { console.warn(e); }
    }
    toast('Non si riesce ad aprire. Forse l’app è stata tolta.');
  };
  return b;
}
// Per i todo nati prima che si salvasse l'app: si ritrova adesso.
let named = null; // app del telefono, chieste una volta per avvio
async function sourceOld(t) {
  named ??= (await N.reader.apps()).apps;
  const find = (t.mail.text ?? '').split('\n')[0].slice(0, 100), old = reading.history?.count ? (await N.reader.past({ find, group: [], sort: ['recent'], offset: 0, limit: PAGE })).items : [];
  return N.guessSource(t, [...arrivals, ...old], named);
}
// Nella scheda del todo: il modo più preciso, e uno di riserva se quello è solo un ripiego.
async function showWays(t) {
  const box = $('mail-ways');
  let a = N.sourceFrom(t?.mail);
  box.replaceChildren();
  box.hidden = true;
  if (isNative && t?.mail?.app && !reading?.open) {
    box.append(el('p', 'small', 'Per aprire da qui l’app della notifica serve il nuovo APK: lo trovi in Impostazioni, Aggiornamenti.'));
    box.hidden = false;
    return;
  }
  if (!a && isNative && t?.mail?.app) a = await sourceOld(t).catch(console.warn);
  if (!a) return;
  if (isNative) await findWays([a]).catch(console.warn);
  if (editing !== t) return;
  const all = waysOf(a), exact = all[0]?.args?.id || all[0]?.args?.kind === 'mail';
  box.append(...all.slice(0, exact ? 1 : 2).map((w) => wayButton(a, w)));
  box.hidden = !all.length;
}

/* "In arrivo" e la cronologia: stessa schermata, stesse opzioni. */
let arriving = 'now'; // 'now' o 'past'
const PAGE = 100, past = { items: [], total: 0, apps: [] };
const viewKey = () => (arriving === 'past' ? 'vista-cronologia' : 'vista-arrivi');
const arrivalView = () => { let v = null; try { v = JSON.parse(localStorage.getItem(viewKey())); } catch { /* rovinata: quella di partenza */ } return N.viewOf(v, { g1: arriving === 'past' ? 'day' : '' }); };
async function loadPast(want = 0) {
  const v = arrivalView(), limit = Math.min(500, Math.max(PAGE, want));
  const r = await N.reader.past({ find: $('a-find').value, pkg: $('a-app').value || undefined, group: N.groupsOf(v), sort: N.sortsOf(v), offset: 0, limit });
  Object.assign(past, r);
  const chosen = $('a-app').value;
  $('a-app').replaceChildren(new Option('Tutte le app', ''), ...r.apps.map((a) => new Option(`${a.name} (${a.n})`, a.pkg)));
  $('a-app').value = r.apps.some((a) => a.pkg === chosen) ? chosen : '';
  if (chosen && !$('a-app').value) return loadPast(want); // l'app filtrata non ha più niente
  await findWays(past.items);
}
const showPast = (want) => serial(async () => { await loadPast(want); render(); });
function openArrivals(what) {
  arriving = what;
  $('a-find').value = $('a-app').value = '';
  if (view !== 'arrivi') setView('arrivi');
  if (what === 'past') showPast(); else render();
}
$('a-now').onclick = () => openArrivals('now');
$('a-past').onclick = () => openArrivals('past');
let findLater;
$('a-find').oninput = () => { clearTimeout(findLater); findLater = setTimeout(showPast, 200); };
$('a-app').onchange = () => showPast();
$('a-more').onclick = () => serial(async () => {
  const v = arrivalView(), r = await N.reader.past({ find: $('a-find').value, pkg: $('a-app').value || undefined, group: N.groupsOf(v), sort: N.sortsOf(v), offset: past.items.length, limit: PAGE });
  const fresh = r.items.filter((a) => !past.items.some((b) => b.id === a.id));
  past.items = [...past.items, ...fresh];
  past.total = fresh.length ? r.total : past.items.length;
  await findWays(fresh);
  render();
});
for (const k of ['g1', 'g2', 's1', 's2']) {
  $(`a-${k}`).onchange = () => {
    localStorage.setItem(viewKey(), JSON.stringify(N.viewOf({ ...arrivalView(), [k]: $(`a-${k}`).value }, { g1: '' })));
    if (arriving === 'past') showPast(); else render();
  };
}
function renderView(v) {
  const fill = (k, from, drop, none) => {
    const keys = Object.entries(from).filter(([x]) => x !== drop && (arriving === 'past' || x !== 'outcome')), s = $(`a-${k}`);
    const want = (none ? [['', none]] : []).concat(keys.filter(([x]) => x || !none));
    if ([...s.options].map((o) => o.value).join() !== want.map(([x]) => x).join()) s.replaceChildren(...want.map(([x, t]) => new Option(t, x)));
    s.value = v[k];
  };
  fill('g1', N.GROUPS);
  fill('g2', N.GROUPS, v.g1 || null, 'Nessuno');
  fill('s1', N.SORTS);
  fill('s2', N.SORTS, v.s1, 'Niente');
  $('a-g2').disabled = !v.g1;
  const name = (x, from) => from[x].toLowerCase();
  $('a-view-now').textContent = `Vista: ${v.g1 ? `per ${[v.g1, v.g2].filter(Boolean).map((x) => name(x, N.GROUPS)).join(', poi ')}` : 'senza gruppi'}, ${name(v.s1, N.SORTS)}`;
}
const dayName = (at) => {
  const d = new Date(at), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5);
  return days === 0 ? 'Oggi' : days === 1 ? 'Ieri' : d.toLocaleDateString('it', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
};
const groupName = (k, a) => (k === 'day' ? dayName(a.at) : k === 'app' ? a.app : k === 'title' ? a.title ?? 'Senza titolo' : N.OUTCOMES[a.outcome]);

function renderArrivals() {
  const isPast = arriving === 'past', list = isPast ? past.items : arrivals, v = arrivalView(), h = reading?.history;
  $('a-tabs').hidden = !h;
  $('a-now').setAttribute('aria-pressed', !isPast);
  $('a-past').setAttribute('aria-pressed', isPast);
  if (isPast) $('heading').textContent = 'Cronologia';
  $('a-clear').hidden = isPast || !arrivals.length;
  const sought = isPast && ($('a-find').value.trim() || $('a-app').value);
  $('a-tools').hidden = !isPast || (!list.length && !sought);
  $('a-view').hidden = isPast ? !list.length : arrivals.length < 2;
  $('a-off').hidden = !isPast || !h || h.on;
  $('a-more').hidden = !isPast || list.length >= past.total;
  $('a-more').textContent = `Mostra altre (${past.total - list.length})`;
  renderView(v);
  if (!list.length) {
    const e = el('div', 'empty');
    e.append(...(sought ? [el('p', 'big', 'Nessuna notifica trovata.')] : isPast ? [el('p', 'big', 'La cronologia è vuota.'), el('p', '', 'Ci entrano le notifiche che arrivano da quando è accesa.')]
      : [el('p', 'big', 'Nessuna notifica in arrivo.'), el('p', '', 'Quelle nuove compaiono qui e ci restano 7 giorni.')]));
    $('a-list').append(e);
    return;
  }
  const groups = N.groupsOf(v), last = [];
  let ul = null;
  for (const a of isPast ? list : N.arrange(list, v)) {
    const at = groups.findIndex((k, i) => last[i] !== N.groupKey(k, a));
    if (at >= 0) {
      groups.forEach((k, i) => {
        last[i] = N.groupKey(k, a);
        if (i >= at) $('a-list').append(el(i ? 'h3' : 'h2', '', groupName(k, a)));
      });
      ul = null;
    }
    if (!ul) $('a-list').append(ul = el('ul'));
    ul.append(arrivalRow(a, isPast));
  }
}
function arrivalRow(a, isPast) {
  const li = el('li', 'row proposal'), main = el('button', 'main'), acts = el('div', 'choices'), t = isPast && byId(a.id);
  li.dataset.pkg = a.pkg;
  main.type = 'button';
  main.append(el('span', 'due', `${a.app} · ${M.fmtDue(a.at)}${isPast ? ` · ${N.OUTCOMES[a.outcome]}` : ''}`), el('span', 'title', a.title ?? N.titleOf(a)));
  if (a.text && a.title) main.append(el('span', 'preview', a.text.slice(0, 300)));
  main.onclick = () => openSheet(t || N.toTodo(a));
  const yes = el('button', t ? 'chip' : 'chip yes', t ? 'Vedi il todo' : 'Crea todo'), no = el('button', 'text', isPast ? 'Elimina' : 'Togli');
  yes.type = no.type = 'button';
  yes.setAttribute('aria-label', `${yes.textContent}: ${N.titleOf(a)}`);
  no.setAttribute('aria-label', `${no.textContent}: ${N.titleOf(a)}`);
  yes.onclick = () => {
    if (t) return openSheet(t);
    const n = confirmed(N.toTodo(a)), waiting = arrivals.some((x) => x.id === a.id);
    save(n);
    toast('Aggiunto ai todo', () => { remove(n); if (waiting) putBack([plainArrival(a)]); else serial(async () => { await dropArrivals([a.id], a.outcome); render(); }); });
  };
  no.onclick = () => (isPast ? forget([a]) : discard([a]));
  acts.append(yes, no);
  const way = waysOf(a)[0];
  if (way) acts.append(wayButton(a, way, true));
  li.append(main, acts);
  return li;
}
const plainArrival = ({ outcome, ...a }) => a;
function forget(list) {
  const ids = list.map((a) => a.id);
  serial(async () => { await N.reader.forget({ ids }); past.items = past.items.filter((a) => !ids.includes(a.id)); past.total -= ids.length; render(); });
  toast('Eliminata dalla cronologia', () => serial(async () => { await N.reader.restore({ items: list }); await loadPast(past.items.length + list.length); render(); }));
}
const forgetAll = (what, title, text) => askBoth({ title, text, late: true, yes: 'Elimina', copy: null,
  other: () => serial(async () => { await N.reader.forget(what); reading = await N.reader.state(); if (arriving === 'past' && view === 'arrivi') await loadPast(); render(); toast('Eliminate'); }) });
// Tenendo premuto su una notifica: comandi per tutta la sua app.
const actsDialog = $('app-acts');
const ofApp = (pkg) => arrivals.filter((a) => a.pkg === pkg);
K.holdable(document.body, (at) => at.closest?.('#a-list [data-pkg]')?.dataset.pkg, () => {}, (pkg) => {
  const isPast = arriving === 'past', list = isPast ? past.items.filter((a) => a.pkg === pkg) : ofApp(pkg);
  if (!list.length || actsDialog.open) return;
  $('acts-title').textContent = list[0].app;
  $('acts-clear-note').textContent = isPast ? 'Dalla cronologia, per sempre. Quelle in arrivo e i todo restano.' : 'Le toglie da questo elenco. Nella tendina di Android restano.';
  $('acts-clear').textContent = isPast ? 'Elimina la sua cronologia' : list.length === 1 ? 'Togli la sua notifica' : `Togli tutte le sue ${list.length} notifiche`;
  $('acts-clear').onclick = () => { actsDialog.close(); if (isPast) forgetAll({ pkg }, `Eliminare la cronologia di ${list[0].app}?`, 'Non si può annullare.'); else discard(ofApp(pkg)); };
  $('acts-mute').hidden = $('acts-mute-note').hidden = reading.all === reading.except.includes(pkg); // già esclusa
  $('acts-never').hidden = !reading.history?.on || reading.history.except.includes(pkg);
  $('acts-never').onclick = () => { actsDialog.close(); setHistory({ except: [...reading.history.except, pkg] }); toast(`${list[0].app} non entra più nella cronologia`, () => setHistory({ except: reading.history.except.filter((p) => p !== pkg) })); rememberName(pkg, list[0].app); };
  $('acts-mute').onclick = () => { actsDialog.close(); mute(pkg, list[0].app); };
  const rules = N.loadRules().filter((r) => !r.pkg || r.pkg === pkg).length;
  $('acts-rules').textContent = rules ? `Regole di filtro (${rules})` : 'Regole di filtro';
  $('acts-rules').onclick = () => { actsDialog.close(); openRules({ pkg, app: list[0].app }); };
  actsDialog.showModal();
  $('acts-title').focus();
});
$('acts-close').onclick = () => actsDialog.close();
const rememberName = (pkg, app) => localStorage.setItem('app-escluse', JSON.stringify({ ...hiddenNames(), [pkg]: app }));
function mute(pkg, app) {
  rememberName(pkg, app);
  let list = [];
  configure(() => readApp(pkg, false));
  serial(async () => { list = ofApp(pkg); await dropArrivals(list.map((a) => a.id)); render(); });
  toast(`${app} esclusa`, () => { configure(() => readApp(pkg, true)); putBackLater(() => list); });
}

$('open-arrivals').onclick = () => openArrivals('now');
$('a-back').onclick = () => setView('todo');
$('a-clear').onclick = () => discard(arrivals);

function renderReading() {
  $('reading').hidden = !isNative;
  $('reading-web').hidden = isNative;
  if (!reading) return;
  const { on, granted, all, except } = reading, n = except.length, active = on && granted;
  $('r-state').textContent = !on ? 'Trasforma in todo le notifiche delle altre app. Il testo resta sul telefono e non va a nessun servizio online.'
    : !granted ? 'Manca il permesso di Android: "Accesso alle notifiche" per Da fare.'
    : all ? (n ? `Attiva per tutte le app, tranne ${n}.` : 'Attiva per tutte le app.')
    : n ? `Attiva per ${n === 1 ? '1 app' : `${n} app`}.` : 'Attiva, ma nessuna app è scelta.';
  $('r-on').hidden = active;
  $('r-on').textContent = on ? 'Dai il permesso' : 'Attiva';
  $('r-help').hidden = !on || granted;
  $('r-tools').hidden = !active;
  $('r-off').hidden = !on;
  renderHistory(active);
}
// except: le app escluse se si leggono tutte, quelle incluse altrimenti.
const readApp = (pkg, yes) => ({ except: [...reading.except.filter((p) => p !== pkg), ...(yes === reading.all ? [] : [pkg])] });
const hiddenNames = () => { try { return JSON.parse(localStorage.getItem('app-escluse')) ?? {}; } catch { return {}; } };
const configure = (next) => serial(async () => {
  reading = { ...reading, ...(typeof next === 'function' ? next() : next) };
  await N.reader.configure({ on: reading.on, all: reading.all, except: reading.except });
  reading = await N.reader.state();
  renderReading();
});
function renderHistory(active) {
  const h = reading.history;
  $('h-old').hidden = !!h || !active;
  $('history').hidden = !h || (!active && !h.count);
  if (!h) return;
  $('h-on').checked = h.on;
  $('h-more').hidden = !h.on;
  $('h-what').value = h.all ? 'all' : 'some';
  if (![...$('h-days').options].some((o) => +o.value === h.days)) $('h-days').append(new Option(`${h.days} giorni`, h.days));
  $('h-days').value = h.days;
  $('h-apps').textContent = h.except.length ? `App da non salvare (${h.except.length})` : 'App da non salvare';
  $('h-has').hidden = !h.on && !h.count;
  $('h-clear').hidden = !h.count;
  $('h-open').textContent = h.count ? `Apri la cronologia (${h.count})` : 'Apri la cronologia';
}
const setHistory = (next) => serial(async () => {
  const { on, all, days, except } = { ...reading.history, ...(typeof next === 'function' ? next() : next) };
  await N.reader.history({ on, all, days, except });
  reading = await N.reader.state();
  renderReading();
});
$('h-on').onchange = () => setHistory({ on: $('h-on').checked });
$('h-what').onchange = () => setHistory({ all: $('h-what').value === 'all' });
$('h-days').onchange = () => serial(async () => {
  const days = +$('h-days').value, { n } = await N.reader.older({ days });
  if (!n) { setHistory({ days }); return; } // senza aspettarla: è in coda dopo questa
  renderHistory(true);
  askBoth({ title: n === 1 ? 'Eliminare 1 notifica?' : `Eliminare ${n} notifiche?`, text: 'Sono più vecchie del nuovo periodo. Non si può annullare.', late: true, yes: 'Elimina e cambia', copy: null, other: () => setHistory({ days }) });
});
$('h-open').onclick = () => openArrivals('past');
$('a-set').onclick = () => { setView('impostazioni'); $('reading').scrollIntoView(); };
$('h-clear').onclick = () => forgetAll({ all: true }, 'Eliminare tutta la cronologia?', 'Le notifiche in arrivo e i todo restano. Non si può annullare.');
$('r-on').onclick = async () => {
  await configure({ on: true });
  if (reading?.granted) return reload();
  leaving();
  serial(() => N.reader.openAccess());
};
$('r-info').onclick = () => { leaving(); serial(() => N.reader.openInfo()); };
$('r-off').onclick = () => { configure({ on: false }); toast('Le notifiche delle altre app non vengono più lette'); };

const appsDialog = $('apps'), rulesDialog = $('rules');
let phoneApps = [], appsOf = 'read'; // 'read': da leggere. 'past': da salvare nella cronologia
const loadApps = async () => {
  const { apps } = await N.reader.apps(), names = hiddenNames();
  // Le app senza icona Android non le elenca: se sono state escluse devono poter tornare.
  for (const pkg of Object.keys(names)) if (!apps.some((a) => a.pkg === pkg)) apps.push({ pkg, name: names[pkg] });
  phoneApps = apps.sort((a, b) => a.name.localeCompare(b.name, 'it', { sensitivity: 'base' }));
};
function renderApps() {
  const isPast = appsOf === 'past', { all, except } = isPast ? { all: true, except: reading.history.except } : reading, find = $('app-find').value.trim().toLocaleLowerCase('it');
  $('app-list').replaceChildren(...phoneApps.filter((a) => a.name.toLocaleLowerCase('it').includes(find)).map((a) => {
    const li = el('li'), l = el('label', 'switch'), i = el('input');
    i.type = 'checkbox';
    i.setAttribute('role', 'switch');
    i.checked = all !== except.includes(a.pkg);
    i.onchange = () => (isPast ? setHistory(() => ({ except: [...reading.history.except.filter((p) => p !== a.pkg), ...(i.checked ? [] : [a.pkg])] })) : configure(() => readApp(a.pkg, i.checked)));
    l.append(el('span', '', a.name), i);
    li.append(l);
    return li;
  }));
}
$('r-apps').onclick = () => openApps('read');
$('h-apps').onclick = () => openApps('past');
const openApps = (what) => serial(async () => {
  appsOf = what;
  $('apps-title').textContent = what === 'past' ? 'App da salvare nella cronologia' : 'App da leggere';
  $('app-none').hidden = what === 'past';
  await loadApps(); $('app-find').value = ''; renderApps(); appsDialog.showModal(); $('apps-title').focus(); });
$('app-find').oninput = renderApps;
$('app-all').onclick = () => (appsOf === 'past' ? setHistory({ except: [] }) : configure({ all: true, except: [] })).then(renderApps);
$('app-none').onclick = () => configure({ all: false, except: [] }).then(renderApps);
$('close-apps').onclick = () => appsDialog.close();

let ruleScope = null, ruleEdit = null; // l'app da cui si è arrivati, e la regola che si sta cambiando
function editRule(r) {
  ruleEdit = r?.id ?? null;
  const pkg = r ? r.pkg : ruleScope?.pkg, app = r?.app ?? ruleScope?.app, select = $('rule-app');
  if (pkg && ![...select.options].some((o) => o.value === pkg)) select.append(new Option(app, pkg)); // app senza icona o tolta dal telefono
  select.value = pkg ?? '';
  $('rule-words').value = r?.words ?? '';
  $('rule-except').value = r?.except ?? '';
  $('rule-do').value = r?.hide ? 'hide' : 'todo';
  $('rule-folder').value = folders.some((f) => f.id === r?.folder) ? r.folder : '';
  $('rule-where').hidden = !!r?.hide;
  $('rule-error').hidden = true;
  $('rule-form-title').textContent = r ? 'Modifica la regola' : 'Nuova regola';
  $('rule-save').textContent = r ? 'Salva la regola' : 'Aggiungi regola';
  $('rule-cancel').hidden = !r;
  renderRules();
  if (r) $('rule-form-title').scrollIntoView({ block: 'start' });
}
$('rule-do').onchange = () => { $('rule-where').hidden = $('rule-do').value === 'hide'; };
$('rule-cancel').onclick = () => editRule(null);
$('rule-all').onclick = () => { ruleScope = null; renderRules(); };
function renderRules() {
  const all = N.loadRules(), list = ruleScope ? all.filter((r) => !r.pkg || r.pkg === ruleScope.pkg) : all;
  $('rules-title').textContent = ruleScope ? `Regole per ${ruleScope.app}` : 'Regole di filtro';
  $('rule-all').hidden = !ruleScope || list.length === all.length;
  $('rule-all').textContent = `Mostra tutte le regole (${all.length})`;
  $('rule-none').hidden = !!list.length;
  $('rule-list').replaceChildren(...list.map((r) => {
    const li = el('li', 'file'), text = el('button', 'rule');
    text.type = 'button';
    text.setAttribute('aria-pressed', r.id === ruleEdit);
    text.onclick = () => editRule(r);
    const place = F.pathOf(folders, r.folder);
    text.append(el('b', '', r.pkg ? r.app : 'Qualunque app'), el('span', 'due', N.ruleText(r)), el('span', 'due', r.hide ? 'Si scarta' : place ? `Diventa un todo in ${place}` : 'Diventa un todo senza relazione'));
    li.append(text, iconButton('trash', `Elimina la regola: ${r.pkg ? r.app : 'Qualunque app'}, ${N.ruleText(r)}`, () => {
      keepRules(N.loadRules().filter((x) => x.id !== r.id));
      if (r.id === ruleEdit) editRule(null); else renderRules();
    }));
    return li;
  }));
}
$('r-rules').onclick = () => openRules(null);
const openRules = (scope) => serial(async () => {
  await loadApps();
  $('rule-app').replaceChildren(new Option('Qualunque app', ''), ...phoneApps.map((a) => new Option(a.name, a.pkg)));
  options($('rule-folder'), 'Nessuna', F.tree(folders), (f) => F.pathOf(folders, f.id), null);
  ruleScope = scope;
  editRule(null);
  rulesDialog.showModal();
  rulesDialog.scrollTop = 0;
  $('rules-title').focus();
});
$('rule-form').onsubmit = (e) => {
  e.preventDefault();
  const pkg = $('rule-app').value || null, [words, except] = ['words', 'except'].map((k) => N.wordsOf($(`rule-${k}`).value).join(', '));
  $('rule-error').hidden = !!(pkg || words);
  if (!pkg && !words) return $('rule-words').focus();
  const hide = $('rule-do').value === 'hide', all = N.loadRules();
  const r = { id: ruleEdit ?? crypto.randomUUID(), pkg, app: pkg && $('rule-app').selectedOptions[0].text, words, ...(except && { except }), folder: hide ? null : $('rule-folder').value || null, hide };
  keepRules(ruleEdit ? all.map((x) => (x.id === r.id ? r : x)) : [...all, r]);
  editRule(null);
  reload(); // vale anche per le notifiche già in arrivo
};
$('close-rules').onclick = () => rulesDialog.close();
for (const d of [appsDialog, rulesDialog]) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });

/* ---------- aggiornamenti (solo Android: la PWA li riceve dal service worker) ---------- */
const Update = registerPlugin('Update');
const autoUpdate = () => localStorage.getItem('aggiorna') !== 'no';
let outside = false, checkedAt = 0; // outside: si sta scegliendo un file o un'impostazione fuori dall'app
const leaving = () => { outside = true; };
const applyUpdate = async () => (await Update.apply({ running: __BUILD__ })).applied;
// "-lite" è solo un'etichetta: manca qualcosa che richiede l'APK. Gli aggiornamenti confrontano "build".
const shownVersion = () => `${__APP_VERSION__}${!isNative || old ? '-lite' : ''}`;
let apk = null, old = null; // APK installato, e cosa gli manca (null = va bene)
async function readApk() {
  try {
    apk = await App.getInfo();
    const own = published(JSON.parse(localStorage.getItem('apk-pubblicati'))); // letto l'ultima volta che c'era rete
    // Di quelli in APKS si sa già se servono; qui contano solo i più nuovi.
    old = outdated(apk) ?? (own?.code > Math.max(Number(apk.build), APKS.at(-1).code) ? { version: own.version, installed: apk.version, missing: [] } : null);
  } catch (e) { console.warn(e); }
}
// Chiede qual è l'APK pubblicato.
async function lookForApk() {
  const r = await fetch(LIST, { cache: 'no-store', credentials: 'omit' });
  if (!r.ok) throw new Error(`apk.json ${r.status}`);
  localStorage.setItem('apk-pubblicati', JSON.stringify(await r.json()));
  await readApk();
  if (view === 'impostazioni') render();
}
function renderApk() {
  $('u-apk').hidden = !old;
  if (!old) return;
  $('u-apk-title').textContent = `Serve il nuovo APK ${old.version}`;
  $('u-apk-text').textContent = `Hai installato l’APK ${old.installed}. ${old.missing.length ? 'Il resto dell’app è aggiornato, ma finché non installi il nuovo mancano:' : 'Installa il nuovo sopra quello che hai.'}`;
  $('u-apk-list').replaceChildren(...old.missing.map((t) => el('li', '', t)));
}
async function checkUpdate(byHand) {
  if (!byHand && (!autoUpdate() || Date.now() - checkedAt < 36e5)) return;
  checkedAt = Date.now();
  if (byHand) $('u-state').textContent = 'Cerco…';
  const look = lookForApk().catch((e) => console.warn(e));
  if (byHand) await look;
  let text = old ? `Da sola l’app non può aggiornarsi oltre: serve l’APK ${old.version}.` : 'Hai già l’ultima versione.';
  try {
    const r = await Update.check();
    if (r.status === 'native') text = `La versione ${r.version} richiede un nuovo APK.`;
    // Da sola cambia quando esci dall'app, per non interrompere.
    else if (r.status === 'ready') text = byHand && (await applyUpdate()) ? 'Aggiorno…' : `La versione ${r.version} si attiva quando esci dall’app.`;
    if (!byHand && r.status === 'none') return;
  } catch (e) {
    console.warn(e);
    checkedAt = 0;
    if (!byHand && e?.code !== 'REFUSED') return;
    text = e?.code === 'REFUSED' ? 'L’aggiornamento trovato non è valido e non è stato installato.' : 'Non riesco a collegarmi. Riprova quando hai rete.';
  }
  $('u-state').textContent = text;
}
$('u-check').onclick = () => checkUpdate(true);
$('u-auto').checked = autoUpdate();
$('u-auto').onchange = () => localStorage.setItem('aggiorna', $('u-auto').checked ? 'si' : 'no');
$('updates').hidden = !isNative;
function sayUpdated() {
  const before = localStorage.getItem('versione');
  localStorage.setItem('versione', __APP_VERSION__);
  if (before && before !== __APP_VERSION__) toast(`App aggiornata alla versione ${shownVersion()}${old ? `. Serve anche l’APK ${old.version}: vedi Impostazioni` : ''}`);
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
  $('lite').hidden = isNative && !old;
  $('get-app').hidden = isNative;
  $('lite').textContent = isNative ? `Lite: per avere tutto serve il nuovo APK ${old?.version}. Cosa manca è scritto qui sopra, in Aggiornamenti.`
    : 'Lite: nel browser mancano le funzioni che ha solo l’app Android. Sono gli avvisi puntuali anche ad app chiusa, le notifiche delle altre app con regole, cronologia e tasto "Apri", e i file del telefono da sfogliare, rinominare e spostare.';
  $('version').textContent = `Versione ${shownVersion()}${apk ? `, APK ${apk.version}` : ''}`;
  renderApk();
  $('web-note').hidden = isNative;
  $('about').textContent = isNative ? 'I dati restano sul telefono. Se usi il backup di Google, Android può includere i todo.' : 'I tuoi dati restano su questo dispositivo.';
  renderReading();
  drawEmbed();
  renderSeaState();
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
  leaving();
  const metas = (await db.files()).filter((f) => !f.gone);
  const contents = (await Promise.all(metas.map(async (f) => ({ ...f, blob: f.shot ? new Blob([]) : await db.blob(f.id) })))).filter((f) => f.blob);
  const data = B.pack(await db.all(), await db.folders(), await db.images(), contents, await db.people(), Date.now(), T.dump(), T.colors());
  const name = `da-fare-${M.toDateInput(Date.now())}.dafare`;
  if (isNative) return A.share(data, name, 'Salva la copia');
  A.download(data, name);
  toast('Copia salvata tra i download');
});
$('import').onclick = () => { leaving(); $('f-import').click(); };
$('f-import').onchange = async () => {
  const file = $('f-import').files[0];
  if (!file) return;
  let d;
  try { d = await B.unpack(file); } catch (e) { $('f-import').value = ''; return toast(e.message); }
  serial(async () => {
    await db.restore(d.todos, d.folders, d.images, d.files, d.people);
    T.merge(d.tags);
    T.mergeColors(d.tagColors);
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
  $('open-arrivals').hidden = !arrivals.length;
  $('n-arrivals').textContent = arrivals.length === 1 ? '1 notifica da guardare' : `${arrivals.length} notifiche da guardare`;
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
  fill($('subs'), subs.length ? [chip('Tutta la relazione', top, filter === top), ...subs.map((f) => chip(f.name, f.id, f.id === filter))] : []);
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
const doneText = (t) => (t.done ? 'Completato' : `Fatto. Prossima volta: ${M.fmtDue(t.due)}`);
function toggleDone(id) {
  const t = byId(id);
  if (!t) return;
  if (t.done) return save({ ...t, done: false, doneAt: null });
  const next = M.applyAction(t, 'done');
  save(next);
  toast(doneText(next), () => save(t));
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

/* ---------- coda delle operazioni sui file (vedi queue.js) ---------- */
const jobsBox = $('jobs'), Work = registerPlugin('FileWork'), canShow = isNative && Capacitor.isPluginAvailable('FileWork');
let flushed = 0;
const queueOf = J.makeQueue({
  changed: () => drawQueue(),
  // Tra un file e l'altro passano le modifiche chieste nel frattempo, e ogni tanto si aggiornano gli elenchi.
  between: async () => {
    if (holding) await letPass();
    if (holding && Date.now() - flushed > 4000) { flushed = Date.now(); D.flush(); redrawSea(true); }
  },
});
function addJob(title, run) { return queueOf.add({ title, run }); }
// Com'è andata un'operazione sugli originali: nella finestra "Aggiungi file" se è aperta, se no in basso.
const once = (fn) => { const f = () => { if (f.used) return; f.used = true; fn(); }; return f; }; // Annulla è sia nel messaggio sia nell'elenco
function told(text, bad, undo) {
  if (!text) return {};
  if (undo) undo = once(undo);
  if (sea.open) seaDid(text, undo); else toast(text, undo || undefined);
  return { text, bad: bad.length, undo: undo || undefined };
}
let showAt = 0, hideAt = 0, batchStart = 0, lastWork = '', seenBad = true;
function drawQueue() {
  const { now, busy, jobs } = queueOf, bar = $('queue'), rest = jobs.filter((j) => j.state === 'wait').length, bad = jobs.some((j) => j.state === 'bad' || j.state === 'lost');
  // Per non perdere il conto se l'app viene chiusa a metà.
  if (busy) localStorage.setItem('coda', JSON.stringify(jobs.filter((j) => j.state === 'run' || j.state === 'wait').map((j) => ({ title: j.title, done: j.done, total: j.total })))); else localStorage.removeItem('coda');
  if (busy) {
    clearTimeout(hideAt);
    hideAt = 0;
    seenBad = false;
    if (!batchStart) { batchStart = Date.now(); showAt = setTimeout(() => { if (queueOf.busy) { bar.hidden = false; drawQueue(); } }, 500); }
  } else if (batchStart) {
    clearTimeout(showAt);
    batchStart = 0;
    if (!bad) { if (bar.hidden) seenBad = true; else hideAt = setTimeout(() => { bar.hidden = true; }, 3000); } else bar.hidden = false;
  }
  if (!busy && bar.hidden && bad && !seenBad) bar.hidden = false;
  const host = sea.open ? $('sea-form') : $('queue-home');
  if (bar.parentNode !== host) host.prepend(bar);
  const part_ = now && J.share(now), n = rest + 1;
  $('queue-title').textContent = now ? now.title : busy ? 'Comincio…' : bad ? 'Qualche operazione non è riuscita' : 'Operazioni finite';
  $('queue-text').textContent = now ? [now.stop ? 'Mi fermo dopo questo file' : now.total > 1 ? `${Math.min(now.done + 1, now.total)} di ${now.total}` : '', now.text, n > 1 && `${n} operazioni in corso`].filter(Boolean).join(' · ') : bad ? 'Tocca per vedere quali' : '';
  setBar($('queue-bar'), now, part_);
  $('queue-bar').hidden = !busy;
  if (jobsBox.open) drawJobs();
  tellPhone(now, n, rest);
}
function setBar(node, job, part_) { if (part_ === null || !job) node.removeAttribute('value'); else node.value = part_; }
// La notifica fissa. Si aggiorna al massimo due volte al secondo, come chiede Android.
let workAt = 0, workSoon = 0, askedWork = false;
function tellPhone(now, n) {
  if (!canShow) return;
  clearTimeout(workSoon);
  if (!queueOf.busy) {
    if (lastWork) { lastWork = ''; const done = queueOf.jobs.filter((j) => j.state !== 'wait'), last = done.at(-1); Work.end(document.hidden && last ? { title: last.state === 'bad' ? 'Operazioni finite, con qualche problema' : 'Operazioni finite', text: last.end || last.title } : {}).catch(console.warn); }
    return;
  }
  if (!now) return;
  const wait = Math.max(lastWork ? 500 - (Date.now() - workAt) : 700 - (Date.now() - batchStart), 0);
  if (wait) { workSoon = setTimeout(() => tellPhone(queueOf.now, queueOf.jobs.filter((j) => j.state === 'wait').length + 1), wait); return; }
  const o = { title: now.title, text: $('queue-text').textContent, done: now.total > 1 ? now.done : 0, total: now.total > 1 ? now.total : 0 }, key = JSON.stringify(o);
  if (key === lastWork) return;
  lastWork = key;
  workAt = Date.now();
  Work.show(o).catch(console.warn);
  // Senza permesso il lavoro va avanti lo stesso, ma la notifica non si vede. Si chiede una volta sola.
  if (!askedWork && !document.hidden) { askedWork = true; native.state().then((s) => s === 'prompt' && ensurePermission()).then((ok) => { if (ok) lastWork = ' '; }).catch(console.warn); }
}
if (canShow) Work.addListener('stop', () => stopAll());
const stopAll = () => { for (const j of [...queueOf.jobs]) if (j.state === 'wait' || j.state === 'run') queueOf.stop(j); };
function drawJobs() {
  const { jobs, busy } = queueOf, live = jobs.filter((j) => j.state === 'run' || j.state === 'wait'), old = jobs.filter((j) => !live.includes(j)).reverse(), WHAT = { wait: 'In attesa', done: 'Finita', stopped: 'Fermata', bad: 'Non riuscita del tutto', lost: 'Interrotta' };
  const keep = jobsBox.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  $('jobs-list').replaceChildren(...[...live, ...old].map((j) => {
    const li = el('li'), t = el('div', 'pick-text'), chip = (key, text, act) => { const b = el('button', 'chip', text); b.type = 'button'; b.dataset.key = `${key}${j.id}`; b.onclick = act; li.append(b); };
    const line = j.state === 'run' ? [j.stop ? 'Mi fermo dopo questo file' : j.total > 1 ? `${Math.min(j.done + 1, j.total)} di ${j.total}` : 'In corso', j.text] : [WHAT[j.state], j.end];
    t.append(el('span', '', j.title), el('span', j.state === 'bad' || j.state === 'lost' ? 'due late' : 'due', line.filter(Boolean).join(' · ')));
    li.append(t);
    if (j.state === 'run') { const p = el('progress'); setBar(p, j, J.share(j)); p.setAttribute('aria-label', 'Avanzamento'); t.append(p); if (!j.stop) chip('f', 'Ferma', () => queueOf.stop(j)); }
    if (j.state === 'wait') chip('t', 'Togli', () => queueOf.stop(j));
    // Annulla e Riprova valgono una volta sola.
    if (j.retry) chip('r', 'Riprova', () => { const again = j.retry; j.retry = j.undo = undefined; drawJobs(); jobsBox.close(); again(); });
    else if (j.undo && !j.undo.used && j === old[0]) chip('u', 'Annulla', () => { const back = j.undo; j.undo = undefined; drawJobs(); back(); });
    return li;
  }));
  if (keep) jobsBox.querySelector(`[data-key="${keep}"]`)?.focus();
  $('jobs-none').hidden = jobs.length > 0;
  $('jobs-stop').hidden = live.length < 2;
  $('jobs-clear').hidden = !old.length;
  $('jobs-note').textContent = !busy ? '' : canShow ? 'Puoi uscire dall’app: le operazioni vanno avanti e le vedi tra le notifiche. Se la chiudi dalle app recenti si fermano.' : 'Tieni l’app aperta finché non hanno finito.';
}
$('queue').onclick = () => { seenBad = true; drawJobs(); jobsBox.showModal(); $('jobs-title').focus(); };
$('jobs-stop').onclick = stopAll;
$('jobs-clear').onclick = () => queueOf.clear();
$('jobs-end').onclick = () => jobsBox.close();
jobsBox.onclick = (e) => { if (e.target === jobsBox) jobsBox.close(); };
jobsBox.onclose = () => { if (!queueOf.busy) $('queue').hidden = true; };
// All'avvio: quello che era in corso quando l'app si è chiusa.
function lostJobs() {
  let list = [];
  try { list = JSON.parse(localStorage.getItem('coda')) ?? []; } catch { /* rovinata */ }
  if (!Array.isArray(list) || !list.length) return;
  seenBad = false;
  for (const j of list.slice(0, 30)) queueOf.note({ title: String(j.title), state: 'lost', end: j.total > 1 ? `L’app si è chiusa dopo ${j.done} di ${j.total}` : 'L’app si è chiusa prima della fine' });
}
addEventListener('beforeunload', (e) => { if (queueOf.busy && !isNative) e.preventDefault(); });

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
  showWays(t);
  if (t?.mail) {
    $('mail-from').textContent = sourceOf(t.mail) ?? 'Testo condiviso';
    $('mail-text').textContent = t.mail.text || 'Nessun testo.';
    $('mail-link').hidden = !t.mail.link;
    if (t.mail.link) $('mail-link').href = t.mail.link;
  }
  $('f-title').value = t?.title ?? '';
  $('f-pin').checked = t?.pinned ?? false;
  $('delete').hidden = !t;
  setDue(t?.due ?? null);
  setRepeat(t?.repeat ?? null);
  setNudge(t);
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
  nudge_.resetWheels();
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
  $('finish').textContent = editing?.done ? 'Riapri' : 'Concluso';
  $('steps').replaceChildren(start, ...steps.map((s) => {
    const li = el('li', s.kind);
    const body = el('div');
    body.append(el('b', '', s.next ? 'Nuovo obiettivo' : s.kind === 'done' ? 'Completato' : s.kind === 'goal' ? 'Scopo cambiato' : 'Tappa raggiunta'), el('span', '', s.text));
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
    x.onclick = () => { shots = shots.filter((s) => s !== id); renderShots(); renderAtts(); };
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
        fresh.push({ ...i, name: f.name });
        shots.push(i.id);
        renderShots();
        renderAtts();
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
  const gone = editing && attached(editing).some((f) => !(f.shot ? shots.includes(f.id) : atts.some((x) => x.id === f.id)));
  const where = $('f-folder').value ? 'nella sezione File della relazione' : 'in Relazioni, alla voce "Senza relazione",';
  $('att-note').hidden = !atts.length && !shots.length && !gone;
  $('att-note').textContent = gone ? `Ciò che hai tolto resta ${where}. Da lì puoi eliminarlo.`
    : `Immagini e file restano ${where} anche quando il todo è concluso o eliminato.`;
}
$('f-folder').addEventListener('change', renderAtts);
// Dove finiscono i file scelti: nella scheda aperta, o direttamente nella relazione. add risponde false se non servono più.
function sheetSink() {
  const mine = freshFiles;
  sheetError('');
  return {
    add: async (n) => {
      if (mine !== freshFiles) return false; // scheda chiusa nel frattempo
      freshFiles.push(n);
      atts.push(n.meta);
      renderAtts();
      return true;
    },
    where: 'a questo todo', from: 'dal todo',
    has: (key) => (mine === freshFiles ? atts.filter((f) => f.src && f.src.repo + f.src.path === key) : []),
    drop: (list) => {
      const was = atts;
      atts = atts.filter((f) => !list.includes(f));
      renderAtts();
      return () => { if (mine === freshFiles) { atts = was; renderAtts(); } };
    },
    fail: sheetError,
  };
}
let srcMap = new Map(), srcOf = null;
function copiesOf(key) { // le copie nell'app di un originale
  if (srcOf !== files) {
    srcOf = files;
    srcMap = Map.groupBy(files.filter((f) => f.src), (f) => f.src.repo + f.src.path);
  }
  return srcMap.get(key) ?? [];
}
function relationSink() {
  const folder = inside === F.NONE ? null : inside, dir = cwd;
  let n = 0;
  return {
    add: async ({ meta, blob }) => {
      const f = { ...meta, todo: null, title: null, folder, ...(dir && { dir }) };
      await db.addFile(f, blob);
      putFiles([f]);
      render();
      toast(++n === 1 ? 'File aggiunto' : `${n} file aggiunti`);
      return true;
    },
    where: folder ? `a ${F.pathOf(folders, folder)}` : 'a "Senza relazione"', from: folder ? `da ${F.pathOf(folders, folder)}` : 'da "Senza relazione"',
    has: (key) => copiesOf(key).filter((f) => F.placeOf(f, todos) === folder),
    drop: (list) => { const backs = list.map((f) => deleteFile(f)); return () => { for (const b of backs.toReversed()) b(); }; },
    fail: toast,
  };
}
async function takeFiles(list, sink, src) { // src: da dove viene, se si sa (vedi origin.js)
  let n_ = 0;
  for (const file of list) {
    let n;
    try { n = await A.fromFile(file); if (src) { n.meta.src = src; const t = T.of(src.repo + src.path); if (t.length) n.meta.tags = t; const i = T.insideOf(src.repo + src.path); if (i) n.meta.inside = i; } } catch (e) {
      console.warn(e);
      sink.fail(e instanceof RangeError ? `"${A.cleanName(file.name)}" è troppo grande: il massimo è 50 MB.` : 'Non riesco a leggere questo file. Prova con un altro.');
      continue;
    }
    try { if (!(await sink.add(n))) return { n: n_, stop: true }; n_++; } catch (e) {
      console.error(e);
      sink.fail('Non salvato: forse lo spazio è finito.');
      return { n: n_ };
    }
  }
  return { n: n_ };
}
let sink = null;
const chooseFiles = (to) => { sink = to; leaving(); $('f-any').click(); };
$('f-any').onchange = () => {
  const list = [...$('f-any').files], to = sink;
  $('f-any').value = '';
  if (list.length && sea.open) sea.close();
  if (!to) return;
  const job = addJob(`Aggiungo ${files_(list.length)}${to.where ? ` ${to.where}` : ' al todo'}`, async (tick) => {
    let n = 0;
    for (const [i, f] of list.entries()) { if (!(await tick(i, list.length, f.name))) break; const r = await takeFiles([f], to); if (r.stop) break; n += r.n; }
    return { text: n === 1 ? '1 file aggiunto' : `${n} file aggiunti`, bad: n < list.length ? list.length - n : 0 };
  });
  if (!to.where) adding = adding.then(() => job.over);
};
$('add-file').onclick = () => openSea(sheetSink());
$('d-file').onclick = () => openSea(relationSink());

/* ---------- "Aggiungi file": telefono e Seafile insieme ---------- */
const sea = $('sea');
let seaSink = null, repo = null, path = '/', picked = new Map(), seaRun = 0; // seaRun: scarta le risposte di una finestra chiusa
const SEA_ERRORS = {
  login: 'Accesso rifiutato. Controlla nome utente e password.',
  otp: 'Il tuo accesso chiede anche il codice a due fattori: scrivilo qui sotto.',
  password: 'La password della libreria non è giusta.',
  denied: 'Il server non dà il permesso di aprire questa cartella o questo file.',
  device: 'Non riesco a leggere questo file dal telefono. Forse è stato spostato.',
  gone: 'Non trovo più questo file o questa cartella sul server.',
  slow: 'Il server chiede di rallentare. Riprova tra un minuto.',
  server: 'Il server ha risposto in modo inatteso. Controlla l’indirizzo e riprova.',
  closed: 'Il server è in manutenzione. Riprova più tardi.',
  locked: 'Il file è bloccato sul server, forse qualcuno lo sta modificando. Riprova tra poco.',
  full: 'Sul server non c’è abbastanza spazio.',
  taken: 'Lì c’è già qualcosa con questo nome.',
  across: `Tra Seafile e Nextcloud passano file fino a ${S.ACROSS / 2 ** 20} MB.`,
};
const seaText = (e) => (e?.code === 'net'
  ? isNative
    ? `Il server non risponde. Controlla l’indirizzo e la rete${Capacitor.isPluginAvailable('LocalNet') ? ' o la VPN.' : '. Se il server è nella rete di casa o usa http, serve l’APK 1.11.'}`
    : 'Il server non risponde, o non accetta richieste dal browser. Nell’app Android questo limite non c’è.'
  : SEA_ERRORS[e?.code] ?? SEA_ERRORS.server);
const seaError = (text) => { $('sea-error').textContent = text; $('sea-error').hidden = !text; };
function openSea(to, service) { // service: quello da collegare
  seaSink = to;
  $('sea-places').hidden = !to; // dalle impostazioni si arriva solo ai servizi cloud
  $('at-recent').hidden = !D.available;
  picked = new Map();
  seaDid('');
  repo = null;
  path = '/';
  shownList = [];
  sea.showModal();
  drawQueue();
  K.warm();
  if (S.account()) X.load();
  if (D.available) D.refresh();
  const last = localStorage.getItem('posto');
  if (service) { place = 'sea'; return seaLogin(service); }
  goTo(!to ? 'sea' : ['recent', 'phone', 'sea'].includes(last) && (D.available || last !== 'recent') ? last : D.available ? 'recent' : 'phone');
  if (S.account() && place !== 'sea') S.libraries().then((l) => X.sync(l)).catch(console.warn); // la ricerca copre tutto da subito
}
const PHONE = { id: D.ID, name: D.NAME };
let place = 'phone'; // recent, phone, sea
function goTo(p) {
  seaRun++; // una risposta ancora in viaggio non deve cambiare schermata
  $('sea-busy').textContent = '';
  place = p;
  if (seaSink) localStorage.setItem('posto', p);
  for (const x of ['recent', 'phone', 'sea']) $(`at-${x}`).setAttribute('aria-pressed', x === p);
  repo = null;
  path = '/';
  if (p !== 'sea') return browsePhone(p === 'phone' ? '/' : null);
  if (!S.account()) { seaPage('browse'); $('sea-find').value = ''; resetFilters(); return renderSea([]); }
  renderSea([]); // via subito i file del telefono, mentre il server risponde
  $('sea-empty').hidden = true;
  browse();
}
for (const x of ['recent', 'phone', 'sea']) $(`at-${x}`).onclick = () => { if (x !== place || repo) goTo(x); };
// at: cartella del telefono; null = gli ultimi file. L'elenco è già in memoria, quindi è immediato.
const TRASH = '/\u0000/'; // la voce "Eliminati da qui", che non è una cartella vera
function binRow(x) {
  const li = el('li', 'bin-row'), t = el('span', 'pick-text'), cut = x.path.lastIndexOf('/') + 1, b = el('button', 'chip', 'Ripristina');
  t.append(el('span', '', x.path.slice(cut)), el('span', 'due', [D.NAME, ...x.path.slice(0, cut).split('/').filter(Boolean)].join(' / ')), el('span', 'due', `Fino al ${new Date(x.until).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}`));
  b.type = 'button';
  b.setAttribute('aria-label', `Ripristina: ${x.path.slice(cut)}`);
  b.onclick = async () => {
    b.disabled = true;
    try { await D.restore(x.trashed); seaError(''); } catch (e) { console.warn(e); seaError(originalText(e)); }
    if (path === TRASH) renderSea(D.bin());
  };
  li.append(t, b);
  return li;
}
function browsePhone(at) {
  $('sea-find').value = '';
  resetFilters();
  seaPage('browse');
  repo = at === null ? null : PHONE;
  path = at ?? '/';
  if (at && at !== TRASH) D.look(at).catch(console.warn);
  renderSea(at === null ? D.latest() : phoneList(at));
}
const phoneList = (at) => (at === TRASH ? D.bin() : D.folder(at));
$('sea-pick').onclick = () => chooseFiles(seaSink);
$('sea-allow').onclick = async () => {
  leaving();
  await D.ask().catch(console.warn);
  D.refresh();
};
D.onChange(() => {
  indexChanged();
  if (!sea.open || place === 'sea' || $('sea-browse').hidden) return;
  if ($('sea-list').dataset.found) return searchSea(true);
  if (path !== '/' && path !== TRASH && !D.exists(path)) path = '/';
  const top = sea.scrollTop;
  renderSea(place === 'recent' ? D.latest() : phoneList(path));
  sea.scrollTop = top;
});
function seaPage(name) {
  for (const p of ['login', 'browse', 'lock']) $(`sea-${p}`).hidden = p !== name;
  $('sea-ok').hidden = false;
  $('sea-ok').disabled = false;
  $('sea-marks').hidden = name !== 'browse' || !picked.size;
  $('sea-ok').textContent = name === 'login' ? 'Collega' : name === 'lock' ? 'Apri' : 'Aggiungi';
  seaError('');
}
let joining = 'seafile'; // il servizio della pagina di accesso
function seaLogin(service) {
  joining = service;
  const nc = service === 'nextcloud';
  seaPage('login');
  if (nc && !S.SERVICES.nextcloud.available()) { $('sea-ok').disabled = true; seaError('Per collegare Nextcloud serve l’APK 1.30.0: lo trovi in Impostazioni.'); }
  $('sea-title').textContent = `Collega ${S.NAMES[service]}`;
  for (const x of sea.querySelectorAll('[data-service]')) x.hidden = x.dataset.service !== service;
  $('s-password').value = $('s-otp').value = $('s-token').value = '';
  $('sea-title').focus();
}
async function seaBusy(text, fn) {
  const run = seaRun;
  seaError('');
  $('sea-busy').textContent = text;
  $('sea-ok').disabled = true;
  try { return await fn(() => run === seaRun); } finally {
    if (run === seaRun) { $('sea-busy').textContent = ''; $('sea-ok').disabled = !$('sea-browse').hidden && !addable().length; }
  }
}
// where: { repo, path } da aprire; null = elenco delle librerie. Si cambia posto solo se la risposta arriva.
async function browse(where = null) {
  if (where?.jump) { // da un risultato della ricerca si può passare dal telefono a Seafile e viceversa
    place = where.repo.id === D.ID ? 'phone' : 'sea';
    for (const x of ['recent', 'phone', 'sea']) $(`at-${x}`).setAttribute('aria-pressed', x === place);
  }
  if (where?.repo.id === D.ID) return browsePhone(where.path);
  if (!where && !S.account()) { repo = null; path = '/'; return goTo('sea'); }
  $('sea-find').value = '';
  resetFilters();
  seaPage('browse');
  await seaBusy('Carico…', async (live) => {
    try {
      const list = where ? await S.folder(where.repo.id, where.path) : await S.libraries();
      if (!live()) return;
      repo = where?.repo ?? null;
      path = where?.path ?? '/';
      if (!repo) X.sync(list); else if (!repo.encrypted) learn(repo, path, list);
      renderSea(list);
      if (list.failed?.length) lostService(list.failed[0].service, list.failed[0].error);
      searchSea(); // chi ha già iniziato a cercare non perde quello che ha scritto
    } catch (e) {
      if (!live()) return;
      if (e.code === 'password' && where) {
        repo = where.repo;
        path = where.path;
        seaPage('lock');
        $('sea-title').textContent = where.repo.name;
        $('s-lock').value = '';
        return $('s-lock').focus();
      }
      if (e.code === 'login') {
        const service = where ? S.serviceOf(where.repo.id) : e.service;
        S.SERVICES[service].forget();
        seaLogin(service);
        return seaError(`L’accesso a ${S.NAMES[service]} non è più valido. Collegati di nuovo.`);
      }
      if (!where && e.service) { repo = null; path = '/'; renderSea([]); $('sea-empty').hidden = true; }
      seaError(seaText(e));
    }
  });
}
// Un servizio non risponde, ma gli altri sì.
function lostService(service, e) {
  console.warn(e);
  if (e.code === 'login') { S.SERVICES[service].forget(); renderSea(shownList); }
  seaError(`${S.NAMES[service]}: ${e.code === 'login' ? 'l’accesso non è più valido. Collegati di nuovo.' : seaText(e)}`);
}
const up = (p) => p.slice(0, p.lastIndexOf('/', p.length - 2) + 1);
let shownList = [], limit = 100; // shownList: la cartella aperta, da rimostrare quando si svuota la ricerca
function seaDir(name, sub, to) {
  const li = el('li'), b = el('button', 'sea-dir'), t = el('span', 'pick-text');
  b.type = 'button';
  t.append(typeof name === 'string' ? el('span', '', name) : name);
  if (sub) t.append(el('span', 'due', sub));
  b.append(icon('dossier'), t, icon('right'));
  b.onclick = () => browse(to);
  li.append(b);
  return li;
}
// Miniature: solo per le righe visibili, e non mentre si scorre veloce.
const icons = new Map();
const seen = new IntersectionObserver((list) => {
  for (const { target: m, isIntersecting } of list) {
    clearTimeout(m.wait);
    if (!isIntersecting) continue;
    const { key, get } = m.thumb, had = icons.has(key);
    m.wait = setTimeout(async () => {
      if (!m.isConnected) return;
      seen.unobserve(m);
      if (!icons.has(key)) icons.set(key, get().catch(() => null));
      const url = await icons.get(key);
      if (!url || !m.isConnected) return;
      const i = el('img', 'ext');
      i.alt = '';
      i.onerror = () => i.replaceWith(m);
      i.src = url;
      m.replaceWith(i);
    }, had ? 0 : 120);
  }
});
/* ---------- provenienza delle copie ---------- */
// Un originale spostato o rinominato dall'app: le sue copie lo seguono.
function follow(repo_, from, toRepo, to) {
  T.move(repo_ + from, toRepo + to);
  const src = (f) => ({ ...f.src, repo: toRepo, path: to, ...(toRepo !== repo_ && { time: null, id: null }) });
  // Anche nella scheda aperta, dove i file possono non essere ancora salvati.
  const mine = (f) => f.src && f.src.repo === repo_ && f.src.path === from;
  for (const n of freshFiles) if (mine(n.meta)) n.meta = { ...n.meta, src: src(n.meta) };
  atts = atts.map((f) => (mine(f) ? freshFiles.find((n) => n.meta.id === f.id)?.meta ?? { ...f, src: src(f) } : f));
  const list = copiesOf(repo_ + from);
  if (!list.length) return;
  files = files.map((f) => (list.some((x) => x.id === f.id) ? { ...f, src: src(f) } : f));
  const ids = list.map((f) => f.id);
  serial(async () => { for (const f of files.filter((x) => ids.includes(x.id))) await db.putFile(f); });
}
const sameBytes = async (a, b) => { const h = async (x) => new Uint8Array(await crypto.subtle.digest('SHA-256', await x.arrayBuffer())).join(); return a.size === b.size && (await h(a)) === (await h(b)); };
// c è davvero l'originale di f? Dal server si scarica solo se è piccolo: se no bastano nome e dimensione uguali.
async function isOrigin(f, c) {
  const name = c.path.slice(c.path.lastIndexOf('/') + 1), dir = c.path.slice(0, c.path.lastIndexOf('/') + 1);
  if (c.repo === D.ID) return sameBytes(await D.read(c.path), await blobOf(f));
  if (f.src?.id) return (await S.folder(c.repo, dir)).some((x) => x.name === name && x.id === f.src.id);
  const small = c.size <= 100 * 1024;
  if (A.cleanName(name) !== f.name && !(f.src && (small || f.src.path.endsWith(`/${name}`)))) return false;
  return !small || sameBytes(await S.download(c.repo, c.path, c.size), await blobOf(f));
}
// L'id del contenuto arriva solo aprendo la cartella: si segna per i file che non lo hanno ancora.
function learn(at, dir, list) {
  const next = list.filter((x) => !x.dir && typeof x.id === 'string').flatMap((x) => copiesOf(at.id + dir + x.name).filter((f) => !f.src.id && O.compare(f.src, { ...x, id: null }) === 'same').map((f) => ({ ...f, src: { ...f.src, id: x.id, time: x.time } })));
  if (next.length) serial(async () => { putFiles(next); for (const f of next) await db.putFile(f); });
}
let relinking = false, relinkAt = 0;
const tried = new Map(); // ricerche già fatte senza risultato: si ripetono solo se cambiano i candidati
function relinkSoon() { clearTimeout(relinkAt); relinkAt = setTimeout(() => relink().catch(console.warn), 400); }
async function relink(anyway) { // anyway: anche se "Aggiungi file" è chiuso
  if (relinking || syncing || quiet || changing || X.state.busy || (!sea.open && !anyway) || (D.available && D.state.granted && !D.state.ready)) return;
  relinking = true;
  try {
    const { seen: there, lost: all } = O.look([...files, ...T.asFiles((k) => copiesOf(k).length)], [...D.libs(), ...X.all()]), found = new Map(), lost = all.filter((l) => !l.f.key);
    let tags = false;
    for (const { f, list } of all) { // originali con un tag ma senza copie nell'app
      const c = f.key && T.match(f, list.filter((x) => !gone.has(x.repo + x.path) && !T.of(x.repo + x.path).length));
      if (c) { T.move(f.key, c.repo + c.path); tags = true; }
    }
    for (const [id, time] of there) { const f = files.find((x) => x.id === id); if (f && !f.src.time && time) found.set(id, { ...f.src, time }); }
    for (const { f, list } of lost) {
      const mark = list.map((c) => c.repo + c.path).join('\n');
      if (tried.get(f.id) === mark) continue;
      let ok = true;
      for (const c of list) {
        if (gone.has(c.repo + c.path) || [...found.values()].some((s) => s.repo === c.repo && s.path === c.path)) continue;
        try { if (await isOrigin(f, c)) { found.set(f.id, O.clean({ ...c, id: f.src?.repo !== D.ID && c.repo !== D.ID ? f.src?.id : null })); break; } } catch (e) { console.warn(e); ok = false; }
      }
      if (ok && !found.has(f.id)) tried.set(f.id, mark);
    }
    if (tags) redrawSea(true);
    if (!found.size) return;
    await serial(async () => {
      const list = files.filter((f) => found.has(f.id)).map((f) => {
        const src = found.get(f.id), key = src.repo + src.path;
        if (f.src) T.move(f.src.repo + f.src.path, key);
        const t = T.clean([...(f.tags ?? []), ...T.of(key)]);
        if (t.length) T.set([{ key, name: f.name, size: src.size, time: src.time, tags: t }]);
        return { ...f, src, ...(t.length && { tags: t }) };
      });
      for (const f of list) await db.putFile(f);
      putFiles(list);
    });
    redrawSea(true);
    if (!sea.open) render();
  } finally { relinking = false; }
}

const gone = new Set(); // originali appena tolti da Seafile: nascosti finché l'indice non è aggiornato
let syncing = null, syncAgain = false;
async function resync() {
  if (syncing) { syncAgain = true; return; }
  syncing = (async () => {
    do {
      syncAgain = false;
      const list = await S.libraries();
      await X.sync(list); // se ne era già partita una, può aver letto lo stato di prima
      await X.sync(list);
    } while (syncAgain);
    gone.clear();
    relinkSoon();
  })().catch(console.warn);
  await syncing;
  syncing = null;
}
// Corregge subito l'elenco sotto l'anteprima. to: l'elemento nuovo, o null se è stato eliminato.
function listChanged(at, dir, from, to) {
  if (gridPicks) { // la griglia aperta mostra anche i file a cui si è tolta la spunta
    if (from) gridPicks.delete(`${at.id}${dir}${from}`);
    if (to) gridPicks.set(`${at.id}${dir}${to.name}`, pickOf(at, dir + to.name, to));
  }
  if (from && from !== to?.name) T.gone(`${at.id}${dir}${from}`, true);
  if (to) T.gone(`${at.id}${dir}${to.name}`, false);
  if (from) { if (at.id !== D.ID) gone.add(`${at.id}${dir}${from}`); picked.delete(`${at.id}${dir}${from}`); }
  if (to) gone.delete(`${at.id}${dir}${to.name}`);
  if (sea.open && repo?.id === at.id && path === dir && at.id !== D.ID) shownList = [...shownList.filter((x) => x.name !== from), ...(to ? [to] : [])].sort((a, b) => !!b.dir - !!a.dir || a.name.localeCompare(b.name, 'it', { numeric: true, sensitivity: 'base' }));
  if (quiet) { if (at.id !== D.ID) stale = true; return; }
  if (at.id !== D.ID) resync();
  redrawSea(at.id !== D.ID || !T.empty());
}
function redrawSea(folder) {
  if (!sea.open || $('sea-browse').hidden) return;
  const top = sea.scrollTop;
  if ($('sea-list').dataset.found) searchSea(true); else if (folder) renderSea(shownList);
  countSea();
  sea.scrollTop = top;
}
// Molte modifiche agli originali: elenchi e indice si aggiornano una volta sola, alla fine.
let quiet = false, stale = false;
// tick: se lo fa un lavoro in coda. Risponde con il risultato di fn.
async function manyOriginals(fn, tick) {
  if (holding && !tick) return squeeze(fn);
  while (changing) await idle;
  take_();
  quiet = true;
  stale = false;
  holding = tick ?? null;
  let r;
  try { await D.batch(async () => { try { r = await fn(); } finally { holding = null; await letPass(); } }); } finally {
    quiet = false;
    leave_();
    if (stale) resync();
    redrawSea(stale || !T.empty());
  }
  return r;
}
const seaDid = (text, undo) => {
  $('sea-did').hidden = !text;
  $('sea-did-text').textContent = text;
  $('sea-did-undo').hidden = !undo;
  $('sea-did-undo').onclick = () => { seaDid(''); undo(); };
};
const outcome = (done, n, bad) => [n || !bad.length ? `${done} ${files_(n)}.` : '', bad.length && `${files_(bad.length)} no. ${originalText(bad[0])}`].filter(Boolean).join(' ');
const hopeless = (e) => ['net', 'login', 'slow', 'closed', 'full'].includes(e?.code); // inutile provare con gli altri
const pickedList = () => [...picked.values()];
function oldApk(list) {
  if (list.every((p) => p.source.origin.ready())) return false;
  seaError('Per modificare i file del telefono serve l’APK 1.17.');
  return true;
}
// pairs: { item: { key, dir, name, source }, name }. Risponde con quelli fatti, pronti per tornare indietro.
async function renameOriginals(pairs, tick, done) {
  await manyOriginals(async () => {
    const todo = R.steps(pairs), now = new Map(pairs.map((p) => [p.item.key, { ...p.item, old: p.item.name }])), bad = new Map(), temps = new Set();
    let n = 0;
    for (const s of todo) {
      const x = now.get(s.key);
      if (bad.has(s.key)) continue;
      if (!(await tick(n++, todo.length, x.name)) && !temps.size) break;
      try {
        x.name = await x.source.origin.rename(s.to);
        x.source = x.source.origin.moved(x.name);
        if (s.temp) temps.add(s.key); else temps.delete(s.key);
      } catch (e) {
        console.warn(e);
        bad.set(s.key, e);
        temps.delete(s.key);
        if (hopeless(e)) break;
      }
    }
    done([...now.values()].filter((x) => x.name !== x.old).map((x) => ({ item: { key: x.key, dir: x.dir, name: x.name, source: x.source }, name: x.old })), [...bad.values()]);
  }, tick);
}
$('sea-name').onclick = () => {
  const list = pickedList();
  if (oldApk(list)) return;
  seaDid('');
  const here = repo && shownList.map((x) => x.name), at = repo && `${repo.id}${path}`;
  openRename(list.map((p) => ({ key: `${p.repo}${p.path}`, dir: `${p.repo}${p.path.slice(0, p.path.lastIndexOf('/') + 1)}`, name: p.name, time: p.time && p.time * 1000, source: p.source })), {
    text: 'Cambia il nome degli originali.', max: 200, see: $('sea-grid'), date: 'La data è quella dell’ultima modifica del file.',
    taken: (dir) => (dir.startsWith(D.ID) ? D.folder(dir.slice(D.ID.length)).map((x) => x.name) : dir === at ? here : []),
    job: () => `Rinomino ${files_(list.length)}`,
    run: async (pairs, tick) => {
      let end;
      await renameOriginals(pairs, tick, (back, bad) => { end = told(outcome('Rinominati', back.length, bad), bad, back.length && (() => addJob('Rimetto i nomi di prima', async (t) => {
        let r;
        await renameOriginals(back, t, (again, no) => { r = told(no.length ? outcome('Ripristinati', again.length, no) : 'Nomi di prima ripristinati.', no); });
        return r;
      }))); });
      return end;
    },
  });
};
// list: { repo, name, source }. Risponde { done: quelli eliminati, backs: come ripristinarli, bad: errori }.
async function removeOriginals(list, tick) {
  const heads = new Map(), done = [], backs = [], bad = [];
  for (const [i, p] of list.entries()) {
    if (!(await tick(i, list.length, p.name))) break;
    try {
      if (p.repo !== D.ID && !heads.has(p.repo)) heads.set(p.repo, (await S.about(p.repo)).head);
      const back = await p.source.origin.remove(heads.get(p.repo));
      done.push(p);
      if (back) backs.push(back);
    } catch (e) {
      console.warn(e);
      bad.push(e);
      if (hopeless(e)) break;
    }
  }
  return { done, backs, bad };
}
$('sea-del').onclick = () => {
  const list = pickedList(), places = new Map();
  if (oldApk(list)) return;
  seaDid('');
  for (const p of list) places.set(p.source.origin.where, (places.get(p.source.origin.where) ?? 0) + 1);
  const where = [...places].map(([w, n]) => `${n} da ${w}`), phone = list.some((p) => p.repo === D.ID), server = list.some((p) => p.repo !== D.ID);
  openBulk({
    title: `Eliminare ${list.length === 1 ? '1 originale' : `${list.length} originali`}?`,
    text: [`${where.slice(0, 5).join(', ')}${where.length > 5 ? ` e da altre ${where.length - 5} cartelle` : ''}.`,
      phone && (D.state.trash ? 'Quelli del telefono restano 30 giorni nel cestino, da cui puoi ripristinarli.' : 'Quelli del telefono si eliminano per sempre, perché questo telefono non ha un cestino.'),
      server && binText(list.map((p) => p.repo)),
      'Le copie già aggiunte all’app restano.'].filter(Boolean).join(' '),
    names: list.map((p) => p.name), go: 'Elimina gli originali', late: true, see: $('sea-grid'),
    job: () => `Elimino ${list.length === 1 ? '1 originale' : `${list.length} originali`}`,
    run: async (tick) => {
      const { done, backs, bad } = await manyOriginals(() => removeOriginals(list, tick), tick), n = done.length;
      return told(outcome('Eliminati', n, bad), bad, backs.length && (() => addJob(`Ripristino ${files_(backs.length)}`, (t) => manyOriginals(async () => {
        const no = [];
        let ok = 0;
        for (const b of backs) {
          if (!(await t(ok + no.length, backs.length))) break;
          try { await b(); ok++; } catch (e) { console.warn(e); no.push(e); if (hopeless(e)) break; }
        }
        return told(outcome('Ripristinati', ok, no), no);
      }, t))));
    },
  });
};
let gridPicks = null;
$('sea-grid').onclick = () => {
  gridPicks = new Map(picked);
  openGrid({
    list: () => [...gridPicks].map(([key, p]) => ({ key, name: p.name, source: p.source, on: picked.has(key) })),
    toggle: (key, on) => { if (on) picked.set(key, gridPicks.get(key)); else picked.delete(key); },
    done: () => { gridPicks = null; browseKeep(); countSea(); }, rename: $('sea-name'), remove: $('sea-del'),
  });
};
const direct = (p) => isNative && p.repo === D.ID && D.uri(p.path); // dal telefono si passa l'indirizzo, senza copiare
const readOriginal = (p) => { if (p.repo === D.ID) return D.read(p.path); S.anew(p.repo, p.path); return S.download(p.repo, p.path, p.size); };
const shareItem = async (p) => (direct(p) ? { uri: direct(p) } : { blob: await readOriginal(p), name: A.cleanName(p.name, 120) });
$('sea-tag').onclick = () => openTags(pickedList().map((pick) => ({ pick })), (text, back) => seaDid(text, () => { seaDid(''); back(); }));
$('sea-share').onclick = () => {
  const list = pickedList(), ok = list.filter((p) => direct(p) || !p.big);
  if (!ok.length) return seaError('Questi file sono troppo grandi da condividere da qui.');
  seaDid('');
  seaBusy('Preparo i file…', async (live) => {
    try {
      const items = [];
      for (const [i, p] of ok.entries()) {
        if (!direct(p)) $('sea-busy').textContent = `Preparo ${i + 1} di ${ok.length}: ${p.name}`;
        items.push(await shareItem(p));
        if (!live()) return;
      }
      leaving();
      await (isNative ? A.shareAll : A.shareWeb)(items);
      if (ok.length < list.length) seaDid(`${files_(list.length - ok.length)} no: troppo grandi da condividere da qui.`);
    } catch (e) { console.warn(e); if (live()) seaError(originalText(e)); }
  });
};

/* ---------- sposta e copia gli originali ---------- */
// Un file p verso { at, dir }. Risponde { undo } oppure null se era già lì.
async function transferOne(p, { at, dir }, move) {
  const cut = p.path.lastIndexOf('/') + 1, from = p.path.slice(0, cut), old = p.path.slice(cut), phone = p.repo === D.ID, toPhone = at.id === D.ID;
  if (move && p.repo === at.id && from === dir) return null;
  const here = p.source.origin.at, x = { name: old, dir: false, size: p.size, time: p.time };
  const arrived = (name) => { if (move) follow(p.repo, p.path, at.id, dir + name); else T.move(p.repo + p.path, at.id + dir + name, true); listChanged(at, dir, null, { ...x, name }); }, left_ = () => listChanged(here, from, old, null);
  const back = () => listChanged(here, from, null, x);
  let name;
  if (phone === toPhone) { // dentro il telefono, o da server a server
    name = await (phone ? D.transfer(p.path, dir, move) : S.transfer(p.repo, p.path, at.id, dir, move, p.size));
    arrived(name);
    if (move) left_();
    return { name, undo: async () => {
      if (!move) { await (phone ? D.remove(dir + name) : S.remove(at.id, dir + name)); return listChanged(at, dir, name, null); }
      let n = await (phone ? D.transfer(dir + name, from, true) : S.transfer(at.id, dir + name, p.repo, from, true, p.size));
      if (n !== old) n = await (phone ? D : S).rename(...(phone ? [from + n, old] : [p.repo, from + n, old]));
      follow(at.id, dir + name, p.repo, from + n);
      listChanged(at, dir, name, null);
      back();
    } };
  }
  name = phone ? await S.fromPhone(at.id, dir, { name: old, path: D.pathOf(p.path), time: p.time }, (url) => D.send(p.path, url, dir)) : await S.withLink(p.repo, p.path, (url) => D.save(url, dir, p));
  arrived(name);
  let key = null;
  if (move) { // solo adesso che la copia è completa; l'originale va nel cestino
    key = await (phone ? D.remove(p.path) : S.remove(p.repo, p.path));
    left_();
  }
  return { name, undo: move && !key ? null : async () => {
    if (move) { await (phone ? D.restore(key) : S.restore(p.repo, p.path, key)); follow(at.id, dir + name, p.repo, p.path); back(); }
    await (toPhone ? D.remove(dir + name) : S.remove(at.id, dir + name));
    listChanged(at, dir, name, null);
  } };
}
function startTransfer(move) {
  const list = pickedList();
  if (list.some((p) => p.repo === D.ID) && !D.state.move) return seaError('Per spostare e copiare i file del telefono serve l’APK 1.19.');
  seaDid('');
  seaError('');
  openDest(`${move ? 'Sposta' : 'Copia'} ${files_(list.length)}`, move ? 'Sposta qui' : 'Copia qui', (to) => { transferJob(list, to, move); });
}
const transferJob = (list, to, move) => {
  for (const p of list) picked.delete(`${p.repo}${p.path}`);
  browseKeep();
  countSea();
  return addJob(`${move ? 'Sposto' : 'Copio'} ${files_(list.length)} in ${placeText(to.at, to.dir)}`, (tick) => manyOriginals(async () => {
    const undos = [], bad = [], left = [];
    let n = 0, same = 0;
    for (const [i, p] of list.entries()) {
      if (!(await tick(i, list.length, `${p.name} (${A.fmtSize(p.size)})`))) break;
      try {
        const r = await transferOne(p, to, move);
        if (!r) { same++; continue; }
        n++;
        undos.push(r.undo);
      } catch (e) {
        console.warn(e);
        bad.push(e);
        left.push(p);
        if (hopeless(e) || e?.code === 'FULL') { left.push(...list.slice(i + 1)); break; }
      }
    }
    browseKeep();
    const text = n || bad.length ? `${outcome(move ? 'Spostati' : 'Copiati', n, bad)} In ${placeText(to.at, to.dir)}.` : same ? 'I file erano già lì.' : '';
    return { ...told(text, bad, n && undos.every(Boolean) && (() => addJob(`Rimetto a posto ${files_(n)}`, (t) => manyOriginals(async () => {
      const no = [];
      let ok = 0;
      for (const u of undos.toReversed()) {
        if (!(await t(ok + no.length, undos.length))) break;
        try { await u(); ok++; } catch (e) { console.warn(e); no.push(e); if (hopeless(e)) break; }
      }
      return told(no.length ? outcome('Annullati', ok, no) : 'Tutto come prima.', no);
    }, t)))), retry: left.length ? () => transferJob(left, to, move) : undefined };
  }, tick));
};
$('sea-move').onclick = () => startTransfer(true);
$('sea-copy').onclick = () => startTransfer(false);

/* ---------- scelta della cartella di arrivo ---------- */
const dest = $('dest'), mk = $('mk');
const placeText = (at, dir) => [at.id === D.ID ? D.NAME : at.name, ...dir.split('/').filter(Boolean)].join(' / ');
let to_ = { at: null, dir: '/' }, destRun = 0, destThen = null; // at: null = elenco delle librerie
const destError = (t) => { $('dest-error').textContent = t; $('dest-error').hidden = !t; };
const phoneReady = () => D.available && D.state.granted && D.state.move;
function openDest(title, go, then) {
  destThen = then;
  $('dest-title').textContent = title;
  $('dest-go').textContent = go;
  $('dest-no').textContent = 'Annulla';
  $('to-phone').hidden = !phoneReady();
  $('to-sea').hidden = !S.account();
  $('dest-places').hidden = !phoneReady() || !S.account();
  const start = repo && path !== TRASH ? { at: repo, dir: path } : phoneReady() && place !== 'sea' ? { at: PHONE, dir: '/' } : { at: null, dir: '/' };
  dest.showModal();
  showDest(start.at?.id === D.ID && !phoneReady() ? { at: null, dir: '/' } : start);
  $('dest-title').focus();
}
async function showDest(next) {
  const run = ++destRun;
  destError('');
  $('dest-go').disabled = true;
  $('dest-busy').textContent = next.at?.id === D.ID ? '' : 'Carico…';
  let list;
  try {
    if (!next.at) { const all = await S.libraries(); list = Object.assign(all.map((r) => ({ name: r.name, to: { at: r, dir: '/' } })), { failed: all.failed }); }
    else {
      if (next.at.id === D.ID) await D.look(next.dir).catch(console.warn);
      const all = next.at.id === D.ID ? D.folder(next.dir) : await S.folder(next.at.id, next.dir);
      list = all.filter((x) => x.dir && (hiddenOn() || !x.name.startsWith('.'))).map((x) => ({ name: x.name, to: { at: next.at, dir: `${next.dir}${x.name}/` } }));
    }
  } catch (e) {
    if (run !== destRun) return;
    console.warn(e);
    $('dest-busy').textContent = '';
    $('dest-go').disabled = !to_.at;
    return destError(e.code === 'password' ? 'Questa libreria è cifrata: aprila prima da "Aggiungi file" con la sua password, poi riprova.' : originalText(e));
  }
  if (run !== destRun) return;
  to_ = next;
  const phone = next.at?.id === D.ID;
  $('to-phone').setAttribute('aria-pressed', phone);
  $('to-sea').setAttribute('aria-pressed', !phone);
  $('dest-path').textContent = next.at ? placeText(next.at, next.dir) : 'Scegli dove';
  $('dest-up').hidden = !next.at || (phone && next.dir === '/');
  $('dest-mk').hidden = !next.at;
  $('dest-busy').textContent = list.length ? '' : 'Qui non ci sono altre cartelle.';
  $('dest-go').disabled = !next.at;
  $('dest-list').replaceChildren(...list.map((x) => {
    const li = el('li'), b = el('button', 'sea-dir');
    b.type = 'button';
    b.append(icon('dossier'), el('span', 'pick-text', x.name), icon('right'));
    b.onclick = () => showDest(x.to);
    li.append(b);
    return li;
  }));
  if (list.failed?.length) destError(`${S.NAMES[list.failed[0].service]}: ${seaText(list.failed[0].error)}`);
  dest.scrollTop = 0;
}
$('to-phone').onclick = () => showDest({ at: PHONE, dir: '/' });
$('to-sea').onclick = () => showDest({ at: null, dir: '/' });
$('dest-up').onclick = () => showDest(to_.dir === '/' ? { at: null, dir: '/' } : { at: to_.at, dir: up(to_.dir) });
$('dest-mk').onclick = () => newFolder(to_.at, to_.dir, (name) => showDest({ at: to_.at, dir: `${to_.dir}${name}/` }));
$('dest-no').onclick = () => dest.close();
dest.onclose = () => { destRun++; destThen = null; }; // a metà lavoro: si ferma dopo il file in corso
$('dest-form').onsubmit = async (e) => {
  e.preventDefault();
  if ($('dest-go').disabled) return;
  const then = destThen, run = ++destRun, lock = [...dest.querySelectorAll('button:not(#dest-no)')];
  for (const b of lock) b.disabled = true;
  $('dest-no').textContent = 'Ferma';
  destError('');
  try { await then(to_, (t) => { if (destThen === then) $('dest-busy').textContent = t; return destThen === then; }); } finally {
    for (const b of lock) b.disabled = false;
    if (destThen === then && run === destRun) dest.close();
  }
};
let mkJob = null;
function newFolder(at, dir, then) {
  mkJob = { at, dir, then };
  showName('Nuova cartella', `Nome, in ${placeText(at, dir)}`, '', 'Crea');
}
// o: { title, label, value, go, run(nome) -> testo dell'errore, o niente }
function askName(o) {
  mkJob = { ask: o.run };
  showName(o.title, o.label, o.value, o.go);
  $('mk-name').select();
}
function showName(title, label, value, go) {
  $('mk-title').textContent = title;
  $('mk-where').textContent = label;
  $('mk-go').textContent = go;
  $('mk-name').maxLength = mkJob.ask ? 60 : 100;
  $('mk-name').value = value;
  $('mk-error').hidden = true;
  $('mk-go').disabled = false;
  mk.showModal();
  $('mk-name').focus();
}
$('mk-form').onsubmit = async (e) => {
  e.preventDefault();
  if ($('mk-go').disabled) return;
  if (mkJob.ask) {
    const text = $('mk-name').value.trim(), bad = text ? mkJob.ask(text) : 'Scrivi un nome.';
    if (!bad) return mk.close();
    $('mk-error').textContent = bad;
    $('mk-error').hidden = false;
    return $('mk-name').focus();
  }
  const { at, dir, then } = mkJob, name = $('mk-name').value.replace(/[\u0000-\u001f\\/:*?"<>|]/g, '_').replace(/^[.\s]+|[.\s]+$/g, '');
  if (!name) return $('mk-name').focus();
  const fail = (t) => { $('mk-error').textContent = t; $('mk-error').hidden = false; };
  $('mk-go').disabled = true;
  try {
    if (at.id !== D.ID && (await S.folder(at.id, dir)).some((x) => x.name.toLowerCase() === name.toLowerCase())) return fail('Qui c’è già qualcosa con questo nome.');
    const got = await (at.id === D.ID ? D.mkdir(dir, name) : S.mkdir(at.id, dir, name));
    if (at.id !== D.ID) listChanged(at, dir, null, { name: got, dir: true, size: 0, time: 0 });
    mk.close();
    then?.(got);
  } catch (err) { console.warn(err); fail(err?.code === 'EXISTS' ? 'Qui c’è già qualcosa con questo nome.' : originalText(err)); } finally { $('mk-go').disabled = false; }
};
$('mk-no').onclick = () => mk.close();
$('sea-mk').onclick = () => newFolder(repo, path, (name) => seaDid(`Creata la cartella "${name}".`));
for (const d of [dest, mk]) d.addEventListener('click', (e) => { if (e.target === d && $('dest-no').textContent === 'Annulla') d.close(); });
$('sea-none').onclick = () => { picked.clear(); browseKeep(); countSea(); };
const ticks = () => [...$('sea-list').querySelectorAll('input')];
$('sea-all').onclick = () => {
  const list = ticks(), on = list.some((i) => !i.checked);
  for (const i of list) if (i.checked !== on) { i.checked = on; i.onchange(); }
};
function originalSource(at, full, x) {
  const phone = at.id === D.ID, cut = full.lastIndexOf('/') + 1, dir = full.slice(0, cut), place = [at.name, ...dir.split('/').filter(Boolean)].join(' / ');
  const base = phone ? D.source({ ...x, path: full }) : { ...S.source(at, full, x), video: seaVideo(at, full, x) };
  if (phone) { const uri = D.uri(full); Object.assign(base.video, { noFull: !S.nativeVideo(), ...(uri && { other: () => A.openUri(uri, { name: x.name, type: S.typeOf(x.name) }) }) }); }
  return {
    ...base, ...(phone && K.kindOf(x) !== 'text' && x.size > 150 * 2 ** 20 && { big: true }),
    origin: {
      at, time: x.time, key: `${at.id}${full}`,
      pick: () => pickOf(at, full, x),
      where: phone ? place : S.serviceOf(at.id) === 'nextcloud' ? place : `Seafile (${place})`,
      ready: () => !phone || D.state.edit,
      trash: () => (!phone ? `Sparisce anche dagli altri dispositivi e per chi lo condivide. ${S.hasTrash(at.id) ? `Resta nel cestino ${S.serviceOf(at.id) === 'nextcloud' ? 'di Nextcloud' : 'della libreria su Seafile'}.` : 'Il server non ha un cestino: è un’eliminazione definitiva.'}`
        : D.state.trash ? 'Resta 30 giorni nel cestino, da cui puoi ripristinarlo.' : 'Questo telefono non ha un cestino: è un’eliminazione definitiva.'),
      rename: async (name) => {
        const was = picked.has(`${at.id}${full}`), got = await (phone ? D : S).rename(...(phone ? [full, name] : [at.id, full, name]));
        follow(at.id, full, at.id, dir + got);
        listChanged(at, dir, x.name, { ...x, name: got });
        if (was) { picked.set(`${at.id}${dir}${got}`, pickOf(at, dir + got, { ...x, name: got })); browseKeep(); countSea(); }
        return got;
      },
      moved: (name) => originalSource(at, dir + name, { ...x, name, path: dir + name }),
      remove: async (head) => {
        const key = await (phone ? D.remove(full) : S.remove(at.id, full, head));
        listChanged(at, dir, x.name, null);
        return key && (async () => {
          await (phone ? D.restore(key) : S.restore(at.id, full, key));
          listChanged(at, dir, null, x);
        });
      },
    },
  };
}
const pickOf = (at, full, x) => ({ id: at.id !== D.ID && typeof x.id === 'string' ? x.id : null, repo: at.id, path: full, size: x.size, name: x.name, time: x.time, big: x.size > S.maxSize(at, A.MAX), source: originalSource(at, full, x) });
function seaFile(at, full, x, name, where) {
  const li = el('li'), l = el('label', 'switch sea-file'), i = el('input'), t = el('span', 'pick-text');
  const key = `${at.id}${full}`, max = S.maxSize(at, A.MAX), big = x.size > max;
  i.type = 'checkbox';
  i.className = 'tick';
  i.dataset.key = key;
  i.checked = picked.has(key);
  i.onchange = () => { if (i.checked) picked.set(key, pickOf(at, full, x)); else picked.delete(key); countSea(); };
  const about = [x.time && new Date(x.time * 1000).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' }), big ? `${A.fmtSize(x.size)}, troppo grande: il massimo è ${max / 2 ** 20} MB` : A.fmtSize(x.size)];
  t.append(name, el('span', 'due', about.filter(Boolean).join(' · ')));
  if (where) t.append(el('span', 'due', where));
  const here = seaSink?.has(key) ?? [], other = [...new Set(copiesOf(key).filter((f) => !here.some((h) => h.id === f.id)).map((f) => F.pathOf(folders, F.placeOf(f, todos)) || 'Senza relazione'))];
  const edited = [...here, ...copiesOf(key)].every((f) => (f.edited ? f.src.size : f.size) !== x.size) ? '. Poi l’originale è cambiato' : '';
  if (here.length || other.length) t.append(el('span', 'due added', `Già aggiunto ${[here.length && seaSink.where, other.length && `in ${other.join(', ')}`].filter(Boolean).join(' e ')}${edited}`));
  t.append(...tagLine(T.of(key)));
  const device = at.id === D.ID, kind = K.kindOf(x);
  peeks.set(l, originalSource(at, full, x));
  const mark = el('span', 'ext', A.ext(x.name));
  if (kind === 'image' && !at.encrypted) seen.observe(Object.assign(mark, { thumb: { key: `${key} ${x.time}`, get: () => (device ? D.thumb(full) : S.icon96(at.id, full).then((b) => URL.createObjectURL(b))) } }));
  l.append(i, mark, t);
  li.append(l);
  if (here.length) {
    const b = el('button', 'added-switch');
    b.type = 'button';
    b.setAttribute('role', 'switch');
    b.setAttribute('aria-checked', 'true');
    b.setAttribute('aria-label', `Aggiunto ${seaSink.where}: ${x.name}`);
    b.onclick = () => {
      const to = seaSink, back = to.drop(here), again = () => serial(async () => redrawSea(true));
      again();
      seaDid(`Tolto ${to.from}. L’originale resta dov’è.`, () => { back(); again(); });
    };
    li.append(b);
  }
  return li;
}
const inPlace = (x) => [x.library, ...x.folder.split('/').filter(Boolean)].join(' / ');
// File e cartelle che cominciano con un punto, sul telefono e su Seafile.
const hiddenOn = () => localStorage.getItem('nascosti') === 'si';
$('q-hidden').checked = hiddenOn();
if (D.available) D.showHidden(hiddenOn());
$('q-hidden').onchange = () => {
  const on = $('q-hidden').checked;
  localStorage.setItem('nascosti', on ? 'si' : 'no');
  const inside = !on && repo && D.isHidden(path); // si era dentro una cartella nascosta
  if (inside) path = '/';
  if (D.available) { D.showHidden(on).catch(console.warn); if (place === 'phone' && path !== TRASH) D.look(path).catch(console.warn); }
  if (place === 'phone') shownList = phoneList(path);
  if ($('sea-list').dataset.found && !(inside && place === 'sea')) searchSea(true);
  else if (inside && place === 'sea') browse({ repo, path });
  else renderSea(shownList);
  hiddenNote();
};
function hiddenNote() {
  const on = hiddenOn() && D.state.granted, old_ = on && !D.state.hidden;
  $('q-hidden-note').textContent = old_ ? 'Per vedere quelli del telefono serve l’APK 1.24.0. Su Seafile e Nextcloud si vedono già.' : 'Cerco i file nascosti del telefono…';
  $('q-hidden-note').hidden = !(old_ || (on && D.state.looking));
}
function renderSea(list) {
  sortShown = $('q-sort').value;
  shownList = list;
  hiddenNote();
  const full = list.length;
  if (!hiddenOn() && repo && path !== TRASH) list = list.filter((x) => !x.name.startsWith('.'));
  const less = full - list.length;
  if ($('q-sort').value && path !== TRASH && (repo || place === 'recent')) list = inOrder(list);
  delete $('sea-list').dataset.found;
  const phone = place !== 'sea', gate = phone && !(D.available && D.state.granted), top = phone ? path === '/' : !repo;
  $('sea-title').textContent = phone && top ? 'Aggiungi file' : !repo ? 'Cloud' : path === '/' ? repo.name : path === TRASH ? 'Eliminati da qui' : path.split('/').at(-2);
  $('sea-up').hidden = top;
  if (!top) $('sea-up-text').textContent = path === '/' ? 'Cloud' : up(path) === '/' ? repo.name : up(path).split('/').at(-2);
  $('sea-gate').hidden = !gate;
  $('sea-allow').hidden = $('sea-why').hidden = !D.available;
  $('sea-old').hidden = !isNative || D.available;
  $('sea-pick').hidden = !phone;
  $('sea-pick').textContent = isNative ? 'Scegli con il selettore di Android' : 'Scegli dal dispositivo';
  $('sea-pick').className = gate && !D.available ? 'primary' : 'chip';
  const wait = phone && !gate && (place === 'recent' ? !list.length : true) && !D.state.ready && !D.state.error;
  $('sea-empty').textContent = wait ? 'Leggo i file del telefono…' : phone && D.state.error ? 'Non riesco a leggere i file del telefono.' : less ? 'Qui ci sono solo file nascosti.' : 'Qui non c’è niente.';
  $('sea-empty').hidden = list.length > 0 || gate;
  $('sea-found').textContent = less ? (less === 1 ? '1 elemento nascosto' : `${less} elementi nascosti`) : '';
  $('sea-more').hidden = true;
  $('sea-list').replaceChildren(...list.map((x) => (path === TRASH ? binRow(x) : place === 'recent' && !repo ? seaFile(PHONE, x.path, x, el('span', '', x.name), inPlace(x))
    : !repo ? seaDir(x.name, [S.linked().length > 1 && x.name !== S.nameOf(x.id) && S.nameOf(x.id), x.encrypted && 'Cifrata'].filter(Boolean).join(' · '), { repo: x, path: '/' })
      : x.dir ? seaDir(x.name, null, { repo, path: `${path}${x.name}/` }) : seaFile(repo, path + x.name, x, el('span', '', x.name)))));
  const join = !phone && !repo ? Object.keys(S.NAMES).filter((x) => !S.SERVICES[x].account()) : [];
  $('sea-join').hidden = !join.length;
  for (const x of Object.keys(S.NAMES)) $(`join-${x}`).hidden = !join.includes(x);
  if (join.length === Object.keys(S.NAMES).length) $('sea-empty').textContent = 'Collega un servizio per sfogliare i suoi file e copiarli qui. Le copie restano disponibili anche senza rete.';
  const bin = place === 'phone' && path === '/' && !gate ? D.bin().length : 0;
  if (bin) $('sea-list').append(seaDir(`Eliminati da qui (${bin})`, null, { repo: PHONE, path: TRASH }));
  countSea();
  $('sea-ok').hidden = !seaSink;
  sea.scrollTop = 0;
  if (!$('sea-find').matches(':focus')) $('sea-title').focus({ preventScroll: true });
}

/* ---------- ricerca nel telefono e su Seafile ---------- */
const FILTERS = ['kind', 'lib', 'size', 'tag', 'from', 'to', 'sort'];
function renderTagFilter() {
  const v = $('q-tag').value;
  $('q-tag').replaceChildren(new Option('Tutti', ''), new Option('Con un tag', '*'), new Option('Senza tag', '-'), ...T.union(T.lists()).map((t) => new Option(`#${t}`, t)));
  $('q-tag').value = v;
  if ($('q-tag').selectedIndex < 0) $('q-tag').value = '';
}
$('q-more').addEventListener('toggle', renderTagFilter);
// L'ordine scelto vale anche per la cartella aperta: prima le cartelle, poi i file.
let sortShown = '';
function inOrder(list) {
  const by = $('q-sort').value, key = (x) => (repo ? repo.id + path + x.name : D.ID + x.path), name = (a, b) => a.name.localeCompare(b.name, 'it', { numeric: true, sensitivity: 'base' });
  const sorts = { name, path: (a, b) => (repo ? name(a, b) : a.path.replaceAll('/', '\x01').localeCompare(b.path.replaceAll('/', '\x01'), 'it', { numeric: true, sensitivity: 'base' })), time: (a, b) => (b.time ?? 0) - (a.time ?? 0), size: (a, b) => (b.size ?? 0) - (a.size ?? 0), tag: T.byTag((x) => T.of(key(x)), name) };
  return [...list].sort((a, b) => !!b.dir - !!a.dir || (a.dir ? name : sorts[by])(a, b));
}
const SIZES = { a: { max: 2 ** 20 }, b: { min: 2 ** 20, max: 10 * 2 ** 20 }, c: { min: 10 * 2 ** 20, max: 50 * 2 ** 20 }, d: { min: 50 * 2 ** 20 } };
$('q-kind').append(...Object.entries(Q.KINDS).map(([v, [name]]) => new Option(name, v)));
function resetFilters() {
  for (const f of FILTERS) $(`q-${f}`).value = '';
  $('q-more').open = false;
  countFilters();
}
function countFilters() {
  const n = FILTERS.filter((f) => $(`q-${f}`).value).length;
  $('q-label').textContent = n ? `Filtri e ordine (${n})` : 'Filtri e ordine';
}
const daySeconds = (v, add = 0) => { if (!v) return 0; const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d + add).getTime() / 1000; };
function searchSea(keep) {
  if (!keep) limit = 100;
  const q = Q.parse($('sea-find').value), f = { kind: $('q-kind').value, lib: $('q-lib').value, sort: $('q-sort').value, tag: $('q-tag').value, tagsOf: T.of, from: daySeconds($('q-from').value), to: daySeconds($('q-to').value, 1), ...SIZES[$('q-size').value], visible: !hiddenOn() };
  countFilters();
  if (!Q.active(q, f)) { if ($('sea-list').dataset.found || sortShown !== f.sort) renderSea(shownList); return; }
  const { total, items: found } = Q.search([...D.libs(), ...X.all()], q, f, limit), items = found.filter((x) => !gone.has(x.lib + x.path));
  $('sea-list').dataset.found = '1';
  $('sea-up').hidden = true;
  $('sea-gate').hidden = $('sea-pick').hidden = $('sea-join').hidden = true;
  $('sea-title').textContent = 'Cerca';
  $('sea-found').textContent = total ? `${total.toLocaleString('it-IT')} ${total === 1 ? 'risultato' : 'risultati'}` : '';
  $('sea-empty').textContent = X.state.busy ? 'Ancora niente. Sto leggendo le altre librerie.' : 'Nessun file trovato.';
  $('sea-empty').hidden = total > 0;
  $('sea-more').hidden = total <= items.length;
  $('sea-list').replaceChildren(...items.map((x) => {
    const at = { id: x.lib, name: x.library, encrypted: false }, name = el('span');
    name.append(...Q.marks(x.name, q.all).map(([t, on]) => (on ? el('mark', '', t) : t)));
    const where = inPlace(x);
    return x.dir ? seaDir(name, where, { repo: at, path: `${x.path}/`, jump: true }) : seaFile(at, x.path, x, name, where);
  }));
  countSea();
}
let typing = 0;
$('sea-find').oninput = () => { clearTimeout(typing); typing = setTimeout(() => { if (sea.open) { searchSea(); sea.scrollTop = 0; } }, 60); };
$('sea-find').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('sea-find').blur(); } }; // chiude la tastiera, non aggiunge i file
for (const f of FILTERS) $(`q-${f}`).onchange = () => searchSea();
$('q-reset').onclick = () => { for (const f of FILTERS) $(`q-${f}`).value = ''; searchSea(); };
$('sea-more').onclick = () => { limit += 200; searchSea(true); };
let lastLibs = '';
X.onChange(() => indexChanged());
function indexChanged() {
  const { busy, count, error, locked } = X.state, libs = [...D.libs(), ...X.all()], n = libs.reduce((a, l) => a + l.files, 0).toLocaleString('it-IT');
  $('sea-index').textContent = busy ? `Preparo la ricerca: leggo ${busy}${count ? `, ${count.toLocaleString('it-IT')} elementi` : ''}…`
    : error ? `Ricerca non aggiornata: qualche libreria non si legge. ${n} file già pronti.`
      : libs.length ? `La ricerca copre ${n} file${locked ? ', escluse le librerie cifrate' : ''}.` : '';
  if (sea.open) relinkSoon();
  const key = libs.map((l) => l.id + l.head).join();
  if (key === lastLibs) return;
  lastLibs = key;
  const v = $('q-lib').value;
  $('q-lib').replaceChildren(new Option('Ovunque', ''), ...libs.sort((a, b) => a.name.localeCompare(b.name, 'it')).map((l) => new Option(l.name, l.id)));
  $('q-lib').value = v;
  if ($('q-lib').selectedIndex < 0) $('q-lib').value = '';
  if (sea.open && $('sea-list').dataset.found) searchSea(true);
}
const originOf = (p) => O.clean({ repo: p.repo, path: p.path, size: p.size, time: p.time, id: p.id });
const isHere = (p) => !!seaSink?.has(p.repo + p.path).some((f) => (f.edited ? f.src.size : f.size) === p.size);
const addable = () => [...picked.values()].filter((p) => !p.big && !isHere(p));
function countSea() {
  const n = picked.size, ok = addable().length, had = [...picked.values()].filter(isHere).length, list = ticks();
  $('sea-mk').hidden = !repo || path === TRASH || !!$('sea-list').dataset.found || (repo.id === D.ID && !phoneReady());
  $('sea-ok').textContent = ok ? `Aggiungi ${ok}` : 'Aggiungi';
  $('sea-ok').disabled = !ok;
  $('sea-marks').hidden = !n;
  $('sea-count').textContent = `${n === 1 ? '1 selezionato' : `${n} selezionati`}${had && seaSink ? `, ${had} già ${had === 1 ? 'aggiunto' : 'aggiunti'}` : ''}${n - ok - had && seaSink ? `, ${n - ok - had} ${n - ok - had === 1 ? 'troppo grande' : 'troppo grandi'} da aggiungere` : ''}`;
  $('sea-all').hidden = list.length < 2;
  $('sea-all').textContent = list.every((i) => i.checked) ? `Deseleziona questi ${list.length}` : `Seleziona questi ${list.length}`;
}
$('sea-up').onclick = () => browse(path === '/' ? null : { repo, path: up(path) });
$('sea-form').onsubmit = async (e) => {
  e.preventDefault();
  if ($('sea-ok').disabled) return;
  if (!$('sea-login').hidden) {
    const svc = S.SERVICES[joining], server = svc.serverUrl($('s-server').value), user = $('s-user').value.trim(), password = $('s-password').value, token = joining === 'seafile' ? $('s-token').value.trim() : '';
    if (!server) { seaError(`Scrivi l’indirizzo del server, per esempio https://${joining}.example.com.`); return $('s-server').focus(); }
    if (!token && !(user && password)) { seaError('Scrivi nome utente e password.'); return (user ? $('s-password') : $('s-user')).focus(); }
    return seaBusy('Mi collego…', async (live) => {
      try {
        await svc.connect({ server, user, password, token, otp: $('s-otp').value.trim() });
        if (!live()) return;
        $('s-password').value = '';
        render();
        browse();
      } catch (err) {
        if (!live()) return;
        seaError(err.code === 'login' && joining === 'nextcloud' ? 'Accesso rifiutato. Controlla nome utente e password. Se usi la verifica in due passaggi, serve una password per app.' : seaText(err));
        if (err.code === 'otp') { $('s-more').open = true; $('s-otp').focus(); }
      }
    });
  }
  if (!$('sea-lock').hidden) {
    const at = { repo, path };
    return seaBusy('Apro…', async (live) => {
      try { await S.unlock(repo.id, $('s-lock').value); if (live()) browse(at); } catch (err) { if (live()) seaError(seaText(err)); }
    });
  }
  const list = addable(), to = seaSink;
  for (const f of list) picked.delete(`${f.repo}${f.path}`);
  sea.close();
  addOriginals(list, to);
};
// Copia nell'app gli originali scelti. Se la scheda del todo intanto si chiude, si ferma.
function addOriginals(list, to) {
  const job = addJob(`Aggiungo ${files_(list.length)}${to.where ? ` ${to.where}` : ' al todo'}`, async (tick) => {
    const left = [];
    let n = 0, why = null;
    for (const [i, f] of list.entries()) {
      if (!(await tick(i, list.length, `${f.name} (${A.fmtSize(f.size)})`))) break;
      try {
        const r = await takeFiles([await readOriginal(f)], to, originOf(f));
        if (r.stop) break;
        if (r.n) n++; else left.push(f);
      } catch (e) {
        console.warn(e);
        why ??= `"${f.name}": ${f.repo === D.ID && !e.code ? 'non riesco a leggerlo.' : seaText(e)}`;
        left.push(f);
        if (hopeless(e)) { left.push(...list.slice(i + 1)); break; }
      }
    }
    const text = [n && (n === 1 ? '1 file aggiunto' : `${n} file aggiunti`), left.length && `${files_(left.length)} no. ${why ?? ''}`].filter(Boolean).join('. ');
    if (why) to.fail(text);
    return { text, bad: left.length, retry: left.length ? () => addOriginals(left, to) : undefined };
  });
  if (!to.where) adding = adding.then(() => job.over);
}
// Dopo un errore le spunte rispecchiano i file ancora da scaricare.
const browseKeep = () => { for (const i of $('sea-list').querySelectorAll('input')) i.checked = picked.has(i.dataset.key); };
$('sea-close').onclick = () => sea.close();
sea.onclick = (e) => { if (e.target === sea) sea.close(); };
sea.onclose = () => { seaRun++; $('s-password').value = ''; $('s-lock').value = ''; $('sea-busy').textContent = ''; $('sea-list').replaceChildren(); delete $('sea-list').dataset.found; clearTimeout(typing); drawQueue(); };
function renderSeaState() {
  for (const [x, svc] of Object.entries(S.SERVICES)) {
    const a = svc.account(), user = a?.user ?? a?.uid;
    $(`state-${x}`).textContent = a ? `Collegato a ${a.server.replace(/^https?:\/\//, '')}${user ? ` come ${user}` : ''}.` : 'Non collegato.';
    $(`set-${x}`).textContent = a ? 'Scollega' : 'Collega';
    $(`set-${x}`).setAttribute('aria-label', `${a ? 'Scollega' : 'Collega'} ${S.NAMES[x]}`);
  }
}
for (const [x, svc] of Object.entries(S.SERVICES)) {
  $(`join-${x}`).onclick = () => seaLogin(x);
  $(`set-${x}`).onclick = () => {
    if (!svc.account()) return openSea(null, x);
    svc.forget(true);
    X.clear(x);
    render();
    toast(`${S.NAMES[x]} scollegato. I file già aggiunti restano.`);
  };
}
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
  options($('f-folder'), 'Nessuna', F.tree(folders), (f) => F.pathOf(folders, f.id), value);

let newPerson = null;
const setNewPerson = (p) => { newPerson = p; $('folder-person').textContent = p?.name ?? 'Nessuno'; };
$('folder-person').onclick = () => choosePerson(newPerson?.id, setNewPerson);
function openFolders() {
  setNewPerson(null);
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
  options($('folder-parent'), 'Nessuna, è una relazione principale', F.tree(folders).filter((f) => !f.parent), (f) => f.name, parent);
  $('folder-list').replaceChildren(...F.tree(folders).map((f) => {
    const li = el('li', f.parent ? 'sub' : '');
    const name = el('input');
    name.type = 'text';
    name.maxLength = 60;
    name.value = f.name;
    name.setAttribute('aria-label', `Nome della ${f.parent ? 'sottorelazione' : 'relazione'} ${f.name}`);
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
        return folderError(`Eliminando "${f.name}"${f.parent ? '' : ' e le sue sottorelazioni'} todo e file restano, ${f.parent ? 'nella relazione principale' : 'senza relazione'}.`);
      }
      folderError('');
      const ids = F.family(folders, f.id);
      serial(async () => { await db.delFolders(ids, f.parent); await load(); foldersChanged(); });
    };
    const whoB = el('button', 'text who-of', personOf(f)?.name ?? 'Nessuno');
    whoB.type = 'button';
    whoB.setAttribute('aria-label', `Persona di ${f.name}: ${personOf(f)?.name ?? 'Nessuno'}`);
    whoB.onclick = () => assign(f);
    if (!f.parent) {
      const c = tint(el('button', 'swatch'), f.id);
      c.type = 'button';
      c.setAttribute('aria-label', `Colore di ${f.name}: ${C.nameOf(f.color)}`);
      c.onclick = () => openColors(f.id);
      li.append(c);
    }
    li.append(name, del, whoB);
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
const colors = $('colors');
function openColors(id) {
  const f = folders.find((x) => x.id === id), tops = folders.filter((x) => !x.parent), n = Math.max(C.SIZE, ...tops.map((x) => x.color + 1));
  $('colors-title').textContent = `Colore di ${f.name}`;
  $('colors-note').textContent = 'I colori con il punto sono già usati: se ne scegli uno, le due relazioni se lo scambiano.';
  $('color-list').replaceChildren(...Array.from({ length: n }, (_, c) => c).filter((c) => c < C.SIZE || tops.some((x) => x.color === c)).map((c) => {
    const b = el('button', 'swatch'), other = tops.find((x) => x.color === c && x.id !== id);
    b.type = 'button';
    b.style.setProperty('--c', C.css(c));
    b.setAttribute('aria-pressed', c === f.color);
    b.setAttribute('aria-label', C.nameOf(c) + (other ? `, usato da ${other.name}` : ''));
    if (other) b.classList.add('taken');
    b.onclick = () => {
      colors.close();
      serial(async () => { await putFolders(C.pick(folders, id, c)); foldersChanged(); });
      if (other) toast(`Colore scambiato con ${other.name}`);
    };
    return b;
  }));
  colors.showModal();
}
$('close-colors').onclick = () => colors.close();
colors.onclick = (e) => { if (e.target === colors) colors.close(); };
const saveFolder = (f, select) => serial(async () => {
  await db.putFolder(f);
  folders = [...folders.filter((x) => x.id !== f.id), f];
  await colorFolders();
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
  const f = { id: crypto.randomUUID(), name, parent, person: newPerson?.id ?? null };
  setNewPerson(null);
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
  showImages(found.map((i) => i.full), Math.max(0, found.indexOf(all[index])), found.map((i) => i.id));
}
let viewed = null; // gli id, se sono immagini di un todo: quelle si modificano
function showImages(blobs, index, ids = null) {
  if (!blobs.length || viewer.open) return;
  urls = blobs.map((b) => URL.createObjectURL(b));
  $('slides').replaceChildren(...urls.map((u, n) => {
    const i = el('img');
    i.src = u;
    i.alt = `Immagine ${n + 1} di ${urls.length}`;
    return i;
  }));
  viewed = ids;
  $('edit-viewer').hidden = !isNative || !ids;
  viewer.showModal();
  $('slides').children[index].scrollIntoView();
}
viewer.onclose = () => { $('slides').replaceChildren(); urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; };
$('close-viewer').onclick = () => viewer.close();
$('edit-viewer').onclick = async () => {
  const box = $('slides'), id = viewed[Math.round(box.scrollLeft / box.clientWidth)], f = files.find((x) => x.id === id);
  viewer.close();
  const i = fresh.find((x) => x.id === id) ?? await db.image(id);
  if (i) await editOut({ name: f?.name ?? i.name ?? 'Immagine.webp', type: i.full.type, file: f ?? { id, shot: true, name: i.name ?? 'Immagine.webp', type: i.full.type } }, EDITORS.img);
};

// I comandi per scegliere un momento: rotelle, data, ora e ripetizione. Uno per la scadenza e uno, con gli stessi
// elementi e "n-" davanti agli id, per "Inviami una notifica". Il numero 0 ("–") della rotella vuol dire che non si usa.
function whenPicker(pre, hintOf) {
  const g = (id) => $(pre + id), DAYS = 2, names = (k) => M.UNITS.map((u) => u[k]);
  let used = false;
  const num = wheel(g('w-num'), ['–', ...Array.from({ length: 60 }, (_, i) => i + 1)], onWheel), unit = wheel(g('w-unit'), names(1), onWheel);
  const typed = () => M.parseDue(g('f-date').value, g('f-time').value);
  function onWheel() {
    unit.relabel(names(num.value === 1 ? 0 : 1));
    fill(num.value ? M.dueIn(num.value, unit.value) : used ? null : typed());
    used = num.value > 0;
  }
  function resetWheels() {
    used = false;
    num.set(0);
    unit.set(DAYS);
    unit.relabel(names(1));
  }
  function fill(ms) {
    g('f-date').value = ms ? M.toDateInput(ms) : '';
    g('f-time').value = ms ? M.toTimeInput(ms) : '';
    hint();
  }
  const set = (ms) => { resetWheels(); fill(ms); };
  // Con le rotelle conta da adesso, cioè da quando si salva.
  const read = () => (num.value ? M.dueIn(num.value, unit.value) : typed());
  const hint = () => { const at = read(); g('clear-due').hidden = at == null; g('hint').textContent = hintOf(at); };
  // Ripeti: le frequenze comuni, oppure "Ogni n unità".
  g('f-rep-unit').replaceChildren(...[2, 3, 4, 5].map((u) => new Option(M.UNITS[u][1], u)));
  const custom = () => { g('rep-custom').hidden = g('f-repeat').value !== 'x'; };
  function setRepeat(r) {
    g('f-repeat').value = !r ? '' : r.n === 1 ? `1-${r.unit}` : 'x';
    g('f-rep-n').value = r?.n ?? 2;
    g('f-rep-unit').value = r?.unit ?? 3;
    custom();
  }
  function readRepeat() {
    const v = g('f-repeat').value;
    if (!v) return null;
    const [n, u] = v === 'x' ? [Math.min(999, Math.max(1, Math.round(+g('f-rep-n').value) || 1)), +g('f-rep-unit').value] : v.split('-').map(Number);
    return { n, unit: u };
  }
  g('f-date').oninput = g('f-time').oninput = () => { resetWheels(); hint(); };
  g('clear-due').onclick = () => { set(null); setRepeat(null); };
  g('f-repeat').onchange = () => {
    custom();
    const r = readRepeat();
    // Una ricorrenza parte da una data: se manca, propongo la prima volta.
    if (r && read() == null) fill(M.dueIn(r.n, r.unit));
  };
  return { set, fill, read, setRepeat, readRepeat, resetWheels };
}
const late = 'Quest’ora è già passata: non arriverà nessun avviso.', onlyOpen = isNative ? '.' : ', solo se l’app è aperta. Con l’app Android arriva sempre.';
const due_ = whenPicker('', (at) => (at == null ? '' : at <= Date.now() ? late : `Avviso ${M.fmtDue(at)}${onlyOpen}`));
const { set: setDue, fill: fillDue, read: readDue, setRepeat, readRepeat, resetWheels } = due_;
{
  const c = $('due-set').cloneNode(true);
  for (const n of [c, ...c.querySelectorAll('[id]')]) n.id = `n-${n.id}`;
  c.querySelector('legend').textContent = 'Quando avvisarti';
  c.querySelector('#n-clear-due').textContent = 'Azzera';
  $('nudge-box').append(c);
}
const nudge_ = whenPicker('n-', (at) => (at == null ? 'Scegli quando. Non cambia la scadenza.' : at <= Date.now() ? late : `Notifica ${M.fmtDue(at)}${onlyOpen}`));
let nudgeShown = null; // come si vedeva aprendo la scheda: se non cambia, resta quella di prima
function setNudge(t) {
  const at = t && M.nextNudge({ ...t, done: false, proposed: false, nudge: t.nudge && { ...t.nudge, snooze: null } }), on = at != null;
  nudgeShown = on ? { at, repeat: t.nudge.repeat } : null;
  $('f-nudge').checked = on;
  $('nudge-box').hidden = !on;
  nudge_.set(at);
  nudge_.setRepeat(on ? t.nudge.repeat : null);
}
$('f-nudge').onchange = () => {
  $('nudge-box').hidden = !$('f-nudge').checked;
  if (!$('f-nudge').checked) return;
  nudge_.set(nudge_.read()); // una rotella nascosta non può scorrere
  $('nudge-box').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
};
// null = nessuno, { error } se manca il momento, altrimenti il promemoria da salvare.
function readNudge(cur) {
  if (!$('f-nudge').checked) return null;
  const repeat = nudge_.readRepeat(), at = nudge_.read(), was = nudgeShown;
  const same = (a, b) => (a?.n ?? 0) === (b?.n ?? 0) && a?.unit === b?.unit;
  // I campi arrivano al minuto.
  if (cur?.nudge && was && at != null && Math.floor(at / M.MIN) === Math.floor(was.at / M.MIN) && same(repeat, was.repeat)) return cur.nudge;
  if (at == null) return { error: 'Scegli quando inviarti la notifica, oppure spegni "Inviami una notifica".' };
  if (at <= Date.now() && !repeat) return { error: 'L’ora della notifica è già passata. Scegline una futura.' };
  return { at, repeat, snooze: null, notified: at <= Date.now() ? Date.now() : null };
}
$('add').onclick = () => {
  if (view === 'dossier' && area === 'people' && !inside) return openPerson();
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
$('form').onsubmit = (e) => { e.preventDefault(); saveSheet(); };
// Come la spunta nell'elenco, ma prima tiene le modifiche fatte nella scheda.
$('finish').onclick = () => saveSheet(true);
async function saveSheet(finish) {
  commitStep(); // anche se si preme Salva senza "Aggiungi"
  if (stepKind) return; // manca il nuovo obiettivo
  const title = $('f-title').value.trim();
  if (!title) { $('f-title').focus(); return; }
  if (busy) return;
  busy = true;
  try {
    if (queueOf.busy) sheetError('Salvo appena finiscono di arrivare i file…');
    await adding;
    sheetError('');
    const rep = readRepeat(), due = readDue() ?? (rep ? M.dueIn(rep.n, rep.unit) : null), pinned = $('f-pin').checked, folder = $('f-folder').value || null;
    const extra = fresh.filter((i) => shots.includes(i.id)), images = [...shots];
    // Rileggo lo stato attuale: nel frattempo una notifica può averlo cambiato.
    const now_ = () => editing && (byId(editing.id) ?? editing), read = readNudge(now_()), nudge = finish && read?.error ? now_().nudge ?? null : read; // un promemoria scaduto non impedisce di concludere
    if (nudge?.error) { sheetError(nudge.error); return void $('nudge-box').scrollIntoView({ block: 'center' }); }
    if (!finish && (pinned || due > Date.now() || nudge)) await ensurePermission();
    const cur = now_();
    const moved = cur && cur.due !== due;
    const same = cur?.repeat && !moved && rep && rep.n === cur.repeat.n && rep.unit === cur.repeat.unit;
    const repeat = same ? cur.repeat : rep && { ...rep, from: due };
    const t = cur
      ? { ...(cur.proposed ? confirmed(cur) : cur), title, due, repeat, pinned, nudge, images, steps, folder, ...(moved && { snooze: null, notified: null }) }
      : { ...M.newTodo({ title, due, pinned }), repeat, nudge, images, folder };
    const last = !finish ? t : t.done ? { ...t, done: false, doneAt: null } : M.applyAction(t, 'done');
    const added = freshFiles.filter((n) => atts.some((f) => f.id === n.meta.id));
    const metas = [...added.map((n) => ({ ...left(n.meta, t), todo: t.id })),
      ...extra.map((i) => ({ ...left(A.ofImage(i, Date.now(), i.name), t), todo: t.id })),
      ...attached(t).filter((f) => !(f.shot ? images.includes(f.id) : atts.some((x) => x.id === f.id))).map((f) => ({ ...left(f, t), todo: null }))];
    if (await save(last, extra.map(({ id, full, thumb }) => ({ id, full, thumb })), metas, added.map((n) => ({ id: n.meta.id, blob: n.blob })))) {
      sheet.close();
      if (finish) toast(t.done ? 'Riaperto' : doneText(last), () => save(t));
    } else sheetError('Non salvato: forse lo spazio sul telefono è finito. Togli un allegato e riprova.');
  } finally { busy = false; }
}
sheet.onclose = () => { fresh = []; freshFiles = []; };
$('delete').onclick = () => {
  const t = byId(editing.id) ?? editing;
  sheet.close();
  const a = arrivals.find((x) => x.id === t.id);
  if (a) return discard([a]);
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
    if (action === 'done') toast(doneText(next), () => save(t));
    if (action === 'snooze' || action === 'later') toast('Te lo ricordo tra 10 minuti');
  } else {
    // Android toglie la notifica quando la tocchi: se è fissata va rimessa.
    await native.reconcile(todos);
    filter = null;
    setView('todo');
    render();
    document.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'center' });
  }
});

// Le finestre sono nella pagina nell'ordine in cui si sovrappongono.
// Nell'HTML ogni finestra viene dopo quelle da cui si apre.
const topDialog = () => [...document.querySelectorAll('dialog[open]')].at(-1);
async function start() {
  await db.cleanImages().catch(console.warn);
  await db.cleanFiles().catch(console.warn);
  if (isNative) A.cleanCache().catch(console.warn);
  await takeInbox().catch(console.warn);
  await load();
  embedSoon(8000); // quelli rimasti in attesa
  if (isNative) await readApk();
  await takeArrivals();
  await sendRules().catch(console.warn);
  render();
  lostJobs();
  sayUpdated();
  navigator.storage?.persist?.();
  if (isNative) {
    Update.ready({ build: __BUILD__ }).catch(console.warn);
    await native.init(onAction);
    N.reader.addListener('change', () => serial(async () => { await takeArrivals(); render(); }));
    // Android può chiudere quest'app mentre si modifica un file: la risposta dell'editor arriva alla riapertura.
    App.addListener('appRestoredResult', async (x) => {
      const k = { PdfEdit: EDITORS.pdf, ImgEdit: EDITORS.img }[x.pluginId];
      if (!k || !x.success || !x.data) return;
      try {
        await queue;
        const f = files.find((y) => y.id === x.data.id), r = await k.app.opened(x.data, f?.name), more = k === EDITORS.img && r.file && !(f && (f.shot ? /^image\//.test(r.file.type) : IMG.sameType(r.file.type, f.type)));
        if (f?.shot && !more) { if (r.file) await shotDone(f.id, r.file); } else if (f && !more) await outDone(f, r, k); else await keepPages([...(r.file ? [r.file] : []), ...(r.extracted ?? [])], f ?? null, 'Aggiunto'); // meglio una copia in più che perdere il lavoro
      } catch (e) { console.warn(e); toast(k.lost); }
    });
    App.addListener('resume', () => { if (sea.open && D.available) D.refresh(); outside = false; reload(); checkUpdate(); });
    App.addListener('pause', () => { if (!outside && !topDialog() && !queueOf.busy) applyUpdate().catch(console.warn); });
    App.addListener('backButton', () =>
      (topDialog() ? topDialog().close() : marks ? $('m-end').click() : view === 'dossier' && inside && part === 'file' && cwd ? dirUp() : view === 'dossier' && inside ? $('d-back').click() : view !== 'todo' ? setView('todo') : App.minimizeApp()));
  } else {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reload(); });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', reload);
      // Nuova versione scaricata: la mostro subito, se non si sta scrivendo.
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.addEventListener('controllerchange', () => { if (!topDialog() && !queueOf.busy) location.reload(); });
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
// A parte: se l'avvio non riesce, un aggiornamento può rimediare.
if (isNative) setTimeout(checkUpdate, 3000);
