// File da un server Nextcloud, con le stesse funzioni di seafile.js. Tutto lo spazio dell'utente è una sola "libreria".
// Si parla WebDAV, con una password per app che si può revocare: la password vera non si salva mai.
// I metodi di WebDAV non passano da CapacitorHttp: nell'app servono DavPlugin.java e quindi l'APK 1.30.
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { SeaError, bytes, byName, getAll, nativeVideo, onLan, part, playNative, pullFrom, typeOf } from './seafile.js';
import { toCache } from './files.js';

const isNative = Capacitor.isNativePlatform(), Dav = registerPlugin('Dav');
export const available = () => !isNative || Capacitor.isPluginAvailable('Dav');
const KEY = 'nextcloud';
// { server, login, pass, uid, id, trash, own }: own, la password per app l'ha creata questa app.
export const account = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
export const isMine = (repo) => typeof repo === 'string' && repo.startsWith('nc-');

export function serverUrl(text) {
  let s = text.trim(), u;
  if (!s) return null;
  if (!/^[a-z]+:\/\//i.test(s)) s = `https://${s}`;
  try { u = new URL(s); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  // Chi copia l'indirizzo dal browser porta con sé la pagina che stava guardando.
  return u.origin + u.pathname.replace(/\/(index\.php|apps|remote\.php|ocs|login|settings|status\.php|s|f|u)(\/.*)?$/, '').replace(/\/+$/, '');
}
const basic = (user, pass) => `Basic ${btoa(String.fromCharCode(...new TextEncoder().encode(`${user}:${pass}`)))}`;
const auth = (a) => ({ Authorization: basic(a.login, a.pass) });
const ERRORS = { 401: 'login', 403: 'denied', 404: 'gone', 409: 'gone', 412: 'taken', 423: 'locked', 429: 'slow', 503: 'closed', 507: 'full' };

// body: testo o Blob. file: nell'app, il percorso di un file da mandare. Risponde { data, url }, con url dopo i reindirizzamenti (solo GET).
async function call(url, { method = 'GET', headers = {}, body, file, wait = 30000 } = {}) {
  let status, data, at = url;
  try {
    if (isNative) {
      if (body instanceof Blob) { file = decodeURIComponent((await toCache(body, 'file')).replace('file://', '')); body = undefined; }
      ({ status, data, url: at } = await Dav.request({ url, method, headers: { 'User-Agent': 'Da fare (Android)', ...headers }, body, file, wait }));
    } else {
      const r = await fetch(url, { method, headers, body, credentials: 'omit' });
      ({ status, url: at } = r);
      data = await r.text();
    }
  } catch (e) { console.warn(e); throw new SeaError('net'); }
  if (status >= 200 && status < 300) return { data, url: at };
  throw new SeaError(ERRORS[status] ?? 'server', status);
}
async function patient(url, o, tries = 4) {
  try { return await call(url, o); } catch (e) {
    if (e.code !== 'slow' || !tries) throw e; // il server chiede di rallentare
    await new Promise((r) => setTimeout(r, 15000));
    return patient(url, o, tries - 1);
  }
}
const ocs = async (a, path, o = {}) => {
  const { data } = await patient(`${a.server}/ocs/v2.php/${path}${path.includes('?') ? '&' : '?'}format=json`, { ...o, headers: { ...auth(a), 'OCS-APIRequest': 'true', Accept: 'application/json', ...o.headers } });
  try { return JSON.parse(data).ocs.data; } catch { throw new SeaError('server'); }
};
const mine = (repo) => { const a = account(); if (!a || (repo && a.id !== repo)) throw new SeaError('login'); return a; };

export async function connect({ server, user, password }) {
  await onLan(async () => {
    // Un server può rimandare a https o a un altro indirizzo: da lì in poi si usa quello.
    const { data, url } = await call(`${server}/status.php`, { headers: { Accept: 'application/json' } });
    let s;
    try { s = JSON.parse(data); } catch { throw new SeaError('server'); }
    if (!s?.installed) throw new SeaError('server');
    if (s.maintenance) throw new SeaError('closed');
    if (/\/status\.php$/.test(url)) server = url.replace(/\/status\.php$/, '');
  });
  const a = { server, login: user, pass: password }, me = await ocs(a, 'cloud/user');
  if (typeof me?.id !== 'string') throw new SeaError('server');
  a.uid = me.id;
  try {
    const r = await ocs(a, 'core/getapppassword');
    if (!r?.apppassword) throw new SeaError('server');
    Object.assign(a, { pass: r.apppassword, own: true });
  } catch (e) { if (e.code !== 'denied') throw e; } // 403: era già una password per app
  const can = (await ocs(a, 'cloud/capabilities').catch(() => null))?.capabilities;
  a.trash = !!can?.files?.undelete;
  a.id = `nc-${[...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${a.server} ${a.uid}`)))].slice(0, 8).map((x) => x.toString(16).padStart(2, '0')).join('')}`;
  links.clear();
  localStorage.setItem(KEY, JSON.stringify(a));
}
// revoke: toglie anche dal server la password creata da questa app.
export function forget(revoke) {
  const a = account();
  localStorage.removeItem(KEY);
  links.clear();
  if (revoke && a?.own) ocs(a, 'core/apppassword', { method: 'DELETE' }).catch(console.warn);
}

/* ---------- WebDAV ---------- */
const enc = (path) => path.split('/').map(encodeURIComponent).join('/');
const root = (a) => `${a.server}/remote.php/dav/files/${encodeURIComponent(a.uid)}`;
const urlOf = (a, path) => root(a) + enc(path);
const props = (...l) => `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns" xmlns:nc="http://nextcloud.org/ns"><d:prop>${l.map((p) => `<${p}/>`).join('')}</d:prop></d:propfind>`;
// Le voci della risposta: { path (decodificato, dopo base), get(nome) }.
async function find(a, url, base, depth, body, wait) {
  const { data } = await patient(url, { method: 'PROPFIND', headers: { ...auth(a), Depth: String(depth), 'Content-Type': 'application/xml; charset=utf-8' }, body, wait });
  const doc = new DOMParser().parseFromString(data, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length || doc.documentElement.localName !== 'multistatus') throw new SeaError('server');
  const skip = decodeURIComponent(new URL(base).pathname);
  return [...doc.getElementsByTagNameNS('DAV:', 'response')].map((r) => {
    const ok = [...r.getElementsByTagNameNS('DAV:', 'propstat')].filter((p) => / 200 /.test(p.getElementsByTagNameNS('DAV:', 'status')[0]?.textContent)), href = r.getElementsByTagNameNS('DAV:', 'href')[0].textContent;
    const full = decodeURIComponent(/^https?:/.test(href) ? new URL(href).pathname : href);
    return { path: full.startsWith(skip) ? full.slice(skip.length) : null, get: (n) => { for (const p of ok) { const x = p.getElementsByTagNameNS('*', n)[0]; if (x) return x; } return null; } };
  }).filter((x) => x.path !== null);
}
const FILE = props('d:resourcetype', 'd:getcontentlength', 'd:getlastmodified', 'd:getetag', 'oc:fileid');
// id cambia con il contenuto e resta uguale se il file si sposta; quello di una cartella cambia con tutto quello che c'è dentro.
const entry = (x) => {
  const dir = !!x.get('resourcetype')?.getElementsByTagNameNS('DAV:', 'collection').length, path = x.path.replace(/\/$/, '');
  return { name: path.slice(path.lastIndexOf('/') + 1), dir, size: dir ? 0 : Number(x.get('getcontentlength')?.textContent) || 0, time: Math.floor(Date.parse(x.get('getlastmodified')?.textContent) / 1000) || 0, id: x.get('getetag')?.textContent.replace(/^W\/|"/g, '') || null, path, file: x.get('fileid')?.textContent ?? null };
};
const list = async (repo, path, depth, wait) => { const a = mine(repo); return (await find(a, urlOf(a, path), root(a), depth, FILE, wait)).map(entry); };
const bare = (path) => path.replace(/\/$/, '');
const plain = ({ path, file, ...x }) => x;

export async function libraries() {
  const a = mine(), { head } = await about(a.id);
  return [{ id: a.id, name: 'Nextcloud', encrypted: false, head }];
}
// Quanti file ci sono non si sa: l'indice si legge cartella per cartella.
export async function about(repo) {
  const [x] = await list(repo, '/', 0);
  return { files: Infinity, root: x?.id ?? null, head: x?.id ?? null };
}
export const tree = () => { throw new SeaError('server'); };
export async function folder(repo, path) {
  return (await list(repo, path, 1)).filter((x) => x.path !== bare(path)).map(plain).sort((a, b) => b.dir - a.dir || byName(a, b));
}
// Tutto quello che c'è sotto una cartella. Chi non permette di chiederlo in una volta sola risponde cartella per cartella.
export async function under(repo, path) {
  let all;
  try { all = (await list(repo, path, 'infinity', 180000)).filter((x) => x.path !== bare(path)); } catch (e) {
    if (['net', 'login', 'gone'].includes(e.code)) throw e;
    const todo = [path];
    all = [];
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let p; (p = todo.pop());) for (const x of await list(repo, p, 1)) if (x.path !== bare(p)) { all.push(x); if (x.dir) todo.push(`${x.path}/`); }
    }));
    for (let p; (p = todo.pop());) for (const x of await list(repo, p, 1)) if (x.path !== bare(p)) { all.push(x); if (x.dir) todo.push(`${x.path}/`); }
  }
  return all.map((x) => ({ ...plain(x), rel: x.path.slice(path.length) }));
}
export const unlock = async () => {};
export const maxSize = (repo, max) => max;

