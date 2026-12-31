// I file del telefono, elencati da Android (DeviceFilesPlugin, dall'APK 1.15) dopo che l'utente dà l'accesso.
// Nel browser e con gli APK precedenti resta il selettore di sistema.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { build } from './search.js';
import { typeOf } from './seafile.js';

export const ID = 'telefono', NAME = 'Telefono';
export const available = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('DeviceFiles');
const plugin = available ? registerPlugin('DeviceFiles') : null;
export const state = { granted: false, ready: false, error: false };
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

export const refresh = () => (running ??= (async () => {
  try {
    state.granted = (await plugin.state()).granted;
    if (!state.granted) { lib = token = null; recent = []; folders = new Map(); ids = new Map(); state.ready = false; return listener(); }
    listener();
    if (!lib) { // subito gli ultimi file, poi tutto il resto
      const r = await plugin.list({ limit: 60 });
      root = r.root;
      const list = parse(r.files, root);
      ids = new Map(list.map((f) => [f.path, f.id]));
      remember(list);
      listener();
    }
    const r = await plugin.list({ known: token });
    if (!r.same) {
      root = r.root;
      const list = parse(r.files, root);
      ids = new Map(list.map((f) => [f.path, f.id]));
      folders = group(list);
      lib = { ...build(ID, NAME, [...folders.values()]), head: `${r.token}${list.length}` };
      remember(list);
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
