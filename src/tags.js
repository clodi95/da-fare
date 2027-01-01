// Tag dei file. Le copie nell'app li tengono nei loro dati (file.tags); per gli originali sul telefono e su Seafile,
// che non vengono mai toccati, c'è questo elenco: libreria + percorso -> { t: tag, n: nome, s: dimensione, m: data }.
import { free } from './colors.js';
import { plain } from './search.js';
const KEY = 'tag-originali', DAY = 86400000;
const order = (a, b) => a.localeCompare(b, 'it', { numeric: true, sensitivity: 'base' });
export const MAX = 20;
export const name = (s) => (typeof s === 'string' ? [...s.replace(/["\s,]+/g, ' ').trim().replace(/^#+\s*/, '')].slice(0, 40).join('').trim() : '');
// Senza doppioni: "Fatture" e "fatture" sono lo stesso tag.
export function clean(list) {
  const out = new Map();
  for (const t of Array.isArray(list) ? list : []) { const n = name(t); if (n && !out.has(plain(n))) out.set(plain(n), n); }
  return [...out.values()].slice(0, MAX).sort(order);
}
export const has = (list, tag) => (list ?? []).some((t) => plain(t) === plain(tag));
export const edit = (list, add, del) => clean([...(list ?? []).filter((t) => !has(del, t)), ...add]);
// Tutti i tag in uso, ognuno scritto in un modo solo.
export const union = (lists) => { const all = new Map(); for (const l of lists) for (const t of l ?? []) if (!all.has(plain(t))) all.set(plain(t), t); return [...all.values()].sort(order); };
// Con un tag prima, in ordine di tag; a parità decide next.
export const byTag = (of, next) => (a, b) => { const x = of(a) ?? [], y = of(b) ?? []; return !x.length - !y.length || order(x.join(', '), y.join(', ')) || next(a, b); };

// i: cosa c'è dentro il file (opzione avanzata, vedi embed.js): { w: tag già scritti, d: da scrivere, x: perché non si può }
export const inside = (i) => { const w = clean(i?.w), o = { ...(w.length && { w }), ...(i?.d === true && { d: true }), ...(typeof i?.x === 'string' && { x: i.x.slice(0, 20) }) }; return Object.keys(o).length ? o : null; };
const entry = (e) => { const t = clean(e?.t), i = inside(e?.i); return t.length || i ? { t, ...(i && { i }), n: typeof e.n === 'string' ? e.n.slice(0, 300) : '', s: Number(e.s) || 0, m: Number(e.m) || 0, ...(Number(e.gone) && { gone: Number(e.gone) }) } : null; };
const tidy = (o) => new Map(Object.entries(o && typeof o === 'object' && !Array.isArray(o) ? o : {}).map(([k, e]) => [k, entry(e)]).filter(([k, e]) => e && k.includes('/') && k.length < 4200));
let map = null;
const load = () => {
  if (map) return map;
  let o = null;
  try { o = JSON.parse(localStorage.getItem(KEY)); } catch { /* rovinato: si riparte da zero */ }
  // Un originale eliminato si può ripristinare dal cestino: il suo tag resta per un po'.
  return (map = new Map([...tidy(o)].filter(([, e]) => !e.gone || Date.now() - e.gone < 40 * DAY)));
};
const save = () => localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(load())));
export const dump = () => Object.fromEntries(load());
export const read = (o) => Object.fromEntries(tidy(o));
export const merge = (o) => { for (const [k, e] of tidy(o)) load().set(k, e); save(); };
export const of = (key) => { const e = load().get(key); return e && !e.gone ? e.t : []; };
export const insideOf = (key) => load().get(key)?.i ?? null;
export function setInside(key, i) { const e = load().get(key); if (!e) return; const v = inside(i); if (v) e.i = v; else delete e.i; if (!e.t.length && !e.i) load().delete(key); save(); }
// Gli originali con dentro tag diversi da quelli di ora: [chiave, tag, i]
export const behind = () => [...load()].filter(([, e]) => !e.gone && !alike(e.t, e.i?.w)).map(([k, e]) => [k, e.t, e.i ?? {}]);
export const alike = (a, b) => (a ?? []).join('\n') === (b ?? []).join('\n');
export const lists = () => [...load().values()].filter((e) => !e.gone).map((e) => e.t);
export const empty = () => !load().size;
// list: [{ key, name, size, time, tags }], scritti una volta sola.
export function set(list) {
  for (const x of list) {
    const t = clean(x.tags), i = load().get(x.key)?.i;
    if (t.length || i) load().set(x.key, { t, ...(i && { i }), n: x.name, s: x.size || 0, m: x.time || 0 }); else load().delete(x.key);
  }
  save();
}
export function move(from, to, copy) {
  const e = load().get(from);
  if (from === to) return;
  if (!e) { // un file senza tag non eredita quelli di uno eliminato con lo stesso nome
    if (load().get(to)?.gone) { load().delete(to); save(); }
    return;
  }
  load().set(to, { t: e.t, ...(e.i && { i: e.i }), n: to.slice(to.lastIndexOf('/') + 1), s: e.s, m: e.m });
  if (!copy) load().delete(from);
  save();
}
export function gone(key, is) {
  const e = load().get(key);
  if (!e || !e.gone === !is) return;
  if (is) e.gone = Date.now(); else delete e.gone;
  save();
}
/* Un colore per ogni tag (un numero della tavolozza, vedi colors.js), dato alla prima comparsa e uguale ovunque. */
const TINTS = 'tag-colori', okColor = (c) => Number.isInteger(c) && c >= 0 && c < 1e6;
export const readColors = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' && !Array.isArray(o) ? o : {}).filter(([k, c]) => k && k.length <= 80 && okColor(c)));
let tints = null;
export const colors = () => {
  if (!tints) { let o = null; try { o = JSON.parse(localStorage.getItem(TINTS)); } catch { /* rovinato: colori nuovi */ } tints = new Map(Object.entries(readColors(o))); }
  return Object.fromEntries(tints);
};
const saveColors = () => localStorage.setItem(TINTS, JSON.stringify(Object.fromEntries(tints)));
export function mergeColors(o) { colors(); for (const [k, c] of Object.entries(readColors(o))) tints.set(k, c); saveColors(); }
export function paint(tag, c) { colors(); tints.set(plain(tag), c); saveColors(); }
// inUse: i tag ancora usati; i colori degli altri tornano liberi.
export function colorOf(tag, inUse) {
  if (!tints) colors();
  const k = plain(tag);
  if (!tints.has(k)) paint(tag, free(new Set(inUse().map((t) => tints.get(plain(t))))));
  return tints.get(k);
}
// Per ritrovare gli originali spostati fuori dall'app, come si fa con le copie (vedi look in origin.js).
export const asFiles = (not) => [...load()].filter(([k, e]) => !e.gone && e.s > 0 && !not(k)).map(([k, e]) => { const cut = k.indexOf('/'); return { id: `tag ${k}`, key: k, name: e.n, size: e.s, src: { repo: k.slice(0, cut), path: k.slice(cut), size: e.s, time: e.m || null } }; });
// Il candidato giusto: uno solo con lo stesso nome, o uno solo con la stessa data.
export function match(f, list) {
  for (const ok of [(c) => c.path.endsWith(`/${f.name}`), (c) => f.src.time && c.time === f.src.time]) { const l = list.filter(ok); if (l.length) return l.length === 1 ? l[0] : null; }
  return null;
}
