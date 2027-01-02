// Indice dei nomi dei file su Seafile e Nextcloud, tenuto in un database a parte sul dispositivo (fuori dalla copia dei dati).
// Ogni cartella ha un id che cambia quando cambia qualcosa al suo interno: si rileggono solo quelle.
import * as S from './cloud.js';
import { build } from './search.js';

const NAME = 'seafile-indice', AT_ONCE = 15000, EMPTY = /^0*$/;
let opening = null, libs = new Map(), loaded = null, running = null, turn = 0, listener = () => {};
export const state = { busy: '', count: 0, at: 0, error: null, locked: 0 };
export const all = () => [...libs.values()];
export const onChange = (f) => { listener = f; };
const tell = (o) => { Object.assign(state, o); listener(); };

const open = () => (opening ??= new Promise((ok, no) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => { for (const s of ['dirs', 'built']) r.result.createObjectStore(s, { keyPath: 'id' }); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
}));
async function run(mode, names, fn) {
  const t = (await open()).transaction(names, mode);
  const r = fn(...names.map((n) => t.objectStore(n)));
  return new Promise((ok, no) => { t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error); });
}
const who = (repo) => { const a = S.account(repo); return a && `${a.server} ${a.user ?? ''}`; };

export const load = () => (loaded ??= (async () => {
  const mark = turn, list = await run('readonly', ['built'], (b) => b.getAll());
  if (mark !== turn) return;
  const ok = list.filter((l) => l.who === who(l.id)), no = list.filter((l) => !ok.includes(l));
  if (no.length) await run('readwrite', ['dirs', 'built'], (d, b) => { for (const { id } of no) { d.delete(id); b.delete(id); } });
  libs = new Map(ok.map((l) => [l.id, l]));
  tell({});
})().catch((e) => { console.warn(e); loaded = null; }));

// Via quello che riguarda un servizio scollegato.
export async function clear(service) {
  turn++;
  const ids = [...libs.keys()].filter((id) => S.serviceOf(id) === service);
  libs = new Map([...libs].filter(([id]) => !ids.includes(id)));
  loaded = running = null;
  tell({ busy: '', count: 0, at: 0, error: null, locked: 0 });
  // Anche una lettura rimasta a metà, che tra gli indici finiti non c'è.
  await run('readwrite', ['dirs', 'built'], (d, b) => { for (const s of [d, b]) s.openKeyCursor().onsuccess = ({ target: { result: c } }) => { if (!c) return; if (S.serviceOf(c.key) === service) s.delete(c.key); c.continue(); }; }).catch(console.warn);
}

// repos: l'elenco appena ricevuto. Le librerie cifrate restano fuori: i loro nomi non vanno salvati in chiaro.
export const sync = (repos) => (running ??= update(repos, turn).finally(() => { running = null; }));
async function update(repos, mark) {
  const live = () => mark === turn;
  await load();
  if (!live()) return;
  const list = repos.filter((r) => !r.encrypted), ids = new Set(list.map((r) => r.id));
  const old = [...libs.keys()].filter((id) => !ids.has(id) && !repos.failed?.some((x) => x.service === S.serviceOf(id)));
  const down = new Set();
  let error = repos.failed?.[0]?.error ?? null;
  try {
    if (old.length) {
      for (const id of old) libs.delete(id);
      await run('readwrite', ['dirs', 'built'], (d, b) => { for (const id of old) { d.delete(id); b.delete(id); } });
    }
    for (const r of list) {
      if (!live()) return;
      if (down.has(S.serviceOf(r.id))) continue; // non risponde più: inutile insistere
      const had = libs.get(r.id);
      if (had && r.head && had.head === r.head && had.name === r.name) continue;
      tell({ busy: r.name, count: 0, locked: repos.length - list.length });
      try {
        const dirs = await read(r, live);
        if (!live()) return;
        const b = { ...build(r.id, r.name, dirs), head: r.head, who: who(r.id) };
        await run('readwrite', ['dirs', 'built'], (d, s) => { d.put({ id: r.id, dirs }); s.put(b); });
        if (!live()) return clear(S.serviceOf(r.id));
        libs.set(r.id, b);
      } catch (e) {
        console.warn(e);
        error = e;
        if (e.code === 'net' || e.code === 'login') down.add(S.serviceOf(r.id));
      }
    }
  } catch (e) { console.warn(e); error = e; }
  if (live()) tell({ busy: '', count: 0, at: error ? state.at : Date.now(), error, locked: repos.length - list.length });
}

const fresh = (p, id) => ({ p, id, n: [], s: [], m: [], d: {} });
function add(dir, x) {
  dir.n.push(x.name);
  dir.s.push(x.dir ? -1 : x.size);
  dir.m.push(x.time);
  if (x.dir) dir.d[x.name] = x.id;
}
async function read(repo, live) {
  const { files, root } = await S.about(repo.id);
  const known = new Map((await run('readonly', ['dirs'], (d) => d.get(repo.id)))?.dirs.map((d) => [d.p, d]));
  if (!known.size && files <= AT_ONCE) {
    try {
      const map = new Map([['/', fresh('/', root)]]), items = await S.tree(repo.id);
      for (const x of items) if (x.dir) map.set(`${x.parent}${x.name}/`, fresh(`${x.parent}${x.name}/`, x.id));
      for (const x of items) if (map.has(x.parent)) add(map.get(x.parent), x);
      return [...map.values()];
    } catch (e) { if (e.code === 'login' || !live()) throw e; console.warn(e); } // troppo grande per una sola risposta: cartella per cartella
  }
  const done = new Map(), queue = [['/', root]];
  let count = 0, saved = Date.now(), working = 0, saving = null;
  const take = (dir) => {
    done.set(dir.p, dir);
    count += dir.n.length;
    for (const [name, id] of Object.entries(dir.d)) queue.push([`${dir.p}${name}/`, id]);
  };
  const work = async () => {
    while (live()) {
      const next = queue.pop();
      if (!next) { if (!working) return; await new Promise((r) => setTimeout(r, 20)); continue; }
      const [p, id] = next, had = known.get(p);
      if (id && EMPTY.test(id)) take(fresh(p, id));
      else if (id && had?.id === id) take(had);
      else {
        working++;
        try {
          const dir = fresh(p, id);
          for (const x of await S.folder(repo.id, p).catch((e) => { if (p !== '/' && (e.code === 'gone' || e.code === 'denied')) return []; throw e; })) add(dir, x);
          take(dir);
        } finally { working--; }
        tell({ count });
        // Una libreria grande richiede minuti: quello che è già letto non si perde se l'app viene chiusa.
        if (Date.now() - saved > 20000 && !saving) {
          const part = new Map([...known, ...done]);
          saving = run('readwrite', ['dirs'], (d) => d.put({ id: repo.id, dirs: [...part.values()] })).catch(console.warn).finally(() => { saved = Date.now(); saving = null; });
        }
      }
    }
  };
  // Al primo errore si fermano tutte, così non continuano a chiedere a un server che non risponde.
  const stop = (e) => { queue.length = 0; throw e; };
  const ends = await Promise.allSettled(Array.from({ length: 6 }, () => work().catch(stop)));
  await saving;
  const bad = ends.find((x) => x.status === 'rejected');
  if (bad) {
    if (done.size) await run('readwrite', ['dirs'], (d) => d.put({ id: repo.id, dirs: [...new Map([...known, ...done]).values()] }));
    throw bad.reason;
  }
  return [...done.values()];
}
