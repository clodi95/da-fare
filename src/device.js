// I file del telefono, elencati da Android (DeviceFilesPlugin, dall'APK 1.15) dopo che l'utente dà l'accesso.
// Nel browser e con gli APK precedenti resta il selettore di sistema.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { build } from './search.js';
import { typeOf } from './seafile.js';

export const ID = 'telefono', NAME = 'Telefono';
export const available = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('DeviceFiles');
const plugin = available ? registerPlugin('DeviceFiles') : null;
export const state = { granted: false, ready: false, error: false, edit: false, trash: false, move: false, write: false, sync: false, hidden: false, looking: false }; // hidden: dall'APK 1.24; // edit: dall'APK 1.17, move: dall'1.19
let all = [];
let secret = false; // si mostrano anche i file nascosti
export const isHidden = (path) => path.includes('/.');
let lib = null, folders = new Map(), ids = new Map(), recent = [], root = '', token = null, running = null, listener = () => {};
export const onChange = (f) => { listener = f; };
export const libs = () => (lib ? [lib] : []);
export const latest = () => recent;

// Righe "id \t byte \t secondi \t percorso". La memoria principale diventa "/", le schede SD una cartella a parte.
export function parse(text, root) {
  const out = [];
  for (const line of text.split('\n')) {
    const [id, size, time, full] = line.split('\t');
    if (!full) continue;
    const path = full.startsWith(`${root}/`) ? full.slice(root.length) : full.startsWith('/storage/') ? `/Scheda SD ${full.slice(9)}` : null;
    if (path) out.push({ id: +id, size: +size, time: +time, path });
  }
  return out;
}
export const absolute = (path, root) => (path.startsWith('/Scheda SD ') ? `/storage/${path.slice(11)}` : root + path);
export function group(list) {
  const dirs = new Map([['/', { p: '/', n: [], s: [], m: [], d: {} }]]);
  const dir = (p) => {
    let d = dirs.get(p);
    if (!d) {
      dirs.set(p, d = { p, n: [], s: [], m: [], d: {} });
      const cut = p.lastIndexOf('/', p.length - 2) + 1;
      put(dir(p.slice(0, cut)), p.slice(cut, -1), -1, 0);
    }
    return d;
  };
  const put = (d, name, size, time) => { d.n.push(name); d.s.push(size); d.m.push(time); };
  for (const f of list) { const cut = f.path.lastIndexOf('/') + 1; put(dir(f.path.slice(0, cut)), f.path.slice(cut), f.size, f.time); }
  return dirs;
}
const item = (f) => { const cut = f.path.lastIndexOf('/') + 1; return { lib: ID, library: NAME, path: f.path, folder: f.path.slice(0, cut), name: f.path.slice(cut), dir: false, size: f.size, time: f.time }; };
const remember = (list) => { recent = list.filter((f) => !isHidden(f.path)).slice(0, 60).map(item); }; // tra i recenti niente cache e miniature

let version = 0, edits = 0;
function index(list) {
  if (!secret) list = list.filter((f) => !isHidden(f.path));
  all = list;
  ids = new Map(list.map((f) => [f.path, f.id]));
  folders = group(list);
  lib = { ...build(ID, NAME, [...folders.values()]), head: ++version };
  remember(list);
}
// Dopo una modifica fatta da qui l'elenco si corregge subito, senza rileggere il telefono.
let batching = null, dirty = false;
function patch(change) {
  edits++;
  token = null;
  if (batching) { all = change(all); dirty = true; return; }
  index(change(all));
  listener();
}
// Tante modifiche insieme: l'elenco si ricostruisce una volta sola, alla fine.
export async function batch(fn) {
  let end;
  batching = new Promise((r) => { end = r; });
  try { await fn(); } finally {
    batching = null;
    end();
    if (dirty) { dirty = false; index(all); listener(); }
  }
}
// Durante un lavoro lungo: l'elenco si corregge con quello che è già successo.
export function flush() { if (batching && dirty) { dirty = false; index(all); listener(); } }
const inDir = (path, name) => path.slice(0, path.lastIndexOf('/') + 1) + name;
export async function rename(path, name) {
  const to = inDir(path, name);
  await plugin.rename({ from: absolute(path, root), to: absolute(to, root) });
  patch((l) => l.map((f) => (f.path === path ? { ...f, path: to } : f)));
  return name;
}

// Un contenuto nuovo nello stesso file, solo se è ancora quello letto (x: { size, time }). uri: la copia pronta nella cache. keep: resta la data.
export async function write(path, uri, x, keep) {
  const r = await plugin.write({ path: absolute(path, root), from: uri, size: x.size, time: x.time, keep: !!keep });
  patch((l) => l.map((f) => (f.path === path ? { ...f, size: r.size, time: r.time } : f)).sort((a, b) => b.time - a.time));
  return { size: r.size, time: r.time };
}

