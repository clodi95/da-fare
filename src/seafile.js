// File da un server Seafile. Si salva solo il token di accesso, mai la password.
// Nell'app Android le richieste le fa il telefono; nel browser il server deve permetterle (CORS).
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';

const isNative = Capacitor.isNativePlatform();
const KEY = 'seafile';
export const account = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
export const forget = () => localStorage.removeItem(KEY);

// code: 'net' (nessuna risposta), 'login', 'denied', 'otp', 'password' (libreria cifrata), 'gone', 'server'
export class SeaError extends Error { constructor(code, status) { super(`${code} ${status ?? ''}`); this.code = code; } }

export function serverUrl(text) {
  let s = text.trim();
  if (!s) return null;
  if (!/^[a-z]+:\/\//i.test(s)) s = `https://${s}`;
  let u;
  try { u = new URL(s); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  // Chi copia l'indirizzo dal browser porta con sé la pagina che stava guardando.
  const path = u.pathname.replace(/\/(accounts|library|libraries|my-libs|shared-libs|published|profile|sso|dashboard|starred|groups?|api2)(\/.*)?$/, '').replace(/\/+$/, '');
  return u.origin + path;
}

async function call(url, { form, json, token, otp, wait = 30000, method = form || json ? 'POST' : 'GET' } = {}) {
  const headers = { Accept: 'application/json', ...(token && { Authorization: `Token ${token}` }), ...(otp && { 'X-SEAFILE-OTP': otp }),
    ...(form && { 'Content-Type': 'application/x-www-form-urlencoded' }), ...(json && { 'Content-Type': 'application/json' }) };
  const data = json ? JSON.stringify(json) : form && new URLSearchParams(form).toString();
  let status, body, need;
  try {
    if (isNative) {
      const r = await CapacitorHttp.request({ url, method, headers, data, connectTimeout: 12000, readTimeout: wait });
      ({ status, data: body } = r);
      need = Object.entries(r.headers ?? {}).some(([k, v]) => k.toLowerCase() === 'x-seafile-otp' && v === 'required');
    } else {
      const r = await fetch(url, { method, headers, body: data, credentials: 'omit' });
      status = r.status;
      need = r.headers.get('x-seafile-otp') === 'required';
      body = await r.text();
      try { body = JSON.parse(body); } catch { /* testo */ }
    }
  } catch (e) { console.warn(e); throw new SeaError('net'); }
  if (status >= 200 && status < 300) return body;
  if (need) throw new SeaError('otp', status);
  throw new SeaError(status === 401 ? 'login' : status === 403 ? 'denied' : status === 440 ? 'password' : status === 404 ? 'gone' : status === 429 ? 'slow' : 'server', status);
}

export async function connect({ server, user, password, otp, token }) {
  const go = async () => {
    if (!token) {
      let r;
      try { r = await call(`${server}/api2/auth-token/`, { form: { username: user, password }, otp }); } catch (e) {
        throw e.code === 'server' && /400/.test(e.message) ? new SeaError('login') : e;
      }
      token = r?.token;
      if (typeof token !== 'string') throw new SeaError('server');
    }
    if ((await call(`${server}/api2/auth/ping/`, { token })) !== 'pong') throw new SeaError('server');
  };
  await onLan(go);
  localStorage.setItem(KEY, JSON.stringify({ server, token, user: user || null }));
}

async function api(path, opts, tries = 4, base = 'api2') {
  const a = account();
  if (!a) throw new SeaError('login');
  try { return await call(`${a.server}/${base}/${path}`, { token: a.token, ...opts }); } catch (e) {
    if (e.code !== 'slow' || !tries) throw e; // il server chiede di rallentare
    await new Promise((r) => setTimeout(r, 15000));
    return api(path, opts, tries - 1, base);
  }
}
export const byName = (a, b) => a.name.localeCompare(b.name, 'it', { numeric: true, sensitivity: 'base' });

export async function libraries() {
  const all = await api('repos/');
  if (!Array.isArray(all)) throw new SeaError('server');
  // Una libreria condivisa in più modi compare più volte.
  return [...new Map(all.map((r) => [r.id, { id: r.id, name: String(r.name), encrypted: !!r.encrypted, head: r.head_commit_id || null }])).values()].sort(byName);
}
export async function about(repo) {
  const r = await api(`repos/${repo}/`);
  return { files: Number(r?.file_count ?? Infinity), root: r?.root || null, head: r?.head_commit_id || null };
}
const entry = (x) => ({ name: String(x.name), dir: x.type === 'dir', size: Number(x.size) || 0, time: Number(x.mtime) || 0, id: x.id });
// Tutta la libreria in una risposta sola.
export async function tree(repo) {
  const all = await api(`repos/${repo}/dir/?p=/&recursive=1`, { wait: 180000 });
  if (!Array.isArray(all)) throw new SeaError('server');
  return all.map((x) => ({ ...entry(x), parent: x.parent_dir.endsWith('/') ? x.parent_dir : `${x.parent_dir}/` }));
}
export async function folder(repo, path) {
  const all = await api(`repos/${repo}/dir/?p=${encodeURIComponent(path)}`);
  if (!Array.isArray(all)) throw new SeaError('server');
  const items = all.map(entry);
  return items.sort((a, b) => b.dir - a.dir || byName(a, b));
}
// Tutto quello che c'è sotto una cartella. Risponde con i percorsi relativi.
export async function under(repo, path) {
  const all = await api(`repos/${repo}/dir/?p=${encodeURIComponent(path)}&recursive=1`, { wait: 180000 });
  if (!Array.isArray(all)) throw new SeaError('server');
  return all.map((x) => { const up = x.parent_dir.endsWith('/') ? x.parent_dir : `${x.parent_dir}/`; return { ...entry(x), id: typeof x.id === 'string' ? x.id : null, rel: (up.startsWith(path) ? up.slice(path.length) : '') + x.name }; });
}
export async function unlock(repo, password) {
  try { await api(`repos/${repo}/`, { form: { password } }); } catch (e) { throw e.code === 'server' && /400/.test(e.message) ? new SeaError('password') : e; }
}

const TYPES = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', txt: 'text/plain', csv: 'text/csv', md: 'text/markdown', mp3: 'audio/mpeg', mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', '3gp': 'video/3gpp', avi: 'video/x-msvideo', wmv: 'video/x-ms-wmv', mpg: 'video/mpeg', mpeg: 'video/mpeg', zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
export const typeOf = (name) => TYPES[name.split('.').pop().toLowerCase()] ?? 'application/octet-stream';
// raw: nell'app, il testo base64 così com'è.
// Un pezzo del file, [da, a). Se il server manda tutto il file (librerie cifrate) lo dice whole.
export async function part(url, from, to, raw, more = {}) {
  const Range = `bytes=${from}-${to - 1}`;
  if (!isNative) {
    const r = await fetch(url, { credentials: 'omit', headers: { Range, ...more } }).catch(() => { throw new SeaError('net'); });
    if (!r.ok) throw new SeaError(r.status === 404 ? 'gone' : 'server', r.status);
    return { blob: await r.blob().catch(() => { throw new SeaError('net'); }), whole: r.status === 200 };
  }
  const r = await CapacitorHttp.request({ url, method: 'GET', responseType: 'blob', headers: { 'Accept-Encoding': 'identity', Range, ...more }, connectTimeout: 12000, readTimeout: 60000 })
    .catch((e) => { console.warn(e); throw new SeaError('net'); });
  if (![200, 206].includes(r.status) || typeof r.data !== 'string') throw new SeaError('server', r.status);
  if (raw) { const data = r.data.replace(/\s/g, ''); return { data, size: data.length / 4 * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0), whole: r.status === 200 }; }
  return { blob: await bytes(r.data), whole: r.status === 200 };
}
export const bytes = async (base64) => (await fetch(`data:application/octet-stream;base64,${base64.replace(/\s/g, '')}`)).blob();
// Il telefono passa i dati come testo base64: a pezzi, per non riempire la memoria.
const PART = 4 * 2 ** 20;
export async function getAll(url, size, more) {
  const parts = [];
  for (let from = 0; from < size;) {
    const { blob, whole } = await part(url, from, Math.min(from + PART, size), false, more);
    if (whole && blob.size === size) return blob;
    if (whole || !blob.size) throw new SeaError('server');
    parts.push(blob);
    from += blob.size;
  }
  return new Blob(parts);
}
// Un file grande, a pezzi e senza tenerlo in memoria: ogni pezzo va a put (base64 nell'app, Blob nel browser).
// Se la rete cade si riprende da dove si era. Una libreria cifrata manda tutto insieme: nell'app si usa withLink.
export const pull = (repo, path, size, put, o) => pullFrom((get) => fromServer(repo, path, get), size, put, o);
// open(get): chiama get con l'indirizzo del file. more: altre intestazioni della richiesta.
export async function pullFrom(open, size, put, { onProgress, signal }, more) {
  let from = 0, tries = 0;
  const stop = () => { if (signal.aborted) throw Object.assign(new Error('interrotto'), { code: 'stop' }); };
  while (from < size) {
    try {
      await open(async (url) => {
        while (from < size) {
          stop();
          const r = await part(url, from, Math.min(from + PART, size), isNative, more), n = isNative ? r.size : r.blob.size;
          stop();
          if (!n || (r.whole && (from || n !== size))) throw new SeaError('server');
          await put(isNative ? r.data : r.blob);
          from += n;
          tries = 0;
          onProgress(from);
        }
      });
    } catch (e) {
      if (!['net', 'server', 'gone'].includes(e.code) || ++tries > 3) throw e;
      await new Promise((r) => setTimeout(r, 1000 * tries));
    }
  }
}
// Gli indirizzi da cui il lettore video può leggere da solo. La pagina dell'app è in https e quelli in http sono bloccati:
// dall'APK 1.23 il video passa dalla parte nativa, che usa la rete del telefono (VPN compresa) e riprende se cade.
const Video = registerPlugin('Video');
export const nativeVideo = () => isNative && Capacitor.isPluginAvailable('Video');
export const needsApk = () => isNative && !nativeVideo() && account().server.startsWith('http:');
// Da Android 17 un server nella rete di casa richiede un permesso, che c'è dall'APK 1.11.
export async function onLan(go) {
  try { return await go(); } catch (e) {
    if (e.code !== 'net' || !isNative || !Capacitor.isPluginAvailable('LocalNet')) throw e;
    if (!(await registerPlugin('LocalNet').ask()).asked) throw e;
    return go();
  }
}
export const streamError = async (url) => (nativeVideo() ? (await Video.error({ path: new URL(url).pathname })).error : null);
export async function playNative(url, type) {
  try { return location.origin + (await Video.open({ url, type })).path; } catch (e) {
    throw Object.assign(new SeaError({ NET: 'net', RANGE: 'range' }[e?.code] ?? 'server'), { detail: e?.message });
  }
}
export async function streams(repo, path) {
  if (nativeVideo()) {
    const open = () => fromServer(repo, path, (url) => playNative(url, typeOf(path)));
    return [await open().catch((e) => { if (e.code !== 'net') throw e; return open(); })];
  }
  const link = await linkOf(repo, path), u = new URL(link), other = new URL(account().server).origin + u.pathname + u.search;
  return [...new Set(rebase ? [other] : [link, other])].filter((x) => x.startsWith('https:') || location.protocol === 'http:');
}
// I file delle librerie cifrate arrivano in un colpo solo, quindi nell'app il limite è più basso.
export const maxSize = (repo, max) => (isNative && repo.encrypted ? Math.min(max, 20 * 2 ** 20) : max);
// Modifiche agli originali sul server.
export async function rename(repo, path, name) {
  const r = await api(`repos/${repo}/file/?p=${encodeURIComponent(path)}`, { form: { operation: 'rename', newname: name } }, 4, 'api/v2.1');
  return String(r?.obj_name ?? name); // se il nome è già preso, Seafile aggiunge "(1)"
}
// Sposta o copia, anche in un'altra libreria. Risponde con il nome nuovo.
export async function transfer(repo, path, toRepo, dir, move) {
  const r = await api(`repos/${repo}/file/?p=${encodeURIComponent(path)}`, { form: { operation: move ? 'move' : 'copy', dst_repo: toRepo, dst_dir: dir.replace(/(.)\/$/, '$1') }, wait: 180000 }, 4, 'api/v2.1');
  return String(r?.obj_name ?? path.slice(path.lastIndexOf('/') + 1));
}
export async function mkdir(repo, path, name) {
  const r = await api(`repos/${repo}/dir/?p=${encodeURIComponent(path + name)}`, { form: { operation: 'mkdir' } }, 4, 'api/v2.1');
  return String(r?.obj_name ?? name);
}
export async function renameDir(repo, path, name) {
  const r = await api(`repos/${repo}/dir/?p=${encodeURIComponent(path.replace(/\/$/, ''))}`, { form: { operation: 'rename', newname: name } }, 4, 'api/v2.1');
  return String(r?.obj_name ?? name);
}
// Una cartella con tutto il contenuto, in un'altra cartella della stessa libreria.
export const moveDir = (repo, parent, name, to) => api('repos/sync-batch-move-item/', { json: { src_repo_id: repo, src_parent_dir: parent, src_dirents: [name], dst_repo_id: repo, dst_parent_dir: to }, wait: 180000 }, 4, 'api/v2.1');
// Anche questa va nel cestino della libreria.
export const rmdir = (repo, path) => api(`repos/${repo}/dir/?p=${encodeURIComponent(path.replace(/\/$/, ''))}`, { method: 'DELETE' });
// Un file nuovo: prima vuoto e poi con il contenuto, perché così il nome resta giusto anche con gli accenti. Risponde con il nome: se era già preso il server ne sceglie un altro.
export async function create(repo, dir, name, blob) {
  const r = await api(`repos/${repo}/file/?p=${encodeURIComponent(dir + name)}`, { form: { operation: 'create' } }, 4, 'api/v2.1'), got = String(r?.obj_name ?? name);
  try { if (blob.size) await update(repo, dir + got, blob); } catch (e) { await remove(repo, dir + got, '-').catch(console.warn); throw e; }
  return got;
}
// send(url): manda il file a quell'indirizzo e fallisce con code 'net' se non risponde.
export async function upload(repo, dir, send) {
  const link = await api(`repos/${repo}/upload-link/?p=${encodeURIComponent(dir)}`);
  if (!/^https?:\/\//.test(link)) throw new SeaError('server');
  return eitherWay(sameHttps(link), (url) => send(`${url}?ret-json=1`));
}
// Scrive un contenuto nuovo nello stesso file. Il server tiene la versione di prima nella cronologia.
export async function update(repo, path, blob) {
  const link = await api(`repos/${repo}/update-link/?p=${encodeURIComponent(path.slice(0, path.lastIndexOf('/') + 1))}`);
  if (!/^https?:\/\//.test(link)) throw new SeaError('server');
  const bytes = isNative && await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
  links.delete(repo + path); // l'indirizzo di prima porta al contenuto di prima
  await eitherWay(sameHttps(link), async (url) => {
    let status;
    try {
      if (isNative) {
        const edge = `----nota${crypto.randomUUID()}`; // il nome vero sta in target_file: qui il telefono scriverebbe male gli accenti
        ({ status } = await CapacitorHttp.request({ url, method: 'POST', headers: { 'Content-Type': `multipart/form-data; boundary=${edge}` }, dataType: 'formData', connectTimeout: 12000, readTimeout: 60000,
          data: [{ key: 'target_file', value: path, type: 'string' }, { key: 'file', value: bytes, type: 'base64File', contentType: blob.type || 'application/octet-stream', fileName: 'file' }] }));
      } else {
        const f = new FormData();
        f.append('target_file', path);
        f.append('file', blob, 'file');
        ({ status } = await fetch(url, { method: 'POST', body: f, credentials: 'omit' }));
      }
    } catch (e) { console.warn(e); throw new SeaError('net'); }
    if (status < 200 || status >= 300) throw new SeaError(status === 403 ? 'denied' : 'server', status);
  });
}
// Va nel cestino della libreria. Risponde con la versione di prima, da cui si può ripristinare.
// head: se si conosce già, per eliminarne tanti senza richiederla ogni volta.
export async function remove(repo, path, known) {
  const head = known ?? (await about(repo)).head;
  await api(`repos/${repo}/file/?p=${encodeURIComponent(path)}`, { method: 'DELETE' });
  return head;
}
export const restore = (repo, path, head) => api(`repos/${repo}/file/revert/`, { method: 'PUT', form: { p: path, commit_id: head } });

const links = new Map(); // gli indirizzi per scaricare valgono circa un'ora
const sameHttps = (link) => { const { server } = account(); return server.startsWith('https:') && new URL(link).host === new URL(server).host ? link.replace(/^http:/, 'https:') : link; };
async function linkOf(repo, path) {
  const key = repo + path, had = links.get(key);
  if (had && Date.now() - had.at < 6e5) return had.link;
  let link = await api(`repos/${repo}/file/?p=${encodeURIComponent(path)}&reuse=1`);
  if (typeof link !== 'string') throw new SeaError('server');
  if (link.includes('\\')) try { link = JSON.parse(`"${link}"`); } catch { /* già a posto */ }
  if (!/^https?:\/\//.test(link)) throw new SeaError('server');
  link = sameHttps(link);
  links.set(key, { link, at: Date.now() });
  return link;
}
let rebase = false; // il server dà un indirizzo che da qui non si raggiunge: si usa quello scritto dall'utente
export const withLink = (repo, path, get) => fromServer(repo, path, get); // get fallisce con code 'net' se l'indirizzo non risponde
async function fromServer(repo, path, get) {
  const link = await linkOf(repo, path);
  try { return await eitherWay(link, get); } catch (e) { links.delete(repo + path); throw e; }
}
async function eitherWay(link, get) {
  const u = new URL(link), other = new URL(account().server).origin + u.pathname + u.search;
  if (rebase) return get(other);
  try { return await get(link); } catch (e) {
    if (e.code !== 'net' || other === link) throw e;
    const r = await get(other);
    rebase = true;
    return r;
  }
}
// Un indirizzo porta al contenuto di quando è stato chiesto: prima di leggere un file che può essere cambiato si dimentica.
export const anew = (repo, path) => links.delete(repo + path);
export async function download(repo, path, size) {
  const name = path.slice(path.lastIndexOf('/') + 1), type = typeOf(name);
  const blob = size ? await fromServer(repo, path, (url) => getAll(url, size)) : new Blob([]);
  if (blob.size !== size) throw new SeaError('server');
  return new File([blob], name, { type });
}

// Per l'anteprima (vedi peek.js): miniatura fatta dal server, o solo i pezzi che servono.
export const icon96 = (repo, path) => thumbnail(repo, path, 96);
export function source(lib, path, x) {
  let whole = null; // promessa del file intero, se il server non sa mandarne un pezzo
  const all = () => (whole ??= download(lib.id, path, x.size).catch((e) => { whole = null; throw e; }));
  const range = async (from, to) => {
    if (whole || lib.encrypted) return (await all()).slice(from, to);
    const r = await fromServer(lib.id, path, (url) => part(url, from, to));
    return r.whole ? r.blob.slice(from, to) : r.blob;
  };
  return {
    key: `${lib.id}${path} ${x.time}`, name: x.name, size: x.size, slow: lib.encrypted || (/\.(jpe?g|png|gif|webp|bmp|heic|tiff?|svg)$/i.test(x.name) && x.size > 5 * 2 ** 20), all, range, head: (n) => range(0, Math.min(n, x.size)),
    ...(!lib.encrypted && { thumb: () => thumbnail(lib.id, path), mini: () => thumbnail(lib.id, path, 256) }),
  };
}
async function thumbnail(repo, path, size = 1024) {
  const { server, token } = account(), url = `${server}/api2/repos/${repo}/thumbnail/?p=${encodeURIComponent(path)}&size=${size}`, headers = { Authorization: `Token ${token}` };
  if (!isNative) {
    const r = await fetch(url, { headers, credentials: 'omit' });
    if (!r.ok) throw new SeaError('server', r.status);
    return r.blob();
  }
  const r = await CapacitorHttp.request({ url, method: 'GET', responseType: 'blob', headers, connectTimeout: 12000, readTimeout: 30000 });
  if (r.status !== 200 || typeof r.data !== 'string') throw new SeaError('server', r.status);
  return bytes(r.data);
}
