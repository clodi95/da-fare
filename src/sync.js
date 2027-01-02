// Cartelle sincronizzate: una cartella di una relazione legata a una di Seafile o del telefono. Qui solo il confronto, senza rete.
// La cartella legata ha link = { repo, path, base, solo }. base dice com'erano i due lati l'ultima volta che coincidevano:
// percorso di là (relativo, le cartelle finiscono con /) -> { i: id qui, u: id della cartella qui, n: nome qui } e per i file anche { v: versione qui, s, t, h: dimensione, data e id di là, d: qui il contenuto è diverso e va bene così }.
// Una voce senza i è qualcosa che c'è solo di là, per scelta. solo: gli id di quello che resta solo qui, per scelta.
// Da questi tre stati (base, qui, di là) si capisce chi ha cambiato cosa. Niente cambia finché l'utente non lo dice.
import { compare } from './origin.js';
import { dirTree, dirsUnder } from './folders.js';

const cut = (r) => r.lastIndexOf('/', r.endsWith('/') ? r.length - 2 : r.length) + 1;
export const upOf = (r) => r.slice(0, cut(r)); // '' è la cartella legata
export const leafOf = (r) => r.slice(cut(r)).replace(/\/$/, '');
export const version = (f) => `${f.size} ${f.edited ?? 0}`;
const isDir = (r) => r.endsWith('/');
const was = (e) => ({ size: e.s, time: e.t, id: e.h });

// La cartella legata che contiene questa (o lei stessa).
export function rootOf(dirs, id) {
  for (let d = dirs.find((x) => x.id === id), n = 0; d && n < 200; d = dirs.find((x) => x.id === d.parent), n++) if (d.link) return d;
  return null;
}
// Quello che c'è qui: le cartelle dalla più esterna, e i file. files: quelli della relazione.
function here(root, dirs, files) {
  const ids = dirsUnder(dirs, root.id);
  return { dirs: dirTree(dirs, root.id), files: files.filter((f) => ids.has(f.dir)) };
}
export const whereIs = (base) => new Map(Object.entries(base).filter(([, e]) => e.i).map(([r, e]) => [e.i, r]));

// Da fare di là. Ogni voce ha key (cambia se cambia quello che c'è da fare), e in: la cartella eliminata di cui fa parte.
export function push(root, dirs, files) {
  const { base, solo } = root.link, now = here(root, dirs, files), at = whereIs(base), alone = new Set(solo), live = new Set(), make = [], shift = [], move = [], up = [], edit = [], out = [];
  for (const d of now.dirs) {
    if (alone.has(d.parent)) alone.add(d.id);
    live.add(d.id);
    if (alone.has(d.id)) continue;
    const r = at.get(d.id), e = base[r];
    if (!e) make.push({ k: 'mkdir', id: d.id, key: `mkdir ${d.id}` });
    else if (e.u !== d.parent || e.n !== d.name) shift.push({ k: 'mvdir', id: d.id, rel: r, key: `mvdir ${d.id} ${d.parent} ${d.name}` });
  }
  for (const f of now.files) {
    live.add(f.id);
    const r = at.get(f.id), e = base[r], still = alone.has(f.dir) || alone.has(f.id); // in una cartella che resta solo qui non si propone dove metterlo
    if (still && !e) continue;
    if (!e) { up.push({ k: 'up', id: f.id, size: f.size, key: `up ${f.id}` }); continue; }
    if (!still && (e.u !== f.dir || e.n !== f.name)) move.push({ k: 'mv', id: f.id, rel: r, key: `mv ${f.id} ${f.dir} ${f.name}` });
    if (e.v !== version(f)) edit.push({ k: 'upd', id: f.id, rel: r, size: f.size, key: `upd ${f.id} ${version(f)}` });
  }
  const lost = Object.entries(base).filter(([, e]) => e.i && !live.has(e.i)).map(([r]) => r).sort(), lostDirs = lost.filter(isDir);
  for (const r of lost) {
    const top = lostDirs.find((d) => d !== r && r.startsWith(d)); // in ordine: la più esterna
    out.push({ k: isDir(r) ? 'rmdir' : 'del', rel: r, key: `del ${r}`, ...(top && { in: `del ${top}` }) });
  }
  for (const o of out) if (o.k === 'rmdir' && !o.in) o.n = out.filter((x) => x.in === o.key && x.k === 'del').length;
  const last = out.filter((o) => o.k === 'rmdir').reverse(); // prima le più interne
  return [...make, ...shift, ...move, ...up, ...edit, ...out.filter((o) => o.k === 'del'), ...last];
}