const BIN = 'cestino';
const saveBin = (l) => localStorage.setItem(BIN, JSON.stringify(l));
export function bin() { // i file eliminati da qui e ancora ripristinabili
  let l = [];
  try { l = JSON.parse(localStorage.getItem(BIN)) ?? []; } catch { /* vuoto */ }
  return l.filter((x) => x.until > Date.now());
}
export async function remove(path) {
  const f = all.find((x) => x.path === path), r = await plugin.trash({ path: absolute(path, root) });
  if (r.trashed) saveBin([{ ...(f ?? { id: -1, size: 0, time: 0 }), path, trashed: r.trashed, until: r.until }, ...bin()]);
  patch((l) => l.filter((x) => x.path !== path));
  return r.trashed ?? null;
}
export async function restore(trashed) {
  const f = bin().find((x) => x.trashed === trashed);
  if (!f) return;
  try { await plugin.rename({ from: trashed, to: absolute(f.path, root) }); } catch (e) {
    if (e.code === 'GONE') saveBin(bin().filter((x) => x.trashed !== trashed)); // già svuotato o ripristinato altrove
    throw e;
  }
  saveBin(bin().filter((x) => x.trashed !== trashed));
  patch((l) => [...l, { id: f.id, size: f.size, time: f.time, path: f.path }].sort((a, b) => b.time - a.time));
}

// Sposta (move) o copia in un'altra cartella. Risponde con il nome nuovo: se era già preso ne sceglie un altro.
const local = (full) => parse(`0\t0\t0\t${full}`, root)[0].path;
export async function transfer(path, dir, move) {
  const r = await plugin.transfer({ path: absolute(path, root), dir: absolute(dir, root), move }), to = local(r.path), old = all.find((f) => f.path === path) ?? { size: 0, time: 0 };
  patch((l) => (move ? l.map((f) => (f.path === path ? { ...f, path: to } : f)) : [{ ...old, id: -1, path: to }, ...l]));
  return nameOf(to);
}
const remote = (p) => p.catch((e) => { throw e.code === 'NET' ? Object.assign(new Error('net'), { code: 'net' }) : e; });
export const pathOf = (path) => absolute(path, root); // quello vero, per la parte nativa
export async function save(url, dir, { name, size, time }) {
  const to = local((await remote(plugin.save({ url, dir: absolute(dir, root), name, size }))).path);
  patch((l) => [{ id: -1, size, time: Math.floor(Date.now() / 1000), path: to }, ...l]);
  return nameOf(to);
}
export const send = async (path, url, dir) => (await remote(plugin.send({ path: absolute(path, root), url, dir }))).name;
// Le cartelle vuote non risultano dall'elenco dei file: si chiedono quando se ne apre una.
const empty = new Map();
export async function look(path) {
  if (!state.move) return;
  const { names } = await plugin.dirs({ path: absolute(path, root), hidden: secret }), had = (empty.get(path) ?? []).join('/');
  empty.set(path, names.filter((n) => path !== '/' || n !== 'Android'));
  if (empty.get(path).join('/') !== had) listener();
}
export async function mkdir(path, name) {
  await plugin.mkdir({ path: absolute(path + name, root) });
  empty.set(path, [...(empty.get(path) ?? []), name]);
  listener();
  return name;
}
// Tutto quello che c'è sotto una cartella, tranne i nascosti, con i percorsi relativi. code: DENIED, FAILED, CARD (scheda SD non inserita), gone.
export async function under(path) {
  const no = (code) => { throw Object.assign(new Error(code), { code }); }, names = async (p) => (await plugin.dirs({ path: absolute(p, root), hidden: false })).names;
  await refresh();
  if (!state.granted) no('DENIED');
  if (state.error || !state.ready || !state.move) no('FAILED');
  if (!mounted(path)) no('CARD');
  const up = path.slice(0, path.lastIndexOf('/', path.length - 2) + 1);
  if (path !== '/' && !(up === '/' && path.startsWith('/Scheda SD ')) && !(await names(up)).includes(path.slice(up.length, -1))) no('gone');
  const out = [], walk = async (p, rel) => {
    for (const [i, name] of (folders.get(p)?.n ?? []).entries()) { const d = folders.get(p); if (d.s[i] >= 0 && !name.startsWith('.')) out.push({ rel: rel + name, name, dir: false, size: d.s[i], time: d.m[i], id: null }); }
    for (const name of await names(p)) { if (p === '/' && name === 'Android') continue; out.push({ rel: rel + name, name, dir: true }); await walk(`${p}${name}/`, `${rel}${name}/`); }
  };
  await walk(path, '');
  return out;
}
// Dall'APK 1.28: un file nuovo da una copia pronta nella cache, e le cartelle da spostare o togliere (solo se vuote).
const needSync = () => { if (!state.sync) throw Object.assign(new Error('apk'), { code: 'APK' }); };
export async function create(dir, name, uri) {
  needSync();
  const r = await plugin.create({ dir: absolute(dir, root), name, from: uri }), path = local(r.path);
  patch((l) => [{ id: -1, size: r.size, time: r.time, path }, ...l]);
  return { name: nameOf(path), size: r.size, time: r.time };
}
export async function moveDir(from, to) {
  needSync();
  await plugin.moveDir({ from: absolute(from, root), to: absolute(to, root) });
  empty.clear();
  patch((l) => l.map((f) => (f.path.startsWith(from) ? { ...f, path: to + f.path.slice(from.length) } : f)));
}
export async function rmdir(path) {
  needSync();
  await plugin.rmdir({ path: absolute(path, root) });
  empty.clear();
  listener();
}
export const exists = (path) => path === '/' || folders.has(path) || (empty.get(path.slice(0, path.lastIndexOf('/', path.length - 2) + 1)) ?? []).includes(path.split('/').at(-2));
// Per condividere un originale senza copiarlo. Le schede SD restano fuori.
export const uri = (path) => (path.startsWith('/Scheda SD ') ? null : `file://${absolute(path, root).split('/').map(encodeURIComponent).join('/')}`);