// Con un nome già preso si aggiunge "(1)", come fa Seafile. go(nome) fallisce con code 'taken'.
async function free(name, go) {
  for (let i = 0; ; i++) {
    const to = i ? name.replace(/(\.[^.]+)?$/, ` (${i})$1`) : name;
    try { await go(to); return to; } catch (e) { if (e.code !== 'taken' || i > 50) throw e; }
  }
}
const shift = (a, method, from, to) => { links.clear(); return patient(urlOf(a, from), { method, headers: { ...auth(a), Destination: urlOf(a, to), Overwrite: 'F' }, wait: 180000 }); };
const upOf = (p) => p.slice(0, bare(p).lastIndexOf('/') + 1), leafOf = (p) => bare(p).slice(bare(p).lastIndexOf('/') + 1);
export const rename = (repo, path, name) => free(name, (n) => shift(mine(repo), 'MOVE', path, upOf(path) + n));
export const transfer = (repo, path, toRepo, dir, move) => free(leafOf(path), (n) => shift(mine(repo), move ? 'MOVE' : 'COPY', path, dir + n));
export const renameDir = (repo, path, name) => free(name, (n) => shift(mine(repo), 'MOVE', bare(path), upOf(path) + n));
export const moveDir = (repo, parent, name, to) => shift(mine(repo), 'MOVE', parent + name, to + name);
export async function mkdir(repo, path, name) {
  const a = mine(repo);
  // Una cartella che c'è già risponde 405.
  return free(name, (n) => patient(urlOf(a, path + n), { method: 'MKCOL', headers: auth(a) }).catch((e) => { throw / 405$/.test(e.message) ? new SeaError('taken') : e; }));
}
export const rmdir = (repo, path) => { const a = mine(repo); return patient(urlOf(a, bare(path)), { method: 'DELETE', headers: auth(a), wait: 180000 }); };
const put = (a, path, o, headers) => { links.clear(); return patient(urlOf(a, path), { method: 'PUT', headers: { ...auth(a), 'Content-Type': 'application/octet-stream', ...headers }, wait: 180000, ...o }); };
export async function create(repo, dir, name, blob) { const a = mine(repo); return free(name, (n) => put(a, dir + n, { body: blob }, { 'If-None-Match': '*' })); }
// Il server tiene la versione di prima.
export const update = async (repo, path, blob) => { await put(mine(repo), path, { body: blob }); };
// Dal telefono, senza passare dalla memoria della pagina. time: la data del file, che così resta.
export async function fromPhone(repo, dir, name, file, time) { const a = mine(repo); return free(name, (n) => put(a, dir + n, { file }, { 'If-None-Match': '*', ...(time && { 'X-OC-Mtime': String(time) }) })); }