// Da fare qui. there = { files: Map(percorso -> { size, time, id, diff }), dirs: Set }, big(x): troppo grande per tenerne una copia.
// Risponde { ops, clash: id -> com'è di là (cambiato nei due lati), maybe: da confrontare byte per byte, fix: ritocchi alla base che non cambiano niente per l'utente, big }.
export function pull(root, dirs, files, there, big = () => false) {
  const { base } = root.link, now = here(root, dirs, files), byId = new Map([...now.dirs, ...now.files].map((x) => [x.id, x])), ops = [], clash = new Map(), maybe = [], fix = [], gone = [], deaf = [];
  const drop = (r) => fix.push((b) => { delete b[r]; });
  for (const [r, e] of Object.entries(base)) {
    const x = isDir(r) ? there.dirs.has(r) : there.files.get(r), f = e.i && byId.get(e.i);
    if (!e.i) { if (!x) drop(r); else if (isDir(r)) deaf.push(r); continue; }
    if (!f) { if (!x || (!isDir(r) && compare(was(e), x) === 'changed')) drop(r); continue; } // tolto qui. Se di là è cambiato, torna come nuovo
    if (isDir(r)) { if (!x) gone.push([r, e]); continue; }
    const mine = e.v !== version(f);
    if (!x) { gone.push([r, e, mine]); continue; }
    const how = compare(was(e), x);
    if (how === 'same' || (how === 'maybe' && x.diff === false)) continue;
    if (how === 'maybe' && x.diff === undefined) maybe.push({ rel: r, id: e.i, x });
    else if (f.src?.repo === root.link.repo && f.src.path === root.link.path + r && compare(f.src, x) === 'same' && f.size === x.size) fix.push((b) => { b[r] = { ...b[r], v: version(f), s: x.size, t: x.time, h: x.id }; }); // li ha già aggiornati l'app insieme
    else if (mine || e.d) clash.set(e.i, { rel: r, x });
    else ops.push({ k: 'rupd', id: e.i, rel: r, size: x.size, key: `rupd ${r} ${x.size} ${x.time} ${x.id ?? ''}` });
  }
  const fresh = new Map([...there.files].filter(([r]) => !base[r] && !deaf.some((d) => r.startsWith(d))));
  // Un file che non c'è più e uno uguale comparso altrove: è stato spostato.
  const free = [...fresh.keys()], moved = new Set();
  for (const [r, e, mine] of gone.filter(([r]) => !isDir(r))) {
    const same = free.filter((n) => { const x = fresh.get(n); return !moved.has(n) && x.size === e.s && (e.h && x.id ? e.h === x.id : x.time === e.t); }), to = same.find((n) => leafOf(n) === leafOf(r)) ?? same[0], f = byId.get(e.i);
    if (to !== undefined && (e.s > 0 || leafOf(to) === leafOf(r))) { moved.add(to); ops.push({ k: 'rmv', id: e.i, rel: to, from: r, key: `rmv ${r} ${to}`, mine: e.u !== f.dir || e.n !== f.name }); }
    else if (mine) drop(r); // qui è stato modificato: diventa un file nuovo da mandare
    else ops.push({ k: 'rdel', id: e.i, rel: r, key: `rdel ${r}` });
  }
  let heavy = 0;
  for (const [r, x] of fresh) {
    if (moved.has(r)) continue;
    if (big(x)) heavy++; else ops.push({ k: 'radd', rel: r, size: x.size, key: `radd ${r} ${x.size} ${x.time}` });
  }
  const full = ops.filter((o) => o.k === 'radd' || o.k === 'rmv').map((o) => o.rel);
  for (const r of [...there.dirs].sort()) if (!base[r] && !deaf.some((d) => r.startsWith(d))) ops.push({ k: 'rdir', rel: r, key: `rdir ${r}`, ...((full.some((p) => p.startsWith(r)) || [...there.dirs].some((d) => d !== r && !base[d] && d.startsWith(r))) && { quiet: true }) });
  for (const [r] of gone.filter(([r]) => isDir(r)).sort(([a], [b]) => (a < b ? 1 : -1))) ops.push({ k: 'rrmdir', id: base[r].i, rel: r, key: `rrmdir ${r}`, ...(gone.some(([d]) => isDir(d) && d !== r && r.startsWith(d)) && { quiet: true }) });
  const order = ['rdir', 'rmv', 'radd', 'rupd', 'rdel', 'rrmdir'];
  return { ops: ops.sort((a, b) => order.indexOf(a.k) - order.indexOf(b.k)), clash, maybe, fix, big: heavy };
}