// Un file dell'elenco, o null. card: la scheda SD su cui dovrebbe stare non è inserita.
export function find(path) {
  const cut = path.lastIndexOf('/') + 1, d = folders.get(path.slice(0, cut)), i = d ? d.n.indexOf(path.slice(cut)) : -1;
  return i < 0 || d.s[i] < 0 ? null : { name: d.n[i], dir: false, size: d.s[i], time: d.m[i] };
}
export const mounted = (path) => !path.startsWith('/Scheda SD ') || folders.has(`/${path.split('/')[1]}/`);

export const refresh = () => (running ??= (async () => {
  try {
    const s = await plugin.state();
    Object.assign(state, { granted: s.granted, edit: !!s.edit, trash: !!s.trash, move: !!s.move, hidden: !!s.hidden, write: !!s.write, sync: !!s.sync });
    if (!state.granted) { lib = token = null; recent = []; folders = new Map(); ids = new Map(); state.ready = false; return listener(); }
    listener();
    if (!lib) { // subito gli ultimi file, poi tutto il resto
      const r = await plugin.list({ limit: 60 });
      root = r.root;
      const list = parse(r.files, root);
      all = list;
      ids = new Map(list.map((f) => [f.path, f.id]));
      remember(list);
      listener();
    }
    let r, n;
    do { await batching; n = edits; r = await plugin.list({ known: token }); } while (n !== edits || batching); // un elenco letto prima di una modifica è già vecchio
    if (!r.same) {
      root = r.root;
      index([...parse(r.files, root), ...all.filter((f) => isHidden(f.path))].sort((a, b) => b.time - a.time));
      token = r.token ?? null;
    }
    if (secret && state.hidden) {
      state.ready = state.looking = true;
      listener();
      do { await batching; n = edits; r = await plugin.hidden(); } while (n !== edits || batching);
      if (secret) index([...all.filter((f) => !isHidden(f.path)), ...parse(r.files, root)].sort((a, b) => b.time - a.time));
    }
    state.ready = true;
    state.error = false;
  } catch (e) { console.warn(e); state.error = true; }
  state.looking = false;
  listener();
})().finally(() => { running = null; }));
export async function showHidden(on) {
  if (secret === on) return;
  secret = on;
  empty.clear();
  if (!available || !lib) return;
  if (!on) { index(all); return listener(); }
  await running;
  await refresh();
}
export const ask = () => plugin.ask();

const byName = (a, b) => a.name.localeCompare(b.name, 'it', { numeric: true, sensitivity: 'base' });
export function folder(path) {
  const d = folders.get(path), list = d ? d.n.map((name, i) => ({ name, dir: d.s[i] < 0, size: Math.max(0, d.s[i]), time: d.m[i] })) : [], had = new Set(list.map((x) => x.name));
  for (const name of empty.get(path) ?? []) if (!had.has(name)) list.push({ name, dir: true, size: 0, time: 0 });
  return list.sort((a, b) => b.dir - a.dir || byName(a, b));
}

const open = async (path, signal) => {
  const r = await fetch(Capacitor.convertFileSrc(absolute(path, root).split('/').map(encodeURIComponent).join('/')), { signal });
  if (!r.ok) throw Object.assign(new Error('file'), { code: 'device' });
  return r;
};
const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1);
export const read = async (path) => new File([await (await open(path)).blob()], nameOf(path), { type: typeOf(path) });
export const source = (x) => ({
  key: `${ID}${x.path} ${x.time}`, video: { play: async () => Capacitor.convertFileSrc(absolute(x.path, root).split('/').map(encodeURIComponent).join('/')) }, name: x.name, size: x.size, all: async () => (await open(x.path)).blob(),
  mini: async () => { const t = await thumb(x.path, 400); return t && (await fetch(t)).blob(); },
  // Di un testo lungo si legge solo l'inizio.
  head: async (n) => {
    const stop = new AbortController(), reader = (await open(x.path, stop.signal)).body.getReader(), parts = [];
    let got = 0;
    while (got < n) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; }
    stop.abort();
    return new Blob(parts).slice(0, n);
  },
});
export async function thumb(path, side) {
  const id = ids.get(path);
  if (id === undefined) return null;
  const { data } = await plugin.thumb({ id, path: absolute(path, root), ...(side && { side }) });
  return data ? `data:image/jpeg;base64,${data}` : null;
}