// Va nel cestino del server, se c'è. Risponde con quello che serve a ripristinare, o null.
export async function remove(repo, path) {
  const a = mine(repo);
  await patient(urlOf(a, path), { method: 'DELETE', headers: auth(a) });
  links.clear();
  return a.trash ? 'cestino' : null;
}
export async function restore(repo, path) {
  const a = mine(repo), bin = `${a.server}/remote.php/dav/trashbin/${encodeURIComponent(a.uid)}`;
  const all = (await find(a, `${bin}/trash`, `${bin}/trash/`, 1, props('nc:trashbin-original-location', 'nc:trashbin-deletion-time'))).map((x) => ({ name: bare(x.path), from: x.get('trashbin-original-location')?.textContent, at: Number(x.get('trashbin-deletion-time')?.textContent) }));
  const last = all.filter((x) => x.from === path.slice(1)).sort((x, y) => y.at - x.at)[0];
  if (!last) throw new SeaError('gone');
  await patient(`${bin}/trash/${encodeURIComponent(last.name)}`, { method: 'MOVE', headers: { ...auth(a), Destination: `${bin}/restore/${encodeURIComponent(last.name)}` } });
}

/* ---------- contenuti ---------- */
// Un indirizzo che vale qualche ora e non chiede l'accesso: per il lettore video e per scaricare sul telefono.
const links = new Map();
export async function withLink(repo, path, get) {
  const a = mine(repo), had = links.get(path);
  let link = had && Date.now() - had.at < 36e5 ? had.link : null;
  if (!link) {
    const [x] = await list(repo, path, 0), { url } = await ocs(a, 'apps/dav/api/v1/direct', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `fileId=${encodeURIComponent(x.file)}` });
    // Il server può dare un indirizzo che da qui non si raggiunge: si tiene quello scritto dall'utente.
    link = a.server + String(url).replace(/^.*?(\/remote\.php\/)/, '$1');
    links.set(path, { link, at: Date.now() });
  }
  try { return await get(link); } catch (e) { links.delete(path); throw e; }
}
export const anew = (repo, path) => links.delete(path);
export const needsApk = () => isNative && !nativeVideo() && account().server.startsWith('http:');
export async function streams(repo, path) {
  if (nativeVideo()) { const open = () => withLink(repo, path, (url) => playNative(url, typeOf(path))); return [await open().catch((e) => { if (e.code !== 'net') throw e; return open(); })]; }
  return withLink(repo, path, (url) => (url.startsWith('https:') || location.protocol === 'http:' ? [url] : []));
}
export const pull = (repo, path, size, to, o) => { const a = mine(repo); return pullFrom((get) => get(urlOf(a, path)), size, to, o, auth(a)); };
export async function download(repo, path, size) {
  const a = mine(repo), name = leafOf(path), blob = size ? await getAll(urlOf(a, path), size, auth(a)) : new Blob([]);
  if (blob.size !== size) throw new SeaError('server');
  return new File([blob], name, { type: typeOf(name) });
}
export const icon96 = (repo, path) => thumbnail(repo, path, 96);
export function source(lib, path, x) {
  let whole = null; // promessa del file intero, se il server non sa mandarne un pezzo
  const all = () => (whole ??= download(lib.id, path, x.size).catch((e) => { whole = null; throw e; }));
  const range = async (from, to) => {
    if (whole) return (await all()).slice(from, to);
    const a = mine(lib.id), r = await part(urlOf(a, path), from, to, false, auth(a));
    return r.whole ? r.blob.slice(from, to) : r.blob;
  };
  return {
    key: `${lib.id}${path} ${x.time}`, name: x.name, size: x.size, slow: /\.(jpe?g|png|gif|webp|bmp|heic|tiff?|svg)$/i.test(x.name) && x.size > 5 * 2 ** 20, all, range, head: (n) => range(0, Math.min(n, x.size)),
    thumb: () => thumbnail(lib.id, path), mini: () => thumbnail(lib.id, path, 256),
  };
}
async function thumbnail(repo, path, size = 1024) {
  const a = mine(repo), url = `${a.server}/index.php/core/preview.png?file=${encodeURIComponent(path)}&x=${size}&y=${size}&a=1&forceIcon=0&mimeFallback=false`, headers = { ...auth(a), 'OCS-APIRequest': 'true' };
  if (!isNative) {
    const r = await fetch(url, { headers, credentials: 'omit' });
    if (!r.ok) throw new SeaError('server', r.status);
    return r.blob();
  }
  const r = await CapacitorHttp.request({ url, method: 'GET', responseType: 'blob', headers, connectTimeout: 12000, readTimeout: 30000 });
  if (r.status !== 200 || typeof r.data !== 'string') throw new SeaError('server', r.status);
  return bytes(r.data);
}
