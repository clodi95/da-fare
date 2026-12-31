// I file del telefono, elencati da Android (DeviceFilesPlugin, dall'APK 1.15) dopo che l'utente dà l'accesso.
// Nel browser e con gli APK precedenti resta il selettore di sistema.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { build } from './search.js';
import { typeOf } from './seafile.js';

export const ID = 'telefono', NAME = 'Telefono';
export const available = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('DeviceFiles');
const plugin = available ? registerPlugin('DeviceFiles') : null;
export const state = { granted: false, ready: false, error: false, edit: false, trash: false }; // edit: dall'APK 1.17
let all = [];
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
const remember = (list) => { recent = list.slice(0, 60).map(item); };

let version = 0, edits = 0;
function index(list) {
  all = list;
  ids = new Map(list.map((f) => [f.path, f.id]));
  folders = group(list);
  lib = { ...build(ID, NAME, [...folders.values()]), head: ++version };
  remember(list);
}
// Dopo una modifica fatta da qui l'elenco si corregge subito, senza rileggere il telefono.
function patch(change) {
  index(change(all));
  edits++;
  token = null;
  listener();
}
const inDir = (path, name) => path.slice(0, path.lastIndexOf('/') + 1) + name;
export async function rename(path, name) {
  const to = inDir(path, name);
  await plugin.rename({ from: absolute(path, root), to: absolute(to, root) });
  patch((l) => l.map((f) => (f.path === path ? { ...f, path: to } : f)));
  return name;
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

export const refresh = () => (running ??= (async () => {
  try {
    const s = await plugin.state();
    Object.assign(state, { granted: s.granted, edit: !!s.edit, trash: !!s.trash });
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
    do { n = edits; r = await plugin.list({ known: token }); } while (n !== edits); // un elenco letto prima di una modifica è già vecchio
    if (!r.same) {
      root = r.root;
      index(parse(r.files, root));
      token = r.token ?? null;
    }
    state.ready = true;
    state.error = false;
  } catch (e) { console.warn(e); state.error = true; }
  listener();
})().finally(() => { running = null; }));
export const ask = () => plugin.ask();

const byName = (a, b) => a.name.localeCompare(b.name, 'it', { numeric: true, sensitivity: 'base' });
export function folder(path) {
  const d = folders.get(path);
  return d ? d.n.map((name, i) => ({ name, dir: d.s[i] < 0, size: Math.max(0, d.s[i]), time: d.m[i] })).sort((a, b) => b.dir - a.dir || byName(a, b)) : [];
}

const open = async (path, signal) => {
  const r = await fetch(Capacitor.convertFileSrc(absolute(path, root).split('/').map(encodeURIComponent).join('/')), { signal });
  if (!r.ok) throw Object.assign(new Error('file'), { code: 'device' });
  return r;
};
const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1);
export const read = async (path) => new File([await (await open(path)).blob()], nameOf(path), { type: typeOf(path) });
export const source = (x) => ({
  key: `${ID}${x.path} ${x.time}`, name: x.name, size: x.size, all: async () => (await open(x.path)).blob(),
  // Di un testo lungo si legge solo l'inizio.
  head: async (n) => {
    const stop = new AbortController(), reader = (await open(x.path, stop.signal)).body.getReader(), parts = [];
    let got = 0;
    while (got < n) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; }
    stop.abort();
    return new Blob(parts).slice(0, n);
  },
});
export async function thumb(path) {
  const id = ids.get(path);
  if (id === undefined) return null;
  const { data } = await plugin.thumb({ id, path: absolute(path, root) });
  return data ? `data:image/jpeg;base64,${data}` : null;
}