// Una cartella di là ha cambiato posto: con lei tutto quello che contiene.
export const reroute = (base, from, to) => Object.fromEntries(Object.entries(base).map(([r, e]) => [r.startsWith(from) ? to + r.slice(from.length) : r, e]));

// "Solo qui" (o "Ignora"): lo stato di adesso diventa quello concordato, senza toccare niente. Cambia link.
export function accept(link, op, { dirs, files, there }) {
  const { base } = link, e = op.rel !== undefined ? base[op.from ?? op.rel] : null, f = files.find((x) => x.id === op.id), d = dirs.find((x) => x.id === op.id);
  if (op.k === 'mkdir' || op.k === 'up') link.solo = [...new Set([...link.solo, op.id])];
  else if (op.k === 'mvdir' && d) Object.assign(e, { u: d.parent, n: d.name });
  else if (op.k === 'mv' && f) Object.assign(e, { u: f.dir, n: f.name });
  else if (op.k === 'upd' && f) Object.assign(e, { v: version(f), d: true });
  else if (op.k === 'del' || op.k === 'rmdir') { for (const r of Object.keys(base)) if (r === op.rel || (isDir(op.rel) && r.startsWith(op.rel))) { if (r === op.rel) base[r] = {}; else delete base[r]; } }
  else if (op.k === 'radd' || op.k === 'rdir') base[op.rel] = {};
  else if (op.k === 'rupd') { const x = there.files.get(op.rel); Object.assign(e, { s: x.size, t: x.time, h: x.id, d: true }); }
  else if (op.k === 'rmv') { const x = there.files.get(op.rel); delete base[op.from]; base[op.rel] = { ...e, s: x.size, t: x.time, h: x.id }; }
  else if (op.k === 'rdel' || op.k === 'rrmdir') { delete base[op.rel]; link.solo = [...new Set([...link.solo, op.id])]; }
}

// Da una copia dei dati: solo campi validi.
export function clean(l) {
  if (!l || typeof l !== 'object' || typeof l.repo !== 'string' || typeof l.path !== 'string' || !/^\/(.*\/)?$/.test(l.path)) return null;
  const s = (v, n = 200) => (typeof v === 'string' ? v.slice(0, n) : undefined), num = (v) => (Number.isFinite(v) ? v : undefined), base = {};
  for (const [r, e] of Object.entries(l.base && typeof l.base === 'object' ? l.base : {})) {
    if (!r || r.startsWith('/') || r.length > 4000 || !e || typeof e !== 'object' || r === '__proto__') continue;
    base[r] = JSON.parse(JSON.stringify(s(e.i) ? { i: s(e.i), u: s(e.u), n: s(e.n, 300), v: s(e.v), s: num(e.s), t: num(e.t), h: s(e.h), d: e.d === true || undefined } : {}));
  }
  return { repo: l.repo.slice(0, 100), path: l.path.slice(0, 4000), base, solo: (Array.isArray(l.solo) ? l.solo : []).filter((x) => typeof x === 'string').map((x) => x.slice(0, 100)) };
}
