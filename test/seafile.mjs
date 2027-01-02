// File aggiunti alle relazioni, a mano e da Seafile, nel browser e con un finto ponte Android.
// Uso: node test/seafile.mjs [cartella screenshot]. Con SEAFILE=http://… usa un server vero,
// con le stesse librerie del finto (utente me@example.com, vedi tree).
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { fakeCloud } from './nextcloud-finto.mjs';
const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png' };
const site = createServer(async (q, r) => {
  if (q.url.startsWith('/_capacitor_file_/')) { const b = disk[decodeURIComponent(q.url.slice(17))]; if (!b) { r.statusCode = 404; return r.end(); } return cutTo(q, r, b); }
  if (q.url.startsWith('/_video_/')) { const b = links.get(flows.get(q.url))?.data; if (!b) { r.statusCode = 404; return r.end(); } sentBytes += cutTo(q, r, b); return; }
  const f = q.url === '/' ? '/index.html' : q.url;
  try { const b = await readFile('www' + f); r.setHeader('content-type', mime[f.split('.').pop()] ?? 'application/octet-stream'); r.end(b); } catch { r.statusCode = 404; r.end(); }
}).listen(0);
const USER = 'me@example.com', PASS = process.env.SEAFILE_PASS ?? 'segreta1', LOCK = 'apriti1', real = process.env.SEAFILE;

const flows = new Map(); // lo streaming che nell'app passa dalla parte nativa
// Un file servito anche a pezzi, come chiede il lettore video.
const cutTo = (q, r, b) => { const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? ''), from = +(m?.[1] ?? 0), to = Math.min(m?.[2] ? +m[2] + 1 : b.length, b.length); r.writeHead(m ? 206 : 200, { 'accept-ranges': 'bytes', 'content-length': to - from, ...(m && { 'content-range': `bytes ${from}-${to - 1}/${b.length}` }) }); r.end(b.subarray(from, to)); return to - from; };
// Un video vero di 3 secondi, allungato a 9 MB con un elemento vuoto.
const clip = await readFile('test/prova.webm'), film = Buffer.concat([clip, Buffer.from([0xec, 0x01, 0, 0, 0, 0, 0x8a, 0, 0]), Buffer.alloc(0x8a0000)]);
// Le risposte ricalcano quelle di Seafile 12.
const tree = {
  casa: { name: 'Casa & lavoro', dirs: { '/': { 'Così è & 100%': null, 'dati.json': '{"a": "è"}\n', 'foto grande.jpg': randomBytes(9e6), 'vuoto.txt': '', 'enorme.zip': 53e6 }, '/Così è & 100%/': { 'nota è #1 100%.txt': 'Ciao è\n' } } },
  segreta: { name: 'Segreta', encrypted: true, dirs: { '/': { 'segreto.txt': 'segreto\n', 'cifrato.pdf': randomBytes(7e6) } } },
  grande: { name: 'Grande', count: 20000, dirs: { '/': Object.fromEntries([['vuota', null], ...Array.from({ length: 40 }, (_, i) => [`anno ${i}`, null])]), '/vuota/': {} } },
};
for (let i = 0; i < 40; i++) { tree.grande.dirs[`/anno ${i}/`] = { mese: null, 'indice.txt': 'x' }; tree.grande.dirs[`/anno ${i}/mese/`] = Object.fromEntries(Array.from({ length: 50 }, (_, j) => [`foto ${i}-${j}.jpg`, 1000 + j])); }
// Come in Seafile: l'id di una cartella dipende da tutto quello che contiene.
const size = (d) => (typeof d === 'number' ? d : Buffer.byteLength(d));
const idOf = (l, p) => { const e = Object.entries(l.dirs[p]); return e.length ? createHash('sha1').update(JSON.stringify(e.map(([n, d]) => [n, d === null ? idOf(l, `${p}${n}/`) : size(d)]))).digest('hex') : '0'.repeat(40); };
const entries = (l, p) => Object.entries(l.dirs[p]).map(([name, d]) => ({ name, type: d === null ? 'dir' : 'file', mtime: 1767225600, id: d === null ? idOf(l, `${p}${name}/`) : createHash('sha1').update(typeof d === 'number' ? String(d) : d).digest('hex'), ...(d !== null && { size: size(d) }) }));
let asked = [], slowPhoto = null;
let cors = false, opened = false, token = 'tok1', otp = null;
const links = new Map(), json = (r, s, o, h = {}) => { r.writeHead(s, { 'content-type': 'application/json', ...h }); r.end(JSON.stringify(o)); };
const freeName = (dir, n) => { let to = n; for (let i = 1; to in dir; i++) to = n.replace(/(\.\w+)?$/, ` (${i})$1`); return to; };
const fake = createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x'), raw = Buffer.concat(await Array.fromAsync(q)), form = new URLSearchParams(raw.toString());
  r.setHeader('access-control-allow-origin', '*');
  if (q.method === 'OPTIONS') { if (cors) r.setHeader('access-control-allow-headers', '*, authorization'); r.writeHead(cors ? 200 : 403); return r.end(); }
  if (u.pathname.startsWith('/seafhttp/upload/')) {
    const f = await new Response(raw, { headers: { 'content-type': q.headers['content-type'] } }).formData(), file = f.get('file'), dir = tree[u.pathname.split('/')[3]].dirs[f.get('parent_dir')], name = freeName(dir, file.name);
    dir[name] = Buffer.from(await file.arrayBuffer()); return json(r, 200, [{ name, id: 'f', size: file.size }]);
  }
  if (u.pathname.startsWith('/seafhttp/update/')) {
    const f = await new Response(raw, { headers: { 'content-type': q.headers['content-type'] } }).formData(), to = f.get('target_file'), cut = to.lastIndexOf('/') + 1, dir = tree[u.pathname.split('/')[3]].dirs[to.slice(0, cut)];
    if (!(to.slice(cut) in dir)) return json(r, 441, { error: 'missing' });
    dir[to.slice(cut)] = Buffer.from(await f.get('file').arrayBuffer()); r.end('id'); return;
  }
  if (u.pathname.startsWith('/seafhttp/')) {
    const { data, enc } = links.get(u.pathname) ?? {}, m = /bytes=(\d+)-/.test(q.headers.range ?? '');
    if (!data) { r.writeHead(404); return r.end(); }
    r.setHeader('content-type', 'application/octet-stream');
    if (!m || enc) { sentBytes += data.length; return r.end(data); }
    sentBytes += cutTo(q, r, data); return;
  }
  if (u.pathname === '/api2/auth-token/') {
    if (form.get('username') !== USER || form.get('password') !== PASS) return json(r, 400, { non_field_errors: ['Unable to login with provided credentials.'] });
    if (otp && q.headers['x-seafile-otp'] !== otp) return json(r, 400, { non_field_errors: ['Two factor auth token is missing.'] }, { 'X-Seafile-OTP': 'required' });
    return json(r, 200, { token });
  }
  if (q.headers.authorization !== `Token ${token}`) return json(r, 401, { detail: 'Invalid token' });
  if (u.pathname === '/api2/auth/ping/') return json(r, 200, 'pong');
  if (u.pathname === '/api2/repos/') return json(r, 200, Object.entries(tree).map(([id, l]) => ({ id, name: l.name, encrypted: !!l.encrypted, head_commit_id: idOf(l, '/') })));
  if (u.pathname.endsWith('/sync-batch-move-item/')) {
    const o = JSON.parse(raw), { dirs } = tree[o.src_repo_id];
    for (const n of o.src_dirents) { const from = `${o.src_parent_dir}${n}/`, to = `${o.dst_parent_dir}${n}/`; for (const k of Object.keys(dirs)) if (k.startsWith(from)) { dirs[to + k.slice(from.length)] = dirs[k]; delete dirs[k]; } delete dirs[o.src_parent_dir][n]; dirs[o.dst_parent_dir][n] = null; }
    return json(r, 200, { success: true });
  }
  const [, , , id, what] = u.pathname.replace('/api/v2.1/', '/api2/').split('/'), lib = tree[id], path = u.searchParams.get('p');
  asked.push(u.pathname.split('/').slice(3).join('/') + u.search);
  if (!what && q.method === 'GET') return json(r, 200, { file_count: lib.count ?? 9, root: idOf(lib, '/'), head_commit_id: idOf(lib, '/') });
  if (!what) { opened = form.get('password') === LOCK; return opened ? json(r, 200, 'success') : json(r, 400, { error_msg: 'Incorrect password' }); }
  if (lib.encrypted && !opened) return json(r, 440, { error_msg: 'Library password is needed.' });
  if (what === 'thumbnail') { if (path.endsWith('lenta.jpg')) { if (u.searchParams.get('size') === '1024') await slowPhoto; r.writeHead(200, { 'content-type': 'image/jpeg' }); return r.end(u.searchParams.get('size') === '1024' ? photo : thumb); } if (!path.endsWith('vera.jpg')) return json(r, 400, {}); r.writeHead(200, { 'content-type': 'image/jpeg' }); return r.end(photo); }
  if (what === 'dir' && u.searchParams.get('recursive') && !lib.dirs[path]) return json(r, 404, {});
  if (what === 'dir' && u.searchParams.get('recursive')) return json(r, 200, Object.keys(lib.dirs).filter((p) => p.startsWith(path)).flatMap((p) => entries(lib, p).map((x) => ({ ...x, parent_dir: p === '/' ? p : p.slice(0, -1) }))));
  if (what === 'update-link') return json(r, 200, `http://seafile.invalid/seafhttp/update/${id}`);
  if (what === 'upload-link') return json(r, 200, `http://seafile.invalid/seafhttp/upload/${id}`);
  if (what === 'dir' && (q.method === 'DELETE' || form.get('operation') === 'rename')) {
    const from = `${path}/`, c = path.lastIndexOf('/') + 1, up = path.slice(0, c), to = form.get('newname');
    if (!lib.dirs[from]) return json(r, 404, {});
    for (const k of Object.keys(lib.dirs)) if (k.startsWith(from)) { if (to) lib.dirs[`${up}${to}/${k.slice(from.length)}`] = lib.dirs[k]; delete lib.dirs[k]; }
    delete lib.dirs[up][path.slice(c)]; if (to) lib.dirs[up][to] = null;
    return json(r, 200, { obj_name: to });
  }
  if (what === 'dir' && q.method === 'POST') { const c = path.lastIndexOf('/') + 1, n = freeName(lib.dirs[path.slice(0, c)], path.slice(c)); lib.dirs[path.slice(0, c)][n] = null; lib.dirs[`${path.slice(0, c)}${n}/`] = {}; return json(r, 200, { obj_name: n }); }
  if (what === 'dir') return lib.dirs[path] ? json(r, 200, entries(lib, path)) : json(r, 404, {});
  if (what === 'file' && q.method !== 'GET') {
    const p = path ?? form.get('p'), c = p.lastIndexOf('/') + 1, dir = lib.dirs[p.slice(0, c)], n = p.slice(c);
    if (u.pathname.endsWith('/revert/')) { dir[n] = trashed.get(p); return json(r, 200, { success: true }); }
    if (form.get('operation') === 'create') { const to = freeName(dir, n); dir[to] = ''; return json(r, 200, { obj_name: to }); }
    if (!(n in dir)) return json(r, 404, {});
    if (q.method === 'DELETE') { trashed.set(p, dir[n]); delete dir[n]; return json(r, 200, 'success'); }
    if (form.get('operation') !== 'rename') {
      const into = tree[form.get('dst_repo')].dirs[form.get('dst_dir').replace(/([^/])$/, '$1/')], to = freeName(into, n);
      into[to] = dir[n]; if (form.get('operation') === 'move') delete dir[n]; return json(r, 200, { obj_name: to });
    }
    let to = form.get('newname'); if (to in dir) to = to.replace(/(\.\w+)$/, ' (1)$1');
    dir[to] = dir[n]; delete dir[n]; return json(r, 200, { obj_name: to });
  }
  const cut = path.lastIndexOf('/') + 1, name = path.slice(cut), at = `/seafhttp/files/${links.size}/${encodeURIComponent(name)}`;
  links.set(at, { data: Buffer.from(lib.dirs[path.slice(0, cut)][name]), enc: lib.encrypted });
  json(r, 200, `http://seafile.invalid${at}`);
}).listen(0);
const server = real ?? `http://localhost:${fake.address().port}`;

// Come risponde CapacitorHttp su Android.
let lan = true;
const http = async ({ url, method, headers, data, responseType, dataType }) => {
  if (!lan) throw new Error('timeout');
  if (dataType === 'formData') { const f = new FormData(); for (const e of data) f.append(e.key, e.type === 'base64File' ? new File([Buffer.from(e.value, 'base64')], e.fileName, { type: e.contentType }) : e.value); data = f; headers = {}; }
  const r = await fetch(url, { method, headers, body: data }), b = Buffer.from(await r.arrayBuffer()), type = r.headers.get('content-type') ?? '', s = b.toString();
  const parse = () => { if (/^".*"$/.test(s.trim())) return s.trim().slice(1, -1); try { return JSON.parse(s); } catch { return s; } };
  return { status: r.status, headers: Object.fromEntries(r.headers), data: type.includes('application/json') ? parse() : !r.ok ? s : responseType === 'blob' ? b.toString('base64').replace(/.{76}/g, '$&\n') : s };
};

const browser = await chromium.launch({ executablePath: process.env.PW_EXE }), out = process.argv[2];
// Un PDF di più pagine con immagini pesanti e una foto grande, per l'anteprima.
let pdf, photo, thumb;
{
  const p = await browser.newPage();
  const noise = (w, h) => p.evaluate(async ([w, h]) => { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d'), d = x.createImageData(w, h); for (let i = 0; i < d.data.length; i++) d.data[i] = i % 4 === 3 ? 255 : Math.random() * 255; x.putImageData(d, 0, 0); return c.toDataURL('image/jpeg', 0.9); }, [w, h]);
  photo = Buffer.from((await noise(1600, 1200)).split(',')[1], 'base64'); thumb = Buffer.from((await noise(144, 108)).split(',')[1], 'base64');
  const pages = []; for (let i = 0; i < 8; i++) pages.push(`<div style="break-after:page"><h1>Contratto, pagina ${i + 1}</h1><p>Le parti concordano quanto segue.</p>${i ? `<img width=400 src="${await noise(900, 900)}">` : ''}</div>`);
  await p.setContent(pages.join('')); pdf = await p.pdf(); await p.close();
}
Object.assign(tree.casa.dirs['/'], real ? {} : { 'contratto.pdf': pdf, 'vera.jpg': photo });
const atom = (t, b) => { const h = Buffer.alloc(8); h.writeUInt32BE(b.length + 8); h.write(t, 4); return Buffer.concat([h, b]); };
const films = { 'gita.webm': film, 'rotto.mp4': randomBytes(3e5), 'hevc.mp4': Buffer.concat([atom('ftyp', Buffer.from('isom0000')), atom('mdat', randomBytes(2e5)), atom('moov', Buffer.from('xxxxstsdxxxxxxxxhvc1xxxx'))]), 'vecchio.avi': randomBytes(1e5) };
let sentBytes = 0;
const trashed = new Map();
const disk = {}; // i file del telefono finto
let pdfEdit = () => ({ extracted: [] }), imgEdit = () => ({}); // gli editor finti
let grant = false;
const move = (from, to, bin) => { if (!disk[from]) return { ko: 'GONE' }; if (disk[to]) return { ko: 'EXISTS' }; disk[to] = disk[from]; delete disk[from]; return bin ? { trashed: to, until: Date.now() + 30 * 864e5 } : {}; };
let bins = 0;
const made = new Set(), shared = []; // cartelle vuote create, e cosa si è condiviso
const freeOn = (dir, n) => { let to = `${dir}/${n}`; for (let i = 2; disk[to]; i++) to = `${dir}/${n.replace(/(\.\w+)?$/, ` (${i})$1`)}`; return to; };
const near = (u) => u.startsWith('http://localhost') ? u : u.replace(/^https?:\/\/[^/]+/, server);
let gate = null; // ferma le copie sul telefono finché non si dice
const more = {
  transfer: async ({ path, dir, move: m }) => { await gate?.(path); if (!disk[path]) return { ko: 'GONE' }; const to = freeOn(dir.replace(/\/$/, ''), path.split('/').pop()); disk[to] = disk[path]; if (m) delete disk[path]; return { path: to }; },
  create: ({ dir, name, from }) => { const to = freeOn(dir.replace(/\/$/, ''), name); disk[to] = disk[decodeURI(from.replace('file://', ''))]; return { path: to, size: disk[to].length, time: timeOf(to, 1798732272) }; },
  moveDir: ({ from, to }) => { const a = from.replace(/\/?$/, '/'), b = to.replace(/\/?$/, '/'); for (const k of Object.keys(disk)) if (k.startsWith(a)) { disk[b + k.slice(a.length)] = disk[k]; delete disk[k]; } for (const k of [...made]) if (`${k}/`.startsWith(a)) { made.delete(k); made.add(b.slice(0, -1) + k.slice(a.length - 1)); } return {}; },
  rmdir: ({ path }) => { const a = path.replace(/\/?$/, '/'); if ([...Object.keys(disk), ...made].some((k) => k.startsWith(a))) return { ko: 'FULL_DIR' }; made.delete(a.slice(0, -1)); return {}; },
  mkdir: ({ path }) => { if (made.has(path)) return { ko: 'EXISTS' }; made.add(path); return {}; },
  hidden: () => ({ files: Object.keys(disk).filter((f) => f.includes('/.') && !f.includes('/.trashed-')).map((f) => `-1\t${disk[f].length}\t1700000000\t${f}\n`).join('') }),
  dirs: ({ path, hidden }) => { const p = path.replace(/\/?$/, '/'); return { names: [...new Set([...Object.keys(disk), ...[...made].map((x) => `${x}/`)].filter((x) => x.startsWith(p) && x.slice(p.length).includes('/') && (hidden || !x.slice(p.length).startsWith('.'))).map((x) => x.slice(p.length).split('/')[0]))] }; },
  save: async ({ url, dir, name, size }) => { if (url.includes('.invalid')) return { ko: 'NET' }; const b = Buffer.from(await (await fetch(near(url))).arrayBuffer()); if (b.length !== size) return { ko: 'CUT' }; const to = freeOn(dir.replace(/\/$/, ''), name); disk[to] = b; return { path: to }; },
  write: ({ path, from, size }) => { if (!disk[path]) return { ko: 'GONE' }; if (disk[path].length !== size) return { ko: 'NEWER' }; disk[path] = disk[decodeURI(from.replace('file://', ''))]; return { size: disk[path].length, time: timeOf(path, 0) || 1798732272 - Object.keys(disk).filter((f) => !f.includes('/.') && !f.startsWith('/cache/')).toReversed().indexOf(path) }; },
  send: async ({ path, url, dir }) => { if (url.includes('.invalid') || url.includes('.example')) return { ko: 'NET' }; const f = new FormData(); f.append('parent_dir', dir); f.append('replace', '0'); f.append('file', new Blob([disk[path]]), path.split('/').pop()); const r = await fetch(url, { method: 'POST', body: f }); return r.ok ? { name: (await r.json())[0].name } : { ko: 'SERVER' }; },
};
let clock = null; // le date vere dei file, per le cartelle sincronizzate
const timeOf = (f, other) => { if (!clock) return other; if (!clock.has(disk[f])) clock.set(disk[f], 1798732272 + clock.n++); return clock.get(disk[f]); };
const listing = ({ limit = 1e9, known }) => { const token = `t${Object.keys(disk).join().length}`, all = Object.keys(disk).filter((f) => !f.includes('/.') && !f.startsWith('/cache/')).toReversed(); return known === token ? { same: true, token } : { root: '/storage/emulated/0', token, files: all.slice(0, limit).map((f, i) => `${i}\t${disk[f].length}\t${timeOf(f, 1798732272 - i)}\t${f}\n`).join('') }; };
async function open(native, files = false) {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'it-IT', colorScheme: native ? 'dark' : 'light' }), p = await c.newPage();
  p.setDefaultTimeout(15000);
  p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  if (native) {
    await p.exposeFunction('http', async (o) => { try { return { ok: await http(o) }; } catch (e) { return { ko: e.message }; } });
    await p.exposeFunction('cache', async (m, o) => {
      const at = `/cache/${o.path}`;
      if (m === 'writeFile') disk[at] = Buffer.from(o.data, 'base64');
      if (m === 'appendFile') disk[at] = Buffer.concat([disk[at], Buffer.from(o.data, 'base64')]);
      if (m === 'rmdir') for (const k of Object.keys(disk)) if (k.startsWith(`${at}/`)) delete disk[k];
      if (m === 'downloadFile') { if (o.url.includes('.invalid')) return { ko: 'rete' }; disk[at] = Buffer.from(await (await fetch(o.url)).arrayBuffer()); }
      return m === 'stat' ? { size: disk[at].length } : { uri: `file://${at}` };
    });
    await p.exposeFunction('flow', (m, o) => {
      if (m === 'error') return { error: null };
      if (o.url.includes('.invalid') || !lan) return { ko: 'NET' };
      if (o.url.includes('gita') && links.get(new URL(o.url).pathname).enc) return { ko: 'RANGE' };
      const path = `/_video_/${flows.size}`; flows.set(path, new URL(o.url).pathname); return { path };
    });
    await p.exposeFunction('dav', async ({ url, method, headers, body, file, wait }) => {
      if (!lan) return { ko: 'NET' };
      assert.ok(wait > 0); assert.ok(!file || disk[file], file);
      try { const r = await fetch(url, { method, headers, body: file ? disk[file] : body }); return { status: r.status, data: await r.text(), url: r.url }; } catch { return { ko: 'NET' }; }
    });
    await p.exposeFunction('pdfEdit', (o) => pdfEdit(o)); await p.exposeFunction('imgEdit', (o) => imgEdit(o));
    await p.exposeFunction('askLan', () => { const asked = !lan; lan = true; return { asked }; });
    await p.exposeFunction('device', async (m, o) => (await more[m]?.(o)) ?? (m === 'state' ? { granted: grant, edit: true, trash: true, move: true, hidden: true, write: true, sync: true } : m === 'rename' ? move(o.from, o.to) : m === 'trash' ? move(o.path, o.path.replace(/([^/]+)$/, `.trashed-${++bins}-$1`), true) : m === 'ask' ? { granted: (grant = true) } : m === 'list' ? listing(o) : { data: thumb.toString('base64') }));
    await p.addInitScript((files) => {
      const P = { LocalNotifications: ['createChannel', 'registerActionTypes', 'checkPermissions', 'requestPermissions', 'schedule', 'cancel', 'getDeliveredNotifications', 'removeDeliveredNotificationsById'], Preferences: ['set', 'get', 'keys', 'remove'], App: ['minimizeApp'], Filesystem: ['writeFile', 'appendFile', 'readdir', 'downloadFile', 'stat', 'rmdir'], FileOpen: ['open'], Share: ['share'], LocalNet: ['ask'], Arrivals: ['state', 'list'], Update: ['check', 'apply', 'ready'], CapacitorHttp: ['request'], SystemBars: ['setStyle'] };
      if (!localStorage.getItem('apk-vecchio')) P.Video = ['open', 'error'];
      if (files) P.DeviceFiles = ['state', 'ask', 'list', 'thumb', 'rename', 'trash', 'transfer', 'mkdir', 'dirs', 'hidden', 'save', 'send', 'write', 'create', 'moveDir', 'rmdir'];
      if (!localStorage.getItem('apk-vecchio')) Object.assign(P, { FileWork: ['show', 'end'], Dav: ['request'] });
      if (files && !localStorage.getItem('senza-pdf')) P.PdfEdit = P.ImgEdit = ['state', 'edit'];
      window.androidBridge = {}; window.lists = 0;
      window.Capacitor = {
        convertFileSrc: (f) => `/_capacitor_file_${f.replace('file://', '')}`,
        PluginHeaders: Object.entries(P).map(([name, ms]) => ({ name, methods: [...ms.map((n) => ({ name: n, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener' }] })),
        nativeCallback: (pl, m, o, cb) => { if (pl === 'FileWork') window.workCall = cb; return 'x'; },
        nativePromise: async (pl, m, o) => {
          if (pl === 'CapacitorHttp') { const r = await window.http(o); if (r.ko) throw new Error(r.ko); return r.ok; }
          if (pl === 'PdfEdit') { if (m === 'state') return { installed: !window.noPdf }; window.pdfAsked = o; const r = await window.pdfEdit(o); return { id: o.id, ...r }; }
          if (pl === 'ImgEdit') { if (m === 'state') return { installed: !window.noImg }; window.imgAsked = o; return { id: o.id, ...await window.imgEdit(o) }; }
          if (pl === 'DeviceFiles') { const r = await window.device(m, o ?? {}); if (r.ko) throw Object.assign(new Error('x'), { code: r.ko }); if (r.files && m === 'list' && !o.limit) window.lists++; return r; }
          if (pl === 'Filesystem' && /^(writeFile|appendFile|downloadFile|stat|rmdir)$/.test(m)) { const r = await window.cache(m, o); if (r?.ko) throw new Error(r.ko); return r; }
          if (pl === 'Share' && m === 'share') { (window.shared ??= []).push(o); return {}; }
          if (pl === 'Video') { const r = await window.flow(m, o); if (r.ko) throw Object.assign(new Error('SocketTimeoutException'), { code: r.ko }); return r; }
          if (pl === 'Dav') { const r = await window.dav(o); if (r.ko) throw Object.assign(new Error('x'), { code: r.ko }); return r; }
          if (pl === 'FileWork') { (window.work ??= []).push([m, o]); return { shown: true }; }
          if (pl === 'FileOpen') { (window.openedFiles ??= []).push(o); return {}; }
          if (pl === 'LocalNet') return window.askLan();
          return { keys: [], value: null, display: 'granted', notifications: [], files: [], items: [], except: [], on: false, granted: false, status: 'none' };
        },
      };
    }, files);
  }
  await p.goto(`http://localhost:${site.address().port}/`); await p.waitForSelector('.empty');
  p.shot = (n) => out && p.screenshot({ path: `${out}/${n}.png` });
  p.stored = () => p.evaluate(() => new Promise((ok) => { const r = indexedDB.open('dafare'); r.onsuccess = () => { const t = r.result.transaction(['files', 'blobs']), f = t.objectStore('files').getAll(), b = t.objectStore('blobs').getAll(); t.oncomplete = async () => { r.result.close(); ok(await Promise.all(f.result.map(async (x) => { const bl = b.result.find((y) => y.id === x.id)?.blob; return { ...x, hash: bl && [...new Uint8Array(await crypto.subtle.digest('SHA-256', await bl.arrayBuffer()))].join() }; }))); }; }; }));
  await p.click('#tabs [data-view=dossier]'); await p.click('#manage-folders'); await p.fill('#folder-name', 'Lavoro'); await p.press('#folder-name', 'Enter'); await p.waitForSelector('#folder-list li'); await p.click('#close-folders');
  await p.click('.open-folder:has-text("Lavoro")'); await p.click('#p-file'); await p.waitForSelector('#d-list .empty');
  return p;
}
const sha = async (b) => new Uint8Array(await crypto.subtle.digest('SHA-256', Buffer.from(b))).join();
const login = async (p, pass = PASS) => { if (await p.isVisible('#join-seafile')) await p.click('#join-seafile'); await p.fill('#s-server', `${server}/library/abc/Casa/`); await p.fill('#s-user', USER); await p.fill('#s-password', pass); await p.click('#sea-ok'); };
const err = (p, t) => p.waitForSelector(`#sea-error:has-text("${t}")`);

const idle = (p) => p.waitForFunction(() => !localStorage.getItem('coda')); // la coda ha finito
const sea = async (p) => { await p.click('#d-file'); await p.click('#at-sea'); };
/* ---------- cartelle sincronizzate ---------- */
async function syncTest() {
  clock = Object.assign(new Map(), { n: 1 }); cors = true; opened = false; grant = true; otp = null; lan = true;
  for (const k of Object.keys(disk)) delete disk[k];
  const C = tree.casa.dirs; C['/'].Cantiere = null; C['/Cantiere/'] = { 'a.txt': 'alfa', 'b.txt': 'beta', Foto: null, '.nascosto': 'x' }; C['/Cantiere/Foto/'] = { 'uno è.txt': 'uno', vuota: null }; C['/Cantiere/Foto/vuota/'] = {};
  const w = await open(true, true), title = (t) => w.waitForSelector(`#sync-title:text-is("${t}")`), rows = async () => (await w.locator('#sync-list .pick-text').allTextContents()), closed = () => w.waitForSelector('#sync', { state: 'hidden' });
  const row = (t) => w.locator(`#d-list .file:has(.title:text-is("${t}"))`), dir = (t) => w.locator(`#d-list .dir:has(.title:text-is("${t}"))`), check = async () => { await w.click('#link-check'); await w.waitForSelector('#link-state:text("controllata")'); }, go = async () => { await w.click('#sync-go'); await closed().catch(async (e) => { console.log(await w.textContent('#sync')); console.log(w.errs); await w.shot('ko'); throw e; }); await idle(w); };
  const say = (t) => w.waitForSelector(`#toast-text:text-is("${t}")`);
  await sea(w); await login(w); await w.waitForSelector('#sea-list li:has-text("Casa & lavoro")'); await w.click('#sea-close');
  // si aggiunge: niente si scarica senza dirlo
  const pickDir = async (...names) => { await w.click('#d-sync'); for (const n of names) await w.click(`#dest-list button:has-text("${n}")`); await w.click('#dest-go'); };
  await w.click('#d-sync'); await w.click('#to-sea'); await w.click('#dest-list button:has-text("Casa")'); await w.click('#dest-list button:has-text("Cantiere")'); await w.waitForSelector('#dest-path:text("Cantiere")'); await w.click('#dest-go');
  await title('Novità su Seafile'); assert.deepEqual((await rows()).sort(), ['Foto / vuotaCartella nuova', 'Foto / uno è.txtFile nuovo · 3 byte', 'a.txtFile nuovo · 4 byte', 'b.txtFile nuovo · 4 byte'].sort()); await w.waitForTimeout(250); await w.shot('sync-proposta');
  await go(); await row('a.txt').waitFor(); await dir('Foto').waitFor(); assert.match(await w.textContent('#link-where'), /^Sincronizzata con Seafile \/ Casa & lavoro \/ Cantiere$/); assert.equal((await w.stored()).find((f) => f.name === 'a.txt').hash, await sha('alfa')); await w.waitForTimeout(600); assert.equal(await w.isVisible('#sync'), false); await w.shot('sync-cartella');
  // cartella nuova qui: chiede, e si può dire solo qui
  const mk = async (n) => { await w.click('#d-mkdir'); await w.fill('#mk-name', n); await w.click('#mk-go'); };
  await mk('Atti'); await title('Replicare anche su Seafile?'); assert.deepEqual(await rows(), ['AttiCartella nuova']); await go(); await say('Replicato su Seafile'); assert.ok('Atti' in C['/Cantiere/']);
  await mk('Privata'); await title('Replicare anche su Seafile?'); await w.click('#sync-skip'); await closed(); assert.ok(!('Privata' in C['/Cantiere/'])); await w.waitForTimeout(600); assert.equal(await w.isVisible('#sync'), false);
  // rinominare e spostare un file e una cartella
  const mark = async (...names) => { await w.click('#d-mark'); for (const n of names) await row(n).locator('.tick').check(); };
  await mark('b.txt'); await w.click('#m-move'); await w.selectOption('#b-dir', { label: '\u2003Atti' }); await w.click('#bulk-go'); await title('Replicare anche su Seafile?'); assert.deepEqual(await rows(), ['Atti / b.txtSpostato o rinominato. Era b.txt']); await go(); await w.click('#m-end'); assert.equal(C['/Cantiere/Atti/']['b.txt'], 'beta'); assert.ok(!('b.txt' in C['/Cantiere/']));
  await dir('Foto').locator('button').click(); await w.click('#dir-rename'); await w.fill('#mk-name', 'Immagini'); await w.click('#mk-go'); await title('Replicare anche su Seafile?'); await go(); assert.equal(C['/Cantiere/Immagini/']['uno è.txt'], 'uno'); assert.ok(!C['/Cantiere/Foto/']);
  await w.click('#dir-move'); await w.selectOption('#b-dir', { label: '\u2003Atti' }); await w.click('#bulk-go'); await title('Replicare anche su Seafile?'); await go(); assert.equal(C['/Cantiere/Atti/Immagini/']['uno è.txt'], 'uno'); assert.ok(C['/Cantiere/Atti/Immagini/vuota/']); await w.click('#dir-up'); await w.click('#dir-up');
  // un file nuovo e una nota modificata
  await w.click('#d-note'); await w.fill('#note-name', 'Verbale è'); await w.fill('#note-text', 'ciao'); await w.click('#note-end'); await title('Replicare anche su Seafile?'); assert.deepEqual(await rows(), ['Verbale è.mdFile nuovo · 4 byte']); await go(); assert.equal(String(C['/Cantiere/']['Verbale è.md']), 'ciao');
  const edit = async (n, t) => { await row(n).locator('.file-main').click(); await w.click('#note-view button:has-text("Testo")'); await w.fill('#note-text', t); await w.click('#note-end'); };
  await edit('Verbale è.md', 'ciao 2'); await title('Replicare anche su Seafile?'); await w.click('#sync-later'); await closed(); await w.waitForSelector('#link-push:text("Da replicare (1)")'); await row('Verbale è.md').locator(':text("Modificato qui, non ancora su Seafile")').waitFor(); await w.shot('sync-in-attesa');
  await w.click('#link-push'); await go(); assert.equal(String(C['/Cantiere/']['Verbale è.md']), 'ciao 2');
  // novità di là: modificato, nuovo, spostato, tolto
  C['/Cantiere/']['a.txt'] = 'alfa nuova'; C['/Cantiere/']['nuovo.txt'] = 'n'; C['/Cantiere/']['b.txt'] = 'beta'; delete C['/Cantiere/Atti/']['b.txt']; delete C['/Cantiere/Atti/Immagini/']['uno è.txt'];
  await check(); await w.waitForSelector('#link-pull:text("Vedi le novità (4)")'); await w.click('#link-pull'); await title('Novità su Seafile'); assert.deepEqual((await rows()).sort(), ['Atti / Immagini / uno è.txtNon c’è più su Seafile. Si elimina anche qui', 'a.txtModificato su Seafile · 10 byte', 'b.txtSpostato o rinominato su Seafile. Era Atti / b.txt', 'nuovo.txtFile nuovo · 1 byte']); await w.waitForTimeout(200); await w.shot('sync-novita');
  await w.locator('#sync-list li:has-text("nuovo.txt") .tick').uncheck(); await go(); await row('b.txt').waitFor(); assert.equal((await w.stored()).find((f) => f.name === 'a.txt' && !f.gone).hash, await sha('alfa nuova')); assert.equal(await row('nuovo.txt').count(), 0); assert.ok((await w.stored()).find((f) => f.name === 'uno è.txt').gone);
  await w.click('#link-pull'); await w.click('#sync-skip'); await closed(); await check(); await w.waitForSelector('#link-state:text("Nessuna novità")'); await w.click('#link-skipped:text("esclusi (2)")'); await w.click('#link-pull:text("(1)")'); await go(); await row('nuovo.txt').waitFor(); await w.click('#link-push:text("Da replicare (1)")'); await w.click('#sync-skip'); await closed();
  // cambiato dai due lati: si sceglie, e il più nuovo di là non si sovrascrive da solo
  C['/Cantiere/']['Verbale è.md'] = 'da là'; await edit('Verbale è.md', 'da qui'); await title('Replicare anche su Seafile?'); await go(); await w.waitForSelector('#toast-text:text("è cambiato")'); assert.equal(C['/Cantiere/']['Verbale è.md'], 'da là'); await w.click('#queue'); await w.waitForSelector('#jobs-list li:first-child .late:text("è cambiato")'); await w.shot('coda-errore'); await w.click('#jobs-end'); await w.waitForSelector('#queue', { state: 'hidden' });
  await row('Verbale è.md').locator('.differs:has-text("È cambiato sia qui sia su Seafile")').waitFor(); await w.shot('sync-conflitto'); await row('Verbale è.md').locator('.chip:text("Quello di qui")').click(); await title('Replicare anche su Seafile?'); assert.equal((await rows()).length, 1); await go(); assert.equal(String(C['/Cantiere/']['Verbale è.md']), 'da qui');
  C['/Cantiere/']['Verbale è.md'] = 'di nuovo là'; await edit('Verbale è.md', 'di nuovo qui'); await title('Replicare anche su Seafile?'); await w.click('#sync-later'); await check(); await row('Verbale è.md').locator('.chip:text("Quello su Seafile")').click(); await title('Novità su Seafile'); await go(); assert.equal((await w.stored()).find((f) => f.name === 'Verbale è.md').hash, await sha('di nuovo là')); await w.waitForTimeout(500); assert.equal(await w.isVisible('#sync'), false);
  // eliminare: un file, e una cartella intera
  await w.click('[aria-label="Elimina: nuovo.txt"]'); await title('Replicare anche su Seafile?'); assert.deepEqual(await rows(), ['nuovo.txtTolto da qui. Va nel cestino di Seafile']); await w.waitForTimeout(200); await w.shot('sync-elimina'); await go(); assert.ok(!('nuovo.txt' in C['/Cantiere/']));
  await dir('Atti').locator('button').click(); await w.click('#dir-del'); await w.click('#both-yes'); await title('Replicare anche su Seafile?'); assert.equal((await rows()).length, 1); await go(); assert.ok(!('Atti' in C['/Cantiere/'])); assert.equal(C['/Cantiere/']['a.txt'], 'alfa nuova');
  // riaprendo l'app lo stato resta, e senza rete non si propone niente
  const open_ = async () => { await w.reload(); await w.click('#tabs [data-view=dossier]'); await w.click('.open-folder:has-text("Lavoro")'); await w.click('#p-file'); await dir('Cantiere').waitFor(); };
  C['/Cantiere/']['c.txt'] = 'c'; await open_(); await dir('Cantiere').locator(':text("1 novità su Seafile")').waitFor(); await w.shot('sync-elenco'); lan = false; await dir('Cantiere').locator('button').click(); await w.click('#link-check'); await w.waitForSelector('#link-state:text("non risponde")'); lan = true;
  // la cartella sparisce di là: non si elimina niente qui, e si può ricollegare
  C['/Altro/'] = C['/Cantiere/']; delete C['/Cantiere/']; delete C['/'].Cantiere; C['/'].Altro = null; for (const k of Object.keys(C)) if (k.startsWith('/Cantiere/')) delete C[k]; await w.click('#link-check'); await w.waitForSelector('#link-state:text("non è più al suo posto")'); assert.equal(await w.isVisible('#link-pull'), false);
  await w.click('#link-find'); await w.click('#to-sea'); await w.click('#dest-list button:has-text("Casa")'); await w.click('#dest-list button:has-text("Altro")'); await w.waitForSelector('#dest-path:text("Altro")'); await w.click('#dest-go'); await w.waitForSelector('#link-state:text("1 novità su Seafile")'); await w.click('#link-off'); await w.click('#both-yes'); await w.waitForSelector('#d-link', { state: 'hidden' }); assert.equal(await row('a.txt').count(), 1);
  await w.click('#dir-del'); await w.click('#both-yes'); await w.waitForSelector('#dir-name', { state: 'hidden' }); assert.equal(C['/Altro/']['a.txt'], 'alfa nuova');
  // la stessa cosa con una cartella del telefono
  const T = '/storage/emulated/0/Documents/'; Object.assign(disk, { [`${T}Casa/uno.txt`]: Buffer.from('uno'), [`${T}Casa/Sotto/due.txt`]: Buffer.from('due'), [`${T}altro.txt`]: Buffer.from('x') });
  await w.click('#d-sync'); await w.click('#to-phone'); await w.click('#dest-list button:has-text("Documents")'); await w.click('#dest-list button:has-text("Casa")'); await w.waitForSelector('#dest-path:text("Casa")'); await w.click('#dest-go'); await title('Novità sul telefono'); await go(); await row('uno.txt').waitFor();
  await w.click('#d-note'); await w.fill('#note-name', 'Nota'); await w.fill('#note-text', 'ciao'); await w.click('#note-end'); await title('Replicare anche sul telefono?'); await go(); assert.equal(String(disk[`${T}Casa/Nota.md`]), 'ciao');
  await dir('Sotto').locator('button').click(); await w.click('#dir-rename'); await w.fill('#mk-name', 'Nuovo'); await w.click('#mk-go'); await title('Replicare anche sul telefono?'); await go(); assert.equal(String(disk[`${T}Casa/Nuovo/due.txt`]), 'due'); await w.click('#dir-del'); await w.click('#both-yes'); await title('Replicare anche sul telefono?'); await go(); assert.ok(!disk[`${T}Casa/Nuovo/due.txt`]); assert.ok(disk[`${T}altro.txt`]);
  await edit('Nota.md', 'ciao 2'); await title('Replicare anche sul telefono?'); await go(); assert.equal(String(disk[`${T}Casa/Nota.md`]), 'ciao 2'); disk[`${T}Casa/Nota.md`] = Buffer.from('dal telefono'); disk[`${T}Casa/tre.txt`] = Buffer.from('tre'); await w.click('#link-check'); await w.click('#link-pull:text("(2)")'); await go(); await row('tre.txt').waitFor(); assert.equal((await w.stored()).find((f) => f.name === 'Nota.md').hash, await sha('dal telefono'));
  await check(); await w.waitForSelector('#link-state:text("Nessuna novità")'); await w.shot('sync-telefono'); assert.deepEqual(w.errs, []); await w.close(); console.log('ok cartelle sincronizzate');
}
// La coda: più operazioni insieme, a che punto sono, ferma, togli, riprova, annulla, e cosa resta se l'app si chiude.
async function queueTest() {
  for (const k of Object.keys(disk)) delete disk[k];
  const T = '/storage/emulated/0/Partenza/', A = '/storage/emulated/0/Arrivo/', B = '/storage/emulated/0/Baule/';
  for (const n of [1, 2, 3, 4]) disk[`${T}file ${n}.txt`] = Buffer.from(`testo ${n}`);
  disk[`${A}x.txt`] = disk[`${B}x.txt`] = Buffer.from('x'); grant = true;
  let pass; const held = []; gate = (path) => new Promise((r) => { held.push(path); pass = r; });
  const until = async (n) => { for (let i = 0; held.length < n; i++) { assert.ok(i < 200, `fermo a ${held.length}`); await new Promise((r) => setTimeout(r, 25)); } };
  const w = await open(true, true), bar = (t) => w.waitForSelector(`#queue-text:text("${t}")`), lines = () => w.locator('#jobs-list li').allTextContents();
  const copy = async (names, to, how = 'copy') => { for (const n of names) await w.click(`#sea-list label:has-text("file ${n}.txt")`); await w.click(`#sea-${how}`); await w.waitForSelector('#dest-path:has-text("Telefono")'); while (await w.textContent('#dest-path') !== 'Telefono') await w.click('#dest-up'); await w.click(`#dest-list .sea-dir:has-text("${to}")`); await w.waitForSelector(`#dest-path:text-is("Telefono / ${to}")`); await w.click('#dest-go'); await w.waitForSelector('#dest', { state: 'hidden' }); };
  await w.click('#d-file'); await w.click('#at-phone'); await w.click('.sea-dir:has-text("Partenza")');
  await copy([1, 2, 3], 'Arrivo'); await until(1); await bar('1 di 3 · file 1.txt'); assert.equal(await w.locator('#sea-form #queue').count(), 1); assert.match(await w.textContent('#queue-title'), /^Copio 3 file in Telefono \/ Arrivo$/); await w.shot('coda-finestra');
  await copy([4], 'Baule'); await bar('2 operazioni in corso'); pass(); await until(2); await bar('2 di 3 · file 2.txt'); assert.ok(Math.abs(await w.evaluate(() => document.querySelector('#queue-bar').value) - 1 / 3) < .01);
  await w.click('#sea-close'); await w.waitForSelector('#queue-home #queue'); await w.shot('coda-banner'); await w.waitForTimeout(600);
  assert.deepEqual((await w.evaluate(() => window.work)).at(-1), ['show', { title: 'Copio 3 file in Telefono / Arrivo', text: '2 di 3 · file 2.txt (7 byte) · 2 operazioni in corso', done: 1, total: 3 }]);
  // l'elenco: si toglie quella in attesa, si ferma quella in corso dopo il suo file
  await w.click('#queue'); assert.equal((await lines()).length, 2); await w.shot('coda-elenco'); await w.click('#jobs-list button:text-is("Togli")'); await w.click('#jobs-list button:text-is("Ferma")'); await w.waitForSelector('#jobs-list :text("Mi fermo dopo questo file")'); pass(); await idle(w);
  await w.waitForSelector('#jobs-list :text("Fermata")'); assert.ok(disk[`${A}file 2.txt`]); assert.ok(!disk[`${A}file 3.txt`]); assert.ok(!disk[`${B}file 4.txt`]); assert.equal(held.length, 2);
  assert.equal((await w.evaluate(() => window.work)).at(-1)[0], 'end');
  await w.click('#jobs-list button:text-is("Annulla")'); await idle(w); assert.ok(!disk[`${A}file 1.txt`] && !disk[`${A}file 2.txt`] && disk[`${T}file 1.txt`]); await w.click('#jobs-clear'); assert.equal((await lines()).length, 0); await w.click('#jobs-end');
  // un file che non si riesce a copiare: resta scritto e si riprova solo quello
  await w.click('#d-file'); await w.click('#at-phone'); await w.click('.sea-dir:has-text("Partenza")'); held.length = 0; gate = async (path) => { held.push(path); if (path.endsWith('2.txt')) delete disk[path]; }; await copy([1, 2], 'Arrivo'); await idle(w); await w.click('#sea-close'); gate = null; disk[`${T}file 2.txt`] = Buffer.from('testo 2');
  assert.match(await w.textContent('#queue-title'), /non è riuscita/); await w.shot('coda-problema'); await w.click('#queue'); await w.click('#jobs-list button:text-is("Riprova")'); await idle(w); assert.ok(disk[`${A}file 1.txt`] && disk[`${A}file 2.txt`]); assert.equal(Object.keys(disk).filter((k) => k.startsWith(A) && !k.includes('/.')).length, 3);
  // "Ferma" dalla notifica, e l'app chiusa a metà
  gate = (path) => new Promise((r) => { held.push(path); pass = r; }); held.length = 0; await w.click('#d-file'); await w.click('#at-phone'); await w.click('.sea-dir:has-text("Partenza")'); await copy([3, 4], 'Baule'); await until(1); await bar('1 di 2'); await w.evaluate(() => window.workCall({})); await bar('Mi fermo'); pass(); await idle(w); assert.ok(disk[`${B}file 3.txt`] && !disk[`${B}file 4.txt`]);
  await copy([4], 'Baule'); await until(2); await w.reload(); gate = null; pass(); await w.waitForSelector('#queue:has-text("non è riuscita")'); await w.click('#queue'); assert.match((await lines())[0], /Copio 1 file in Telefono \/ Baule.*Interrotta/); await w.click('#jobs-end'); await w.waitForSelector('#queue', { state: 'hidden' });
  await w.reload(); await w.waitForTimeout(300); assert.equal(await w.isVisible('#queue'), false); assert.deepEqual(w.errs, []); await w.close(); console.log('ok coda');
}
// Nextcloud accanto a Seafile. Con NEXTCLOUD=http://… usa un server vero (utente NC_USER, password NC_PASS), in una cartella di prova.
async function cloudTest() {
  const vero = process.env.NEXTCLOUD, N_USER = process.env.NC_USER ?? 'me', N_PASS = process.env.NC_PASS ?? 'prova-nc', nc = fakeCloud({ user: N_USER, pass: N_PASS, photo: () => photo }), base = vero ?? nc.url();
  const h = { Authorization: `Basic ${Buffer.from(`${N_USER}:${N_PASS}`).toString('base64')}` }, dav = `${base}/remote.php/dav/files/${vero ? N_USER : 'me%20uno'}`, at = (q) => dav + q.split('/').map(encodeURIComponent).join('/');
  const put = async (q, b) => assert.ok((await fetch(at(q), { method: 'PUT', headers: h, body: b })).ok), mk = async (q) => assert.equal((await fetch(at(q), { method: 'MKCOL', headers: h })).status, 201), get = async (q) => { const r = await fetch(at(q), { headers: h }); return r.ok ? Buffer.from(await r.arrayBuffer()) : null; }, there = async (q) => (await fetch(at(q), { method: 'PROPFIND', headers: { ...h, Depth: '0' } })).ok, kill = (q) => fetch(at(q), { method: 'DELETE', headers: h });
  await kill('/Prova è #1'); await mk('/Prova è #1'); await mk('/Prova è #1/Sotto 100%'); await put('/Prova è #1/nota è.txt', 'ciao mondo'); await put('/Prova è #1/foto.jpg', photo); await put('/Prova è #1/Sotto 100%/dentro.txt', 'dentro'); await put('/Prova è #1/gita.webm', film);
  const T = '/storage/emulated/0/Documents/'; for (const k of Object.keys(disk)) delete disk[k]; disk[`${T}dal telefono.txt`] = Buffer.from('telefono'); grant = true; lan = true; otp = null; cors = true; gate = null;
  const w = await open(true, true); w.setDefaultTimeout(6000); w.on('console', (m) => process.env.PARLA && console.log(m.text())); const R = '/Prova è #1/', row = (t) => w.locator(`#sea-list li:has-text("${t}")`), dir = (t) => w.click(`.sea-dir:has-text("${t}")`), did = async (t) => { await idle(w); await w.waitForSelector(`#sea-did-text:has-text("${t}")`).catch(async (e) => { console.log(await w.textContent('#sea-form .actions'), await w.textContent('#sea-error')); throw e; }); };
  const enter = async (pass) => { await w.fill('#s-server', `${base}/index.php/apps/files/files?dir=/`); await w.fill('#s-user', N_USER); await w.fill('#s-password', pass); await w.click('#sea-ok'); };
  await sea(w); await w.waitForSelector('#sea-empty:text("Collega un servizio")'); await w.shot('cloud-vuoto'); await w.click('#join-nextcloud'); assert.equal(await w.isVisible('#s-more'), false); await w.shot('nextcloud-accesso'); await enter('sbagliata'); await err(w, 'password per app');
  if (!vero) { nc.two = true; await enter(N_PASS); await err(w, 'password per app'); nc.two = false; }
  await enter(N_PASS); await row('Nextcloud').waitFor(); const kept = await w.evaluate(() => localStorage.getItem('nextcloud')); assert.ok(!kept.includes(N_PASS) && JSON.parse(kept).own); assert.equal(await w.isVisible('#join-seafile'), true); assert.equal(await w.isVisible('#join-nextcloud'), false);
  // accanto a Seafile, e se uno non risponde resta l'altro
  await login(w); await row('Casa & lavoro').waitFor(); assert.equal(await row('Nextcloud').count(), 1); assert.equal(await w.isVisible('#sea-join'), false); await w.shot('cloud-due');
  if (!vero) { nc.down = 503; await w.click('#at-phone'); await w.click('#at-sea'); await err(w, 'Nextcloud: Il server è in manutenzione'); assert.equal(await row('Casa & lavoro').count(), 1); assert.equal(await row('Nextcloud').count(), 0); nc.down = 0; await w.click('#at-phone'); await w.click('#at-sea'); await row('Nextcloud').waitFor(); }
  // sfogliare, anteprima, aggiungere
  await dir('Nextcloud'); await dir('Prova è #1'); await row('nota è.txt').waitFor(); assert.equal(await w.locator('#sea-list li').count(), 4); await row('foto.jpg').locator('img').waitFor(); await w.shot('nextcloud-cartella');
  await w.evaluate(() => document.querySelector('#sea-list label').scrollIntoView()); { const b = await row('nota è.txt').locator('label').boundingBox(); await w.mouse.move(b.x + 150, b.y + b.height / 2); await w.mouse.down(); await w.waitForSelector('#peek pre:has-text("ciao mondo")'); await w.mouse.up(); await w.click('#peek-close'); await w.waitForSelector('#peek', { state: 'hidden' }); }
  await row('nota è.txt').locator('input').check(); await row('foto.jpg').locator('input').check(); await w.click('#sea-ok'); await w.waitForSelector('#sea', { state: 'hidden' }); await idle(w); await w.waitForSelector('#d-list .file:nth-child(2)'); const f = (await w.stored()).find((x) => x.name === 'nota è.txt'); assert.match(f.src.repo, /^nc-[0-9a-f]{16}$/); assert.equal(f.src.path, `${R}nota è.txt`); assert.ok(f.src.id); assert.equal(f.hash, await sha('ciao mondo'));
  await w.waitForSelector('#d-list :text("Nextcloud / Prova è #1")'); await w.shot('nextcloud-aggiunti');
  // ricerca in tutti e due
  await w.click('#d-file'); await w.click('#at-sea'); await row('Nextcloud').waitFor(); await w.fill('#sea-find', 'dentro'); await row('dentro.txt').waitFor(); await w.waitForSelector('#sea-list :text("Nextcloud / Prova è #1 / Sotto 100%")'); await w.fill('#sea-find', 'dati'); await row('dati.json').waitFor(); await w.fill('#sea-find', '');
  // originali: rinomina, sposta, copia, elimina, annulla
  await dir('Nextcloud'); await dir('Prova è #1'); await row('nota è.txt').locator('input').check(); await w.click('#sea-name'); await w.selectOption('#b-mode', 'add'); await w.fill('#b-before', 'x '); await w.click('#bulk-go'); await did('Rinominati 1 file'); assert.equal(String(await get(`${R}x nota è.txt`)), 'ciao mondo'); await w.click('#sea-did-undo'); await did('Nomi di prima'); assert.ok(await there(`${R}nota è.txt`)); await w.click('#sea-none');
  await row('nota è.txt').locator('input').check(); await w.click('#sea-copy'); await w.click('#dest-go'); await did('Copiati 1 file'); assert.ok(await there(`${R}nota è (1).txt`)); await w.click('#sea-did-undo'); await did('Tutto come prima'); assert.ok(!await there(`${R}nota è (1).txt`));
  await row('nota è.txt').locator('input').check(); await w.click('#sea-move'); await w.click('#dest-list .sea-dir:has-text("Sotto")'); await w.waitForSelector('#dest-path:text-is("Nextcloud / Prova è #1 / Sotto 100%")'); await w.click('#dest-go'); await did('Spostati 1 file'); assert.ok(await there(`${R}Sotto 100%/nota è.txt`)); assert.equal((await w.stored()).find((x) => x.id === f.id).src.path, `${R}Sotto 100%/nota è.txt`); await w.click('#sea-did-undo'); await did('Tutto come prima'); assert.ok(await there(`${R}nota è.txt`));
  await row('nota è.txt').locator('input').check(); await w.click('#sea-del'); assert.match(await w.textContent('#bulk-text'), /su Nextcloud spariscono.*cestino del server/); await w.click('#bulk-go'); await did('Eliminati 1 file'); assert.ok(!await there(`${R}nota è.txt`)); await w.click('#sea-did-undo'); await did('Ripristinati 1 file'); assert.equal(String(await get(`${R}nota è.txt`)), 'ciao mondo');
  await w.click('#sea-mk'); await w.fill('#mk-name', 'Nuova'); await w.click('#mk-go'); await w.waitForSelector('#mk', { state: 'hidden' }); assert.ok(await there(`${R}Nuova`));
  // tra i due servizi, e con il telefono
  await row('nota è.txt').locator('input').check(); await w.click('#sea-copy'); await w.click('#to-sea'); await w.click('#dest-list .sea-dir:has-text("Casa")'); await w.waitForSelector('#dest-path:text-is("Casa & lavoro")'); await w.click('#dest-go'); await did('Copiati 1 file'); assert.equal(String(tree.casa.dirs['/']['nota è.txt']), 'ciao mondo'); await w.click('#sea-did-undo'); await did('Tutto come prima');
  await row('nota è.txt').locator('input').check(); await w.click('#sea-copy'); await w.click('#to-phone'); await w.click('#dest-list .sea-dir:has-text("Documents")'); await w.waitForSelector('#dest-path:text-is("Telefono / Documents")'); await w.click('#dest-go'); await did('Copiati 1 file'); assert.equal(String(disk[`${T}nota è.txt`]), 'ciao mondo');
  await w.click('#at-phone'); await dir('Documents'); await row('dal telefono.txt').locator('input').check(); await w.click('#sea-move'); await w.click('#to-sea'); await w.click('#dest-list .sea-dir:has-text("Nextcloud")'); await w.click('#dest-list .sea-dir:has-text("Prova")'); await w.waitForSelector('#dest-path:text-is("Nextcloud / Prova è #1")'); await w.click('#dest-go'); await did('Spostati 1 file'); assert.equal(String(await get(`${R}dal telefono.txt`)), 'telefono'); assert.ok(!disk[`${T}dal telefono.txt`]); await w.click('#sea-close');
  // l'originale cambia: si vede aprendo la relazione
  await put(`${R}nota è.txt`, 'ciao mondo nuovo'); await w.click('#d-back'); await w.click('.open-folder:has-text("Lavoro")'); await w.click('#p-file'); await w.waitForSelector('#d-list .differs'); await w.locator('#d-list .differs .chip, #d-list li:has-text("nota è") .chip:has-text("Aggiorna")').first().click(); await idle(w); await w.waitForFunction(() => !document.querySelector('#d-list .differs')); assert.equal((await w.stored()).find((x) => x.id === f.id).hash, await sha('ciao mondo nuovo'));
  // cartella sincronizzata
  const title = (t) => w.waitForSelector(`#sync-title:text-is("${t}")`), go = async () => { await w.click('#sync-go'); await w.waitForSelector('#sync', { state: 'hidden' }); await idle(w); }, item = (t) => w.locator(`#d-list .file:has(.title:text-is("${t}"))`);
  await w.click('#d-sync'); await w.click('#to-sea'); await w.click('#dest-list button:has-text("Nextcloud")'); await w.click('#dest-list button:has-text("Prova")'); await w.click('#dest-list button:has-text("Sotto")'); await w.waitForSelector('#dest-path:text("Sotto 100%")'); await w.click('#dest-go'); await title('Novità su Nextcloud'); await go(); await item('dentro.txt').waitFor(); assert.match(await w.textContent('#link-where'), /^Sincronizzata con Nextcloud \/ Prova è #1 \/ Sotto 100%$/); await w.shot('nextcloud-sincronizzata');
  await w.click('#d-mkdir'); await w.fill('#mk-name', 'Atti'); await w.click('#mk-go'); await title('Replicare anche su Nextcloud?'); await go(); assert.ok(await there(`${R}Sotto 100%/Atti`));
  await w.click('#d-note'); await w.fill('#note-name', 'Verbale è'); await w.fill('#note-text', 'uno'); await w.click('#note-end'); await title('Replicare anche su Nextcloud?'); await go(); assert.equal(String(await get(`${R}Sotto 100%/Verbale è.md`)), 'uno');
  await put(`${R}Sotto 100%/Verbale è.md`, 'di là'); await put(`${R}Sotto 100%/Atti/altro.txt`, 'altro'); if (!vero) nc.noInfinity = true; await w.click('#link-check'); await w.click('#link-pull:text("(2)")'); await title('Novità su Nextcloud'); await go(); assert.equal((await w.stored()).find((x) => x.name === 'Verbale è.md').hash, await sha('di là')); assert.ok((await w.stored()).some((x) => x.name === 'altro.txt'));
  await w.locator('#d-list .dir:has-text("Atti") button').first().click(); await w.click('#dir-del'); await w.click('#both-yes'); await title('Replicare anche su Nextcloud?'); await go(); assert.ok(!await there(`${R}Sotto 100%/Atti`)); await w.click('#link-check'); await w.waitForSelector('#link-state:text("Nessuna novità")');
  // scollegare toglie anche la password creata dall'app, e solo quel servizio
  await w.click('#tabs [data-view=impostazioni]'); await w.locator('#set-nextcloud').scrollIntoViewIfNeeded(); await w.shot('cloud-impostazioni'); const key = JSON.parse(kept); await w.click('#set-nextcloud'); await w.waitForSelector('#state-nextcloud:text("Non collegato")'); assert.match(await w.textContent('#state-seafile'), /^Collegato/); await w.waitForTimeout(500);
  assert.equal((await fetch(`${base}/ocs/v2.php/cloud/user`, { headers: { 'OCS-APIRequest': 'true', Authorization: `Basic ${Buffer.from(`${key.login}:${key.pass}`).toString('base64')}` } })).status, 401);
  await kill('/Prova è #1'); assert.deepEqual(w.errs, []); await w.close(); nc.site.close(); console.log('ok nextcloud');
}
if (process.env.SOLO === 'cloud') { await cloudTest(); await browser.close(); process.exit(0); }
if (process.env.SOLO === 'coda') { await queueTest(); await browser.close(); process.exit(0); }
if (process.env.SOLO === 'sync') { await syncTest(); await browser.close(); process.exit(0); }
/* ---------- Android ---------- */
const a = await open(true); await a.shot('file-vuota');
// a mano, con un APK che non sa ancora elencare i file
const choose = async () => { await a.click('#d-file'); await a.click('#at-phone'); return Promise.all([a.waitForEvent('filechooser'), a.click('#sea-pick')]); };
let [pick] = await choose();
await pick.setFiles([{ name: 'uno.txt', mimeType: 'text/plain', buffer: Buffer.from('uno') }, { name: 'due.txt', mimeType: 'text/plain', buffer: Buffer.from('due') }]);
await a.waitForSelector('#d-list .file:nth-child(2)'); await a.waitForSelector('#toast-text:text("2 file aggiunti")');
await a.click('[aria-label="Elimina: uno.txt"]'); await a.click('#undo'); await a.waitForSelector('#d-list .file:nth-child(2)');
// accesso
await sea(a); await a.click('#join-seafile'); await a.click('#sea-ok'); await err(a, 'indirizzo del server'); await a.shot('seafile-accesso');
await login(a, 'sbagliata'); await err(a, 'Accesso rifiutato');
if (!real) { otp = '123456'; await login(a); await err(a, 'due fattori'); await a.fill('#s-otp', '123456'); }
lan = false; await a.fill('#s-password', PASS); await a.click('#sea-ok'); // permesso per la rete di casa, poi riprova
await a.waitForSelector('#sea-list li:has-text("Casa & lavoro")'); assert.equal(lan, true); await a.shot('seafile-librerie');
assert.ok(!(await a.evaluate(() => JSON.stringify(localStorage))).includes(PASS));
// cartelle e scelta in più cartelle
await a.click('.sea-dir:has-text("Casa")'); await a.waitForSelector('#sea-list li:has-text("enorme.zip")'); await a.click('#sea-list label:has-text("enorme")'); assert.match(await a.textContent('#sea-count'), /1 selezionato, 1 troppo grande/); assert.equal(await a.isDisabled('#sea-ok'), true); await a.click('#sea-none');
for (const n of ['dati.json', 'foto grande.jpg', 'vuoto.txt']) await a.click(`#sea-list label:has-text("${n}")`); await a.shot('seafile-file');
await a.click('.sea-dir:has-text("Così")'); await a.click('#sea-list label:has-text("nota")'); assert.equal(await a.textContent('#sea-ok'), 'Aggiungi 4');
await a.click('#sea-up'); await a.waitForSelector('#sea-list li:has-text("dati.json")'); assert.equal(await a.isChecked('#sea-list li:has-text("dati") input'), true); await a.click('#sea-ok');
await a.waitForSelector('#sea', { state: 'hidden' }); await idle(a); assert.equal(await a.locator('#d-list .file').count(), 6); await a.shot('file-piena');
// libreria cifrata
await sea(a); await a.click('.sea-dir:has-text("Segreta")');
if (await Promise.race([a.waitForSelector('#sea-lock:not([hidden])').then(() => true), a.waitForSelector('#sea-list li:has-text("segreto.txt")').then(() => false)])) {
  await a.fill('#s-lock', 'no'); await a.click('#sea-ok'); await err(a, 'password della libreria'); await a.fill('#s-lock', LOCK); await a.click('#sea-ok');
}
for (const n of ['segreto.txt', 'cifrato.pdf']) await a.click(`#sea-list label:has-text("${n}")`); await a.click('#sea-ok');
await a.waitForSelector('#sea', { state: 'hidden' }); await idle(a); assert.equal(await a.locator('#d-list .file').count(), 8);
const all = await a.stored(), get = (n) => all.find((f) => f.name === n);
const folder = get('uno.txt').folder; assert.ok(folder && all.every((f) => f.folder === folder && f.todo === null && f.hash));
assert.equal(get('dati.json').hash, await sha('{"a": "è"}\n')); assert.equal(get('nota è #1 100%.txt').hash, await sha('Ciao è\n')); assert.equal(get('vuoto.txt').size, 0);
const big = async (n, l) => sha(process.env.SEAFILE_FILES ? await readFile(`${process.env.SEAFILE_FILES}/${n}`) : tree[l].dirs['/'][n]);
assert.equal(get('foto grande.jpg').hash, await big('foto grande.jpg', 'casa')); assert.equal(get('cifrato.pdf').hash, await big('cifrato.pdf', 'segreta'));
// scorrendo, il titolo non passa sotto l'orologio del telefono
await a.evaluate(() => { document.documentElement.style.setProperty('--safe-area-inset-top', '40px'); document.body.style.minHeight = '200vh'; scrollTo(0, 45); });
assert.equal(await a.evaluate(() => { const r = document.getElementById('heading').getBoundingClientRect(); return r.top < 38 && document.elementFromPoint(r.left + 20, 38).tagName; }), 'BODY'); await a.shot('scorri');
for (const v of ['todo', 'calendario', 'impostazioni', 'dossier']) { await a.click(`#tabs [data-view=${v}]`); await a.evaluate(() => scrollTo(0, 60)); assert.equal(await a.evaluate(() => document.elementFromPoint(40, 20).tagName), 'BODY'); }
await a.evaluate(() => { document.documentElement.style.removeProperty('--safe-area-inset-top'); document.body.style.minHeight = ''; }); await a.click('.open-folder:has-text("Lavoro")'); await a.click('#p-file');
// ricerca
const names = () => a.locator('#sea-list .pick-text > span:first-child').allTextContents(), ready = (n) => a.waitForSelector(`#sea-index:has-text("copre ${n} file")`);
const seek = async (t, n) => { await a.fill('#sea-find', t); await a.waitForTimeout(150); await a.waitForFunction((n) => document.querySelectorAll('#sea-list > li').length === n && document.getElementById('sea-list').dataset.found, n); };
await sea(a); await ready(real ? 7 : 2047); assert.match(await a.textContent('#sea-index'), /escluse le librerie cifrate/);
await seek('COSI nota', 1); assert.deepEqual(await names(), ['nota è #1 100%.txt']); assert.equal(await a.textContent('#sea-list mark'), 'nota'); assert.match(await a.textContent('#sea-list'), /Casa & lavoro \/ Così è & 100%/); await a.shot('seafile-cerca');
await a.press('#sea-find', 'Enter'); assert.equal(await a.isVisible('#sea'), true);
await a.click('#sea-list label'); await seek('dati*', 1); await a.click('#sea-list label'); await a.fill('#sea-find', ''); await a.waitForSelector('#sea-list li:has-text("Segreta")'); assert.match(await a.textContent('#sea-count'), /2 selezionati, 2 già aggiunti/);
await a.click('#q-more summary'); await a.selectOption('#q-kind', 'dir'); await a.waitForSelector('#sea-list li:has-text("Così")'); await a.click('#q-reset');
await a.selectOption('#q-lib', { label: 'Casa & lavoro' }); await a.selectOption('#q-size', 'b'); await a.fill('#sea-find', 'foto'); await a.selectOption('#q-sort', 'size'); await a.waitForFunction(() => document.querySelectorAll('#sea-list > li').length === 1); assert.deepEqual(await names(), ['foto grande.jpg']); await a.shot('seafile-filtri');
await a.click('#q-reset'); await seek('segreto', 0); await a.waitForSelector('#sea-empty:text("Nessun file trovato")');
await seek('cosi -nota', 1); await a.click('.sea-dir'); await a.waitForSelector('#sea-list li:has-text("nota è")'); assert.equal(await a.inputValue('#sea-find'), ''); await a.click('#sea-up'); await a.click('#sea-up');
if (!real) {
  assert.ok(asked.length > 80); await a.click('.sea-dir:has-text("Grande")'); await a.click('#sea-up'); await a.waitForSelector('#sea-list li:has-text("Segreta")');
  // cambia un file: si rileggono solo le cartelle sopra di lui
  asked = []; tree.grande.dirs['/anno 7/mese/']['nuovo contratto.pdf'] = 5; delete tree.grande.dirs['/'].vuota; delete tree.casa.dirs['/']['vuoto.txt'];
  await a.click('#sea-close'); await sea(a); await ready(2047); await seek('"nuovo contratto"', 1); assert.deepEqual(asked.map(decodeURIComponent), ['casa/', 'casa/dir/?p=/', 'grande/', 'grande/dir/?p=/', 'grande/dir/?p=/anno 7/', 'grande/dir/?p=/anno 7/mese/']);
  await seek('foto', 100); assert.match(await a.textContent('#sea-found'), /2001 risultati|2\.001 risultati/); await a.click('#sea-more'); await a.waitForFunction(() => document.querySelectorAll('#sea-list > li').length === 300);
  tree.casa.dirs['/']['vuoto.txt'] = '';
  // senza rete l'indice salvato funziona ancora
  await a.click('#sea-close'); await a.reload(); await a.click('#tabs [data-view=dossier]'); await a.click('.open-folder:has-text("Lavoro")'); await a.click('#p-file'); lan = false; await sea(a); await err(a, 'non risponde'); await seek('"nuovo contratto"', 1); lan = true;
}
await a.fill('#sea-find', ''); if (!real) { await a.click('#sea-close'); await sea(a); }
// anteprima tenendo premuto
const hold = async (sel, what) => {
  await a.locator(sel).first().evaluate((n) => n.scrollIntoView({ block: 'center' })); const b = await a.locator(sel).first().boundingBox(); await a.mouse.move(b.x + 60, b.y + b.height / 2); const t = Date.now(); await a.mouse.down();
  await a.waitForFunction((w) => document.querySelector(`#peek[open] #peek-body ${w}`), what); const ms = Date.now() - t; await a.mouse.up(); await a.waitForTimeout(60);
  assert.equal(await a.isVisible('#peek'), true); console.log(`anteprima ${sel.slice(-24)}: ${ms} ms`); return ms;
};
const shut = async () => { await a.click('#peek-close'); await a.waitForSelector('#peek', { state: 'hidden' }); assert.equal(await a.isVisible('#viewer'), false); };
await a.click('.sea-dir:has-text("Casa")'); await a.waitForSelector('#sea-list li:has-text("contratto")'); sentBytes = 0;
await hold('#sea-list label:has-text("contratto.pdf")', 'canvas'); assert.match(await a.textContent('#peek-note'), /Pagina 1 di/); await a.shot('anteprima-pdf'); if (!real) assert.ok(sentBytes < pdf.length / 2, `scaricati ${sentBytes} di ${pdf.length}`); await shut(); assert.equal(await a.isChecked('#sea-list li:has-text("contratto") input'), false);
await hold('#sea-list label:has-text("vera.jpg")', 'img'); await a.shot('anteprima-foto'); await shut(); await hold('#sea-list label:has-text("dati.json")', 'pre'); assert.match(await a.textContent('#peek pre'), /"è"/); await shut();
assert.ok(await hold('#sea-list label:has-text("contratto.pdf")', 'canvas') < 600); await shut();
// video su Seafile: avviso, streaming (solo i pezzi che servono), scaricamento, formati non adatti, libreria cifrata
const plays = (p) => p.waitForFunction(() => { const v = document.querySelector('#peek-body video'); return v && v.currentTime > .2 && v.videoWidth === 320; });
const asks = (p, t) => p.waitForSelector(`#peek .video-ask:has-text("${t}")`), tap = (p, t) => p.click(`#peek .video-ask button:text-is("${t}")`);
if (!real) {
  Object.assign(tree.casa.dirs['/'], films); tree.segreta.dirs['/']['gita.webm'] = film;
  const again = async (lib) => { await a.click('#sea-close'); await sea(a); await a.click(`.sea-dir:has-text("${lib}")`); await a.waitForSelector('#sea-list li:has-text("gita.webm")'); }, play = (n) => hold(`#sea-list label:has-text("${n}")`, '.play').then(() => a.click('#peek .play')), cached = () => Object.keys(disk).filter((f) => f.startsWith('/cache/') && f.endsWith('gita.webm'));
  await again('Casa'); sentBytes = 0;
  await play('gita.webm'); await asks(a, 'pesa 8,7 MB'); assert.equal(sentBytes, 0); await a.shot('video-avviso'); await tap(a, 'Annulla'); await a.click('#peek .play');
  await tap(a, 'Guarda in streaming'); await plays(a); await a.shot('video-streaming'); assert.equal(cached().length, 0); await a.click('#peek-next'); assert.equal(await a.locator('#peek video').count(), 0); await shut();
  await play('gita.webm'); await tap(a, 'Scarica e guarda'); await plays(a); assert.deepEqual(disk[cached()[0]], film); await shut();
  await play('gita.webm'); await plays(a); assert.equal(cached().length, 1); await shut(); // già scaricato: parte subito
  for (const [n, t] of [['hevc.mp4', 'H.265 (HEVC), che non si riesce'], ['rotto.mp4', 'è in un formato che non si riesce']]) { await play(n); await tap(a, 'Guarda in streaming'); await asks(a, t); await asks(a, 'Dettaglio: lettore 4'); await a.shot(`video-causa-${n}`); if (n === 'hevc.mp4') await shut(); }
 await tap(a, 'Scarica e guarda'); await asks(a, 'Questo formato video non si può vedere qui.'); await a.shot('video-formato'); await tap(a, 'Apri con un’altra app'); await a.waitForFunction(() => window.openedFiles?.[0].uri.endsWith('rotto.mp4')); await shut();
  await play('vecchio.avi'); await asks(a, 'aprirlo con un’altra app'); await tap(a, 'Scarica'); await a.waitForSelector('#peek button:text-is("Apri con un’altra app")'); await shut();
  await again('Segreta'); await play('gita.webm'); await asks(a, 'libreria cifrata'); assert.equal(await a.locator('#peek button:text-is("Guarda in streaming")').count(), 0); await tap(a, 'Scarica e guarda'); await plays(a); assert.equal(cached().length, 2); await shut();
  // rete che cade: lo dice, e Riprova funziona. Con un APK vecchio e un server http lo streaming non si propone.
  tree.casa.dirs['/']['altra.webm'] = films['altra.webm'] = film; await again('Casa'); await play('altra.webm'); lan = false; await tap(a, 'Guarda in streaming'); await asks(a, 'Controlla la rete o la VPN'); await a.shot('video-rete'); lan = true; await tap(a, 'Riprova'); await plays(a); await shut();
  await a.evaluate(() => localStorage.setItem('apk-vecchio', 1)); await a.reload(); await a.click('#tabs [data-view=dossier]'); await a.click('.open-folder:has-text("Lavoro")'); await a.click('#p-file'); await sea(a); await a.click('.sea-dir:has-text("Casa")'); await play('altra.webm'); await asks(a, 'serve l’APK 1.23.0'); await a.shot('video-apk'); assert.equal(await a.locator('#peek button:text-is("Guarda in streaming")').count(), 0); await tap(a, 'Scarica e guarda'); await plays(a); await shut();
  await a.evaluate(() => localStorage.removeItem('apk-vecchio')); await a.reload(); await a.click('#tabs [data-view=dossier]'); await a.click('.open-folder:has-text("Lavoro")'); await a.click('#p-file'); await sea(a); await a.click('.sea-dir:has-text("Casa")'); await a.waitForSelector('#sea-list li:has-text("gita.webm")');
  for (const n of Object.keys(films)) delete tree.casa.dirs['/'][n]; delete tree.segreta.dirs['/']['gita.webm']; await a.click('#sea-close'); await sea(a); await a.click('.sea-dir:has-text("Casa")'); await a.waitForSelector('#sea-list li:has-text("contratto")'); console.log('ok video');
}
// mentre la foto arriva si vede la miniatura già pronta nell'elenco
if (!real) { let free; slowPhoto = new Promise((r) => { free = r; }); await a.click('#sea-close'); await sea(a); await a.click('.sea-dir:has-text("Casa")'); tree.casa.dirs['/']['lenta.jpg'] = photo; await a.click('#sea-up'); await a.click('.sea-dir:has-text("Casa")'); await a.locator('#sea-list li:has-text("lenta.jpg")').scrollIntoViewIfNeeded(); await a.waitForSelector('#sea-list li:has-text("lenta.jpg") img');
  await hold('#sea-list label:has-text("lenta.jpg")', '.quick img'); assert.equal(await a.textContent('#peek-note'), 'Carico…'); await a.shot('miniatura-subito'); free(); await a.waitForSelector('#peek-body > img'); assert.equal(await a.locator('.quick').count(), 0); await shut(); slowPhoto = null; delete tree.casa.dirs['/']['lenta.jpg']; await a.click('#sea-up'); await a.click('.sea-dir:has-text("Casa")'); await a.waitForSelector('#sea-list li:has-text("contratto")'); console.log('ok miniatura subito'); }
// originali su Seafile: rinomina, nome già preso, elimina con conferma, annulla
{ const has = (n) => a.waitForSelector(`#sea-list li:has(.pick-text > span:text-is("${n}"))`, { state: 'attached' }), hasNot = (n) => a.waitForSelector(`#sea-list li:has(.pick-text > span:text-is("${n}"))`, { state: 'detached' });
  const rename = async (n) => { await a.click('#peek-edit'); await a.fill('#peek-new', n); await a.press('#peek-new', 'Enter'); };
  await a.check('#sea-list li:has-text("dati.json") input'); const n = async () => Number((await a.textContent('#sea-count')).match(/\d+/) ?? 0) * (await a.isVisible('#sea-marks')), n0 = await n(); await hold('#sea-list label:has-text("dati.json")', 'pre'); await rename('mis è #2 100%'); await a.waitForSelector('#peek-name:text-is("mis è #2 100%.json")'); await a.waitForSelector('#peek-body pre'); await has('mis è #2 100%.json'); await hasNot('dati.json'); assert.equal(await n(), n0); assert.ok(await a.isChecked('#sea-list li:has-text("mis è") input'));
  await a.click('#peek-delete'); assert.match(await a.textContent('#peek-question'), /da Seafile \(Casa & lavoro\)\?.*cestino della libreria/); await a.shot('originale-conferma'); await a.click('#peek-no'); await has('mis è #2 100%.json');
  await a.click('#peek-delete'); await a.click('#peek-yes'); await hasNot('mis è #2 100%.json'); assert.equal(await n(), n0 - 1); await a.waitForSelector('#peek-undo:not([hidden])'); await a.click('#peek-undo'); await a.waitForSelector('#peek-name:text-is("mis è #2 100%.json")'); await has('mis è #2 100%.json');
  await rename('dati'); await a.waitForSelector('#peek-name:text-is("dati.json")'); await shut();
  await hold('#sea-list label:has-text("vera.jpg")', 'img'); await rename('foto grande'); await a.waitForSelector('#peek-note:has-text("Il nome era già usato")'); await a.waitForSelector('#peek-name:text-is("foto grande (1).jpg")'); await rename('vera'); await a.waitForSelector('#peek-name:text-is("vera.jpg")'); await shut();
  await a.waitForTimeout(1500); await seek('vera.jpg', 1); await hold('#sea-list label', 'img'); await a.click('#peek-delete'); await a.click('#peek-yes'); await a.waitForSelector('#peek', { state: 'hidden' }); await a.waitForFunction(() => !document.querySelector('#sea-list li')); await a.waitForTimeout(1500); assert.equal(await a.locator('#sea-list li').count(), 0); await a.fill('#sea-find', ''); await a.waitForSelector('#sea-list li:has-text("contratto")'); await hasNot('vera.jpg'); }
await a.click('#sea-close');
// tra i file dell'app, anche con il dito
[pick] = await choose(); await pick.setFiles([{ name: 'locale.pdf', mimeType: 'application/pdf', buffer: pdf }, { name: 'locale.png', mimeType: 'image/png', buffer: await readFile('www/icons/icon-192.png') }, { name: 'latin.txt', mimeType: 'text/plain', buffer: Buffer.from('perch\xe9', 'latin1') }, { name: 'finto.pdf', mimeType: 'application/pdf', buffer: Buffer.from('niente') }]);
await a.waitForSelector('.file-main:has-text("finto.pdf")'); await a.evaluate(() => scrollTo(0, 0));
await hold('.file-main:has-text("locale.pdf")', 'canvas'); await shut(); await hold('.file-main:has-text("locale.png")', 'img'); await shut(); await hold('.file-main:has-text("latin.txt")', 'pre'); assert.equal(await a.textContent('#peek pre'), 'perché'); await a.shot('anteprima-testo'); await shut();
// comandi: pagine, avanti e indietro, rinomina, elimina
{ const names = () => a.locator('#d-list .file-main .title').allTextContents(), name = () => a.textContent('#peek-name'), order = await names();
  await hold('.file-main:has-text("locale.pdf")', 'canvas'); assert.match(await a.textContent('#peek-note'), /Pagina 1 di 8/); assert.equal(await a.locator('.pages > div').count(), 8);
  await a.evaluate(() => document.querySelectorAll('.pages > div')[4].scrollIntoView()); await a.waitForSelector('.pages > div:nth-child(5) canvas'); await a.waitForSelector('#peek-note:has-text("Pagina 5 di 8")'); await a.shot('anteprima-pagine'); assert.ok(await a.locator('.pages canvas').count() < 8);
  await a.evaluate(() => { const b = document.getElementById('peek-body'); b.scrollTop = b.scrollHeight; }); await a.waitForSelector('#peek-note:has-text("Pagina 8 di 8")');
  const i = order.indexOf('locale.pdf'); await a.click('#peek-next'); assert.equal(await name(), order[i + 1]); assert.equal(await a.textContent('#peek-count'), `File ${i + 2} di ${order.length}`); await a.keyboard.press('ArrowLeft'); assert.equal(await name(), 'locale.pdf'); await a.waitForSelector('.pages canvas');
  const box = await a.locator('#peek-body').boundingBox(); await a.mouse.move(box.x + 300, box.y + 200); await a.mouse.down(); await a.mouse.move(box.x + 100, box.y + 205); await a.mouse.up(); assert.equal(await name(), order[i + 1]); await a.click('#peek-prev');
  await a.click('#peek-edit'); assert.equal(await a.inputValue('#peek-new'), 'locale'); await a.shot('anteprima-rinomina'); await a.fill('#peek-new', 'Contratto: firmato'); await a.press('#peek-new', 'Enter'); await a.waitForSelector('#peek-name:text-is("Contratto_ firmato.pdf")'); await a.waitForSelector('.file-main:has-text("Contratto_ firmato.pdf")', { state: 'attached' });
  await a.click('#peek-delete'); assert.equal(await name(), order[i + 1]); assert.equal(await a.textContent('#peek-count'), `File ${i + 1} di ${order.length - 1}`); await a.waitForFunction((n) => document.querySelectorAll('#d-list .file').length === n, order.length - 1); await a.shot('anteprima-eliminato');
  await a.click('#peek-undo'); assert.equal(await name(), 'Contratto_ firmato.pdf'); await a.waitForFunction((n) => document.querySelectorAll('#d-list .file').length === n, order.length);
  await a.click('#peek-edit'); await a.fill('#peek-new', 'locale'); await a.click('#peek-rename button'); await a.waitForSelector('#peek-name:text-is("locale.pdf")'); await shut(); await a.waitForSelector('.file-main:has-text("locale.pdf")'); assert.deepEqual(await names(), order); assert.equal((await a.stored()).filter((f) => f.name === 'locale.pdf' && !f.gone).length, 1); }
{ const cdp = await a.context().newCDPSession(a), b = await a.locator('.file-main:has-text("finto.pdf")').boundingBox(), at = { x: b.x + 60, y: b.y + 20 };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] }); await a.waitForSelector('#peek-note:has-text("Non riesco")'); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await a.waitForTimeout(100); assert.equal(await a.isVisible('#peek'), true); await shut();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x, y: at.y - 40 }] }); await a.waitForTimeout(400); assert.equal(await a.isVisible('#peek'), false); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
for (const n of ['locale.pdf', 'locale.png', 'latin.txt', 'finto.pdf']) { await a.click(`[aria-label="Elimina: ${n}"]`); await a.waitForSelector(`.file-main:has-text("${n}")`, { state: 'detached' }); }
// nella scheda di un todo
await a.click('#p-todo'); await a.click('#add'); await a.fill('#f-title', 'Con allegato'); await a.click('#add-file'); await a.click('#at-sea'); await a.click('.sea-dir:has-text("Casa")'); await a.click('#sea-list label:has-text("dati.json")'); await a.click('#sea-ok');
await a.waitForSelector('#sea', { state: 'hidden' }); await idle(a); await a.waitForSelector('#atts li:has-text("dati.json")');
await hold('#atts .file-main', 'pre'); await a.click('#peek-edit'); await a.fill('#peek-new', 'misure'); await a.press('#peek-new', 'Enter'); await a.waitForSelector('#atts li:has-text("misure.json")', { state: 'attached' }); await a.click('#peek-delete'); await a.waitForSelector('#peek', { state: 'hidden' }); assert.equal(await a.locator('#atts li').count(), 0);
await a.click('#add-file'); await a.click('.sea-dir:has-text("Casa")'); await hold('#sea-list label:has-text("dati.json")', 'pre'); await a.click('#peek-next'); await a.waitForSelector('.no-peek'); await a.shot('anteprima-seafile'); await shut(); await a.click('#sea-list label:has-text("dati.json")'); await a.click('#sea-ok'); await a.waitForSelector('#atts li:has-text("dati.json")'); await a.shot('scheda-seafile'); await a.click('#save'); await a.click('#p-file'); await a.waitForSelector('#d-list .file:has-text("Dal todo: Con allegato")');
await a.reload(); await a.click('#tabs [data-view=dossier]'); await a.click('.open-folder:has-text("Lavoro")'); await a.click('#p-file'); await a.waitForSelector('#d-list .file:nth-child(9)');
// accesso revocato, impostazioni
await a.click('#tabs [data-view=impostazioni]'); await a.waitForSelector(`#state-seafile:has-text("come ${USER}")`); await a.locator('#set-seafile').scrollIntoViewIfNeeded(); await a.shot('seafile-impostazioni');
if (!real) { token = 'tok2'; await a.click('#tabs [data-view=dossier]'); await a.click('.open-folder:has-text("Lavoro")'); await a.click('#p-file'); await sea(a); await err(a, 'non è più valido'); await a.click('#sea-close'); otp = null; await a.click('#tabs [data-view=impostazioni]'); } else await a.click('#set-seafile');
await a.click('#set-seafile:text("Collega")'); await a.click('#s-more summary'); await a.fill('#s-server', server); await a.fill('#s-token', process.env.SEAFILE_TOKEN ?? 'tok2'); await a.click('#sea-ok');
await a.click('.sea-dir:has-text("Casa")'); await a.waitForSelector('#sea-list li:has-text("dati.json")'); assert.equal(await a.isVisible('#sea-ok'), false); await a.click('#sea-close');
assert.deepEqual(a.errs, []); console.log('ok Android');

/* ---------- telefono, dall'APK 1.15 ---------- */
const now = Math.round(Date.now() / 1000), R = '/storage/emulated/0';
for (let i = 0; i < 3000; i++) disk[`${R}/Musica/disco ${i % 50}/brano ${i}.mp3`] = Buffer.from(`${i}`);
Object.assign(disk, { [`${R}/Download/Contratto è #1 100%.pdf`]: pdf, [`${R}/DCIM/Camera/IMG_1.jpg`]: photo, [`${R}/Documents/Casa/nota.txt`]: Buffer.from('Ciao '.repeat(4e4)), '/storage/1234-ABCD/backup.zip': Buffer.alloc(60e6) });
const d = await open(true, true);
await d.click('#d-file'); await d.waitForSelector('#sea-gate:not([hidden]) #sea-allow'); await d.shot('telefono-accesso');
await d.click('#sea-allow'); await d.waitForSelector('#sea-list li:has-text("Contratto")'); await d.waitForSelector('#sea-index:has-text("3004 file"), #sea-index:has-text("3.004 file")'); await d.waitForSelector('#sea-list li:has-text("IMG_1") img.ext'); await d.waitForTimeout(100); await d.shot('telefono-recenti');
await d.click('#at-phone'); assert.deepEqual(await d.locator('#sea-list .pick-text > span:first-child').allTextContents(), ['DCIM', 'Documents', 'Download', 'Musica', 'Scheda SD 1234-ABCD']); await d.shot('telefono-cartelle');
await d.click('.sea-dir:has-text("Documents")'); await d.click('.sea-dir:has-text("Casa")'); await d.click('#sea-list label'); await d.click('#sea-up'); await d.click('#sea-up'); await d.waitForSelector('.sea-dir:has-text("Scheda SD")');
await d.fill('#sea-find', 'contratto'); await d.waitForSelector('#sea-list mark'); await d.click('#sea-list label'); assert.equal(await d.textContent('#sea-ok'), 'Aggiungi 2');
{ const b = await d.locator('#sea-list label').boundingBox(); await d.mouse.move(b.x + 80, b.y + 20); const t = Date.now(); await d.mouse.down(); await d.waitForFunction(() => document.querySelector('#peek[open] canvas')); console.log(`anteprima dal telefono: ${Date.now() - t} ms`); await d.mouse.up(); await d.click('#peek-close'); await d.waitForSelector('#peek', { state: 'hidden' }); }
await d.fill('#sea-find', 'backup'); await d.waitForSelector('#sea-list li:has-text("troppo grande")'); await d.click('#sea-ok'); await d.waitForSelector('#sea', { state: 'hidden' }); await idle(d);
{ const got = await d.stored(); assert.deepEqual(got.map((f) => [f.name, f.type]).sort(), [['Contratto è #1 100%.pdf', 'application/pdf'], ['nota.txt', 'text/plain']]); for (const f of got) assert.equal(f.hash, await sha(Object.entries(disk).find(([k]) => k.endsWith(`/${f.name}`))[1])); }
// riaprendo si leggono solo le novità, e telefono e Seafile si cercano insieme
await d.click('#d-file'); await d.click('#at-sea'); otp = null; await login(d); await d.waitForSelector('#sea-list li:has-text("Casa & lavoro")'); if (!real) { await d.waitForFunction(() => /copre 5\.?05\d file/.test(document.getElementById('sea-index').textContent)); await d.fill('#sea-find', 'contratto'); await d.waitForFunction(() => document.querySelectorAll('#sea-list > li mark').length >= 2); await d.shot('telefono-insieme'); assert.match(await d.textContent('#sea-list'), /Telefono \/ Download/); assert.match(await d.textContent('#sea-list'), /Casa & lavoro/); }
await d.click('#sea-close'); const reads = await d.evaluate(() => window.lists); disk[`${R}/Download/appena arrivato.txt`] = Buffer.from('x'); await d.click('#d-file'); await d.click('#at-recent'); await d.waitForSelector('#sea-list li:first-child:has-text("appena arrivato")'); await d.click('#sea-close');
await d.click('#d-file'); await d.waitForTimeout(300); assert.equal(await d.evaluate(() => window.lists), reads + 1); await d.click('#sea-close');
// originali del telefono: rinomina, cestino, annulla, ripristina
{ const hold = async (sel) => { await d.locator(sel).first().evaluate((n) => n.scrollIntoView({ block: 'center' })); const b = await d.locator(sel).first().boundingBox(); await d.mouse.move(b.x + 80, b.y + 20); await d.mouse.down(); await d.waitForSelector('#peek[open]'); await d.mouse.up(); }, name = (n) => d.waitForSelector(`#peek-name:text-is("${n}")`), rename = async (n) => { await d.click('#peek-edit'); await d.fill('#peek-new', n); await d.press('#peek-new', 'Enter'); }, D = `${R}/Download/`;
  disk[`${D}altro.txt`] = Buffer.from('y'); await d.click('#d-file'); await d.click('#at-phone'); await d.click('.sea-dir:has-text("Download")'); await d.waitForSelector('#sea-list li:has-text("altro.txt")');
  await hold('#sea-list label:has-text("altro.txt")'); await rename('appena arrivato'); await d.waitForSelector('#peek-note:has-text("già un file")'); await name('altro.txt'); await rename('bolletta'); await name('bolletta.txt'); assert.ok(disk[`${D}bolletta.txt`] && !disk[`${D}altro.txt`]); await d.waitForSelector('#sea-list li:has-text("bolletta.txt")', { state: 'attached' });
  await d.click('#peek-delete'); assert.match(await d.textContent('#peek-question'), /da Telefono \/ Download\?.*30 giorni/); await d.click('#peek-yes'); await d.waitForSelector('#sea-list li:has-text("bolletta.txt")', { state: 'detached' }); assert.ok(!disk[`${D}bolletta.txt`]); await d.click('#peek-undo'); await name('bolletta.txt'); assert.ok(disk[`${D}bolletta.txt`]);
  await d.click('#peek-delete'); await d.click('#peek-yes'); await d.waitForSelector('#peek-undo:not([hidden])'); await d.click('#peek-close'); await d.click('#sea-up'); await d.click('.sea-dir:has-text("Eliminati da qui (1)")'); await d.waitForSelector('.bin-row:has-text("bolletta.txt")'); await d.shot('telefono-cestino'); await d.click('.bin-row button'); await d.waitForSelector('.bin-row', { state: 'detached' }); assert.ok(disk[`${D}bolletta.txt`]);
  await d.click('#sea-up'); assert.equal(await d.locator('.sea-dir:has-text("Eliminati")').count(), 0); await d.click('.sea-dir:has-text("Download")'); await d.waitForSelector('#sea-list li:has-text("bolletta.txt")'); await d.click('#sea-close'); }
// file nascosti: spenti all'inizio; l'interruttore li mostra nell'elenco, nella ricerca e su Seafile, e resta scelto
{ const row = (n) => d.locator(`#sea-list li:has(.pick-text > span:text-is("${n}"))`), go = async (w) => { await d.click('#d-file'); await d.click(w); }, flip = () => d.click('label:has(#q-hidden)');
  disk[`${R}/Prova nascosta/.cache/vecchia nota.txt`] = disk[`${R}/Prova nascosta/.segreta.txt`] = Buffer.from('x'); disk[`${R}/Prova nascosta/chiara.txt`] = Buffer.from('y'); if (!real) tree.casa.dirs['/']['.config'] = 'z';
  await go('#at-phone'); await d.click('.sea-dir:has-text("Prova nascosta")'); await row('chiara.txt').waitFor(); assert.equal(await d.locator('#sea-list li').count(), 1);
  await flip(); await row('.segreta.txt').waitFor(); await row('.cache').waitFor(); await d.shot('nascosti'); await row('.cache').locator('button').click(); await row('vecchia nota.txt').waitFor();
  await d.fill('#sea-find', 'vecchia nota'); await d.waitForSelector('#sea-found:has-text("1 risultato")'); await flip(); await d.waitForSelector('#sea-empty:text("Nessun file trovato")'); await d.fill('#sea-find', ''); await d.waitForTimeout(150); assert.equal(await row('vecchia nota.txt').count(), 0);
  await d.click('#at-recent'); assert.equal(await row('.segreta.txt').count(), 0);
  if (!real) { await d.click('#at-sea'); await d.click('.sea-dir:has-text("Casa")'); await d.waitForSelector('#sea-found:text("1 elemento nascosto")'); assert.equal(await row('.config').count(), 0); await flip(); await row('.config').waitFor(); await d.click('#sea-close'); await d.reload(); await d.click('#tabs [data-view=dossier]'); await d.click('.open-folder:has-text("Lavoro")'); await d.click('#p-file'); await go('#at-phone'); assert.equal(await d.isChecked('#q-hidden'), true); await d.click('.sea-dir:has-text("Prova nascosta")'); await row('.segreta.txt').waitFor(); await flip(); await row('.segreta.txt').waitFor({ state: 'detached' }); delete tree.casa.dirs['/']['.config']; }
  await d.click('#sea-close'); for (const k of Object.keys(disk)) if (k.includes('/Prova nascosta/')) delete disk[k]; console.log('ok nascosti'); }
// note: create, formattate, caselle, strumenti, salvataggio da sole, annulla, originale su Seafile aggiornato solo se non è cambiato
{ const mine = (n) => d.locator(`#d-list li.file:has(.title:text-is("${n}"))`), was = await d.locator('#d-list li.file').count(), sel = (a, b) => d.evaluate(([a, b]) => document.getElementById('note-text').setSelectionRange(a, b), [a, b]), val = () => d.inputValue('#note-text'), undo = () => d.click('#undo'), text = (n) => d.evaluate((n) => new Promise((ok) => { const r = indexedDB.open('dafare'); r.onsuccess = () => { const t = r.result.transaction(['files', 'blobs']), f = t.objectStore('files').getAll(); f.onsuccess = () => { const x = f.result.find((x) => x.name === n && !x.gone), b = x && t.objectStore('blobs').get(x.id); if (!b) { r.result.close(); return ok(null); } b.onsuccess = async () => { r.result.close(); ok(await b.result.blob.text()); }; }; }; }), n);
  await d.click('#d-note'); await d.click('#note-end'); assert.equal(await d.locator('#d-list li.file').count(), was);
  await d.click('#d-note'); await d.keyboard.type('# Spesa *di* casa\n\n- latte\npane'); assert.equal(await val(), '# Spesa *di* casa\n\n- latte\n- pane'); await d.keyboard.type('\n\nfine'); assert.ok((await val()).endsWith('- pane\nfine')); await d.waitForSelector('#note-state:text-is("Salvata")'); assert.equal(await text('Spesa di casa.md'), await val());
  const all = '# Titolo\n\nCiao **forte** e <img src=x onerror="window.male=1"> [sito](https://example.com) [no](javascript:window.male=1) &amp; via\nriga due\n\n- [ ] uno\n- [x] due\n\n```\n- [ ] finta\n```\n\n| a | b |\n|---|--:|\n| 1 | 2 |\n\n![foto](http://example.com/a.png)\n'; await d.fill('#note-text', all); await d.fill('#note-name', 'Prova nota'); await d.click('#note-view button:text-is("Formattata")');
  const md = d.locator('#note-body .md'); assert.equal(await md.locator('h2').textContent(), 'Titolo'); assert.equal(await md.locator('strong').textContent(), 'forte'); assert.equal(await md.locator('img').count(), 0); assert.match(await md.locator('p').first().textContent(), /<img src=x.* no & via/); assert.equal(await md.locator('a').count(), 2); assert.equal(await md.locator('p br').count(), 1); assert.equal(await md.locator('td').count(), 2); assert.equal(await d.evaluate(() => window.male), undefined); await d.shot('nota-formattata');
  await md.locator('li.task input').first().click(); await d.waitForFunction(() => document.querySelectorAll('#note-body :checked').length === 2); assert.equal(await val(), all.replace('[ ] uno', '[x] uno'));
  await d.click('#note-view button:text-is("Testo")'); await sel(0, 0); await d.click('#note-tools .title'); assert.ok((await val()).startsWith('Titolo\n')); await sel(0, 6); await d.click('#note-tools .bold'); assert.ok((await val()).startsWith('**Titolo**\n')); await d.click('#note-tools .bold'); assert.ok((await val()).startsWith('Titolo\n')); await d.keyboard.press('Control+z'); assert.ok((await val()).startsWith('**Titolo**\n')); await d.shot('nota-testo'); await d.click('#note-end'); await mine('Prova nota.md').waitFor(); assert.match(await text('Prova nota.md'), /^\*\*Titolo\*\*\n.*\[x\] uno/s);
  // riaprendola si vede formattata; annulla riporta il testo di prima; dall'anteprima si legge, si passa al testo e si modifica
  await mine('Prova nota.md').locator('.file-main').click(); await d.waitForSelector('#note-body .md strong'); await d.click('#note-view button:text-is("Testo")'); await d.fill('#note-text', 'corta'); await d.click('#note-end'); await d.waitForSelector('#toast-text:text-is("Nota salvata")'); assert.equal(await text('Prova nota.md'), 'corta'); await undo(); await d.waitForTimeout(200); assert.match(await text('Prova nota.md'), /^\*\*Titolo/);
  { const b = await mine('Prova nota.md').locator('.file-main').boundingBox(); await d.mouse.move(b.x + 100, b.y + 15); await d.mouse.down(); await d.waitForSelector('#peek[open]'); await d.mouse.up(); } await d.waitForSelector('#peek-body .md strong'); await d.shot('nota-anteprima'); await d.click('#peek-body button:text-is("Testo")'); assert.match(await d.textContent('#peek-body pre'), /^\*\*Titolo/); await d.click('#peek-write'); await d.fill('#note-text', '*nuova*'); await d.click('#note-end'); await d.waitForSelector('#peek-body .md em:text-is("nuova")'); await d.click('#peek-close');
  await mine('Prova nota.md').getByLabel(/Elimina/).click(); await mine('Prova nota.md').waitFor({ state: 'detached' });
  // da Seafile: la copia, poi anche l'originale; se l'originale è cambiato non si sovrascrive
  if (!real) { const dir = tree.casa.dirs['/']; dir['perché no.md'] = '# Uno\n'; await d.click('#d-file'); await d.click('#at-sea'); await d.click('.sea-dir:has-text("Casa")'); await d.click('#sea-list label:has-text("perché no.md") input'); await d.click('#sea-ok'); await mine('perché no.md').waitFor();
    const edit = async (t) => { await mine('perché no.md').locator('.file-main').click(); await d.click('#note-view button:text-is("Testo")'); await d.fill('#note-text', t); await d.click('#note-end'); await d.waitForSelector('#both[open]'); };
    await edit('# Due è\n'); await d.shot('nota-originale'); await d.click('#both-yes'); await d.waitForSelector('#toast-text:text-is("Salvata qui e su Seafile")'); assert.equal(dir['perché no.md'].toString(), '# Due è\n');
    await edit('# Tre\n'); await d.click('#both-only'); assert.equal(dir['perché no.md'].toString(), '# Due è\n'); await d.waitForTimeout(200); assert.equal(await text('perché no.md'), '# Tre\n');
    dir['perché no.md'] = '# Di un altro\n'; await edit('# Quattro\n'); await d.click('#both-yes'); await d.waitForSelector('#both-error:has-text("non lo sovrascrivo. Le modifiche restano")'); await d.click('#both-only'); assert.equal(dir['perché no.md'], '# Di un altro\n'); assert.equal(await text('perché no.md'), '# Quattro\n'); delete dir['perché no.md'];
    await mine('perché no.md').getByLabel(/Elimina/).click(); if (await d.isVisible('#both-only')) await d.click('#both-only'); await mine('perché no.md').waitFor({ state: 'detached' }); }
  assert.equal(await d.locator('#d-list li.file').count(), was); console.log('ok note'); }
// modificare un PDF nell'altra app: copia aggiornata, annulla, estratti accanto, e poi l'originale, mai se è cambiato
{ const mine = (n) => d.locator(`#d-list li.file:has(.title:text-is("${n}"))`), was = await d.locator('#d-list li.file').count(), size = async (n) => (await d.stored()).find((x) => x.name === n && !x.gone)?.size, until = async (f) => { for (let i = 0; i < 60; i++) { if (await f()) return; await d.waitForTimeout(100); } assert.fail(String(f)); };
  const P = `${R}/Atti/`, press = async (l) => { const b = await l.boundingBox(); await d.mouse.move(b.x + 100, b.y + 15); await d.mouse.down(); await d.waitForSelector('#peek[open]'); await d.mouse.up(); }, bytes = (b) => Buffer.from(b), more_ = (n) => Buffer.concat([pdf, Buffer.alloc(n, 10)]);
  disk[`${P}atto.pdf`] = bytes(pdf); await d.click('#d-file'); await d.click('#at-phone'); await d.click('.sea-dir:has-text("Atti")'); await d.click('#sea-list label:has-text("atto.pdf") input'); await d.click('#sea-ok'); await mine('atto.pdf').waitFor();
  const answer = (n, ex = []) => { pdfEdit = ({ uri }) => { const from = disk[decodeURI(uri.replace('file://', ''))]; assert.ok(from, uri); disk['/cache/m.pdf'] = more_(n); for (const e of ex) disk[`/cache/${e}`] = bytes(pdf); return { ...(n && { uri: 'file:///cache/m.pdf' }), extracted: ex.map((e) => ({ uri: `file:///cache/${e}`, name: e })) }; }; };
  // senza l'app, o con un APK vecchio, lo dice
  await press(mine('atto.pdf').locator('.file-main')); await d.evaluate(() => { window.noPdf = true; }); await d.click('#peek-write'); await d.waitForSelector('#both[open] >> text=Serve "Da fare PDF"'); await d.shot('pdf-manca'); await d.click('#both-no'); await d.evaluate(() => { window.noPdf = false; });
  // solo estratti: il PDF non cambia
  answer(0, ['atto - pagina 1.pdf']); await d.click('#peek-write'); await until(async () => (await size('atto - pagina 1.pdf')) === pdf.length); assert.equal(await size('atto.pdf'), pdf.length); assert.equal(await d.locator('#both[open]').count(), 0);
  // modificato: prima solo la copia e annulla, poi anche l'originale
  answer(7); await d.click('#peek-write'); await d.waitForSelector('#both[open]'); await d.shot('pdf-originale'); await d.click('#both-only'); await until(async () => (await size('atto.pdf')) === pdf.length + 7); assert.equal(disk[`${P}atto.pdf`].length, pdf.length); await d.click('#peek-undo'); await until(async () => (await size('atto.pdf')) === pdf.length);
  answer(9); await d.click('#peek-write'); await d.waitForSelector('#both[open]'); await d.click('#both-yes'); await d.waitForSelector('#both', { state: 'hidden' }); assert.equal(disk[`${P}atto.pdf`].length, pdf.length + 9); assert.equal(await size('atto.pdf'), pdf.length + 9);
  disk[`${P}atto.pdf`] = more_(50); answer(11); await d.click('#peek-write'); await d.waitForSelector('#both[open]'); await d.click('#both-yes'); await d.waitForSelector('#both-error:has-text("non lo sovrascrivo")'); await d.click('#both-only'); assert.equal(disk[`${P}atto.pdf`].length, pdf.length + 50); await until(async () => (await size('atto.pdf')) === pdf.length + 11); await d.click('#peek-close');
  // dall'originale sul telefono, senza copia: l'indirizzo è quello vero, e si sostituisce solo dopo la conferma
  disk[`${P}altro.pdf`] = bytes(pdf); await d.click('#d-file'); await d.click('#at-phone'); await d.evaluate(() => 0); if (!await d.isVisible('#sea-list label:has-text("atto.pdf")')) await d.click('.sea-dir:has-text("Atti")'); await press(d.locator('#sea-list label:has-text("altro.pdf")')); answer(13); await d.click('#peek-write'); await d.waitForSelector('#both[open]'); assert.equal(await d.evaluate(() => window.pdfAsked.uri), `file://${P}altro.pdf`); assert.equal(disk[`${P}altro.pdf`].length, pdf.length); await d.click('#both-yes'); await d.waitForSelector('#peek-did-text:text-is("Originale aggiornato")'); assert.equal(disk[`${P}altro.pdf`].length, pdf.length + 13); await d.click('#peek-close'); await d.click('#sea-close');
  for (const n of ['atto.pdf', 'atto - pagina 1.pdf']) { await mine(n).getByLabel(/Elimina/).click(); if (await d.isVisible('#both-only')) await d.click('#both-only'); await mine(n).waitFor({ state: 'detached' }); } for (const k of Object.keys(disk)) if (k.startsWith(P)) delete disk[k];
  assert.equal(await d.locator('#d-list li.file').count(), was); console.log('ok modifica pdf'); }
// modificare un'immagine nell'altra app: stesso formato aggiorna la copia e poi l'originale, un altro formato è un file in più
{ const mine = (n) => d.locator(`#d-list li.file:has(.title:text-is("${n}"))`), was = await d.locator('#d-list li.file').count(), size = async (n) => (await d.stored()).find((x) => x.name === n && !x.gone)?.size, until = async (f) => { for (let i = 0; i < 60; i++) { if (await f()) return; await d.waitForTimeout(100); } assert.fail(String(f)); };
  const P = `${R}/Foto prova/`, press = async (l) => { const b = await l.boundingBox(); await d.mouse.move(b.x + 100, b.y + 15); await d.mouse.down(); await d.waitForSelector('#peek[open]'); await d.mouse.up(); }, longer = (n) => Buffer.concat([photo, Buffer.alloc(n)]);
  disk[`${P}mare.jpg`] = Buffer.from(photo); await d.click('#d-file'); await d.click('#at-phone'); await d.click('.sea-dir:has-text("Foto prova")'); await d.click('#sea-list label:has-text("mare.jpg") input'); await d.click('#sea-ok'); await mine('mare.jpg').waitFor(); await press(mine('mare.jpg').locator('.file-main'));
  await d.evaluate(() => { window.noImg = true; }); await d.click('#peek-write'); await d.waitForSelector('#both[open] >> text=Serve "Da fare Editor Immagini"'); await d.shot('immagine-manca'); await d.click('#both-no'); await d.evaluate(() => { window.noImg = false; });
  const answer = (n, name = 'mare.jpg', type = 'image/jpeg') => { imgEdit = ({ uri }) => { assert.ok(disk[decodeURI(uri.replace('file://', ''))], uri); disk['/cache/i'] = type === 'image/jpeg' ? longer(n) : pdf; return { uri: 'file:///cache/i', name, type }; }; };
  imgEdit = () => ({}); await d.click('#peek-write'); await until(() => d.evaluate(() => !!window.imgAsked)); await d.waitForTimeout(200); assert.equal(await size('mare.jpg'), photo.length); assert.equal((await d.evaluate(() => window.imgAsked)).type, 'image/jpeg');
  answer(7); await d.click('#peek-write'); await d.waitForSelector('#both[open]'); await d.shot('immagine-originale'); await d.click('#both-only'); await until(async () => (await size('mare.jpg')) === photo.length + 7); assert.equal(disk[`${P}mare.jpg`].length, photo.length); await d.click('#peek-undo'); await until(async () => (await size('mare.jpg')) === photo.length);
  answer(9); await d.click('#peek-write'); await d.waitForSelector('#both[open]'); await d.click('#both-yes'); await d.waitForSelector('#both', { state: 'hidden' }); assert.equal(disk[`${P}mare.jpg`].length, photo.length + 9);
  answer(0, 'mare.pdf', 'application/pdf'); await d.click('#peek-write'); await until(async () => (await size('mare.pdf')) === pdf.length); assert.equal(await size('mare.jpg'), photo.length + 9); assert.equal(await d.locator('#both[open]').count(), 0); await d.click('#peek-close');
  for (const n of ['mare.jpg', 'mare.pdf']) { await mine(n).getByLabel(/Elimina/).click(); if (await d.isVisible('#both-only')) await d.click('#both-only'); await mine(n).waitFor({ state: 'detached' }); } for (const k of Object.keys(disk)) if (k.startsWith(P)) delete disk[k];
  // un'immagine di un todo: si modifica dalla sua vista grande, e si può annullare
  await d.click('#tabs [data-view=todo]'); await d.click('#add'); await d.fill('#f-title', 'Con immagine'); await d.setInputFiles('#f-file', { name: 'a.jpg', mimeType: 'image/jpeg', buffer: photo }); await d.waitForSelector('#shots .shot'); await d.click('#sheet button[type=submit]'); await idle(d);
  const img = () => d.evaluate(() => new Promise((ok) => { const r = indexedDB.open('dafare'); r.onsuccess = () => { const g = r.result.transaction('images').objectStore('images').getAll(); g.onsuccess = () => { r.result.close(); ok(g.result.map((i) => [i.id, i.full.size])); }; }; })), before = await img(); disk['/cache/w'] = Buffer.from(await d.evaluate(async () => { const c = new OffscreenCanvas(90, 40); c.getContext('2d').fillRect(0, 0, 50, 20); return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/webp' })).arrayBuffer())]; }));
  imgEdit = () => ({ uri: 'file:///cache/w', name: 'a.webp', type: 'image/webp' }); await d.click('.shots .shot'); await d.waitForSelector('#viewer[open]'); await d.shot('immagine-todo'); await d.click('#edit-viewer'); await d.waitForSelector('#toast-text:text-is("Immagine aggiornata")'); const after = await img(); assert.deepEqual(after.map((x) => x[0]), before.map((x) => x[0])); assert.notDeepEqual(after, before); await d.click('#undo'); await until(async () => JSON.stringify(await img()) === JSON.stringify(before));
  await d.evaluate(() => 0); console.log('ok modifica immagine'); await d.click('#tabs [data-view=dossier]'); if (!await d.isVisible('#d-list')) await d.click('.open-folder:has-text("Lavoro")'); await d.click('#p-file'); }
// tag scritti dentro i file: spento non cambia niente; acceso scrive in copie e originali, sul telefono e su Seafile, e li toglie
{ const P = `${R}/Prova dentro/`, row = (n) => d.locator(`#sea-list li:has(.pick-text > span:text-is("${n}"))`), mine = (n) => d.locator(`#d-list li.file:has(.title:text-is("${n}"))`), was = await d.locator('#d-list li.file').count(), pick = (t) => d.click(`#tagger-list .tag-pick:text-is("#${t}")`), save = () => d.click('#tagger-form .primary'), until = async (f) => { for (let i = 0; i < 100; i++) { if (await f()) return; await d.waitForTimeout(100); } assert.fail(String(f)); };
  const copies = async () => Object.fromEntries((await d.stored()).filter((x) => !x.gone).map((x) => [x.name, x])), tag = async (list, t) => { for (const n of list) await row(n).locator('input').check(); await d.click('#sea-tag'); await d.fill('#tagger-new', t); await save(); await d.click('#sea-none'); };
  const clean = { 'scritta.jpg': photo, 'carta.pdf': pdf, 'testo.md': Buffer.from('# Ciao\n'), 'muto.txt': Buffer.from('muto muto') }; for (const [n, b] of Object.entries(clean)) disk[P + n] = b; const names = Object.keys(clean), keep = (n) => disk[P + n].equals(clean[n]), inn = (b, t) => Buffer.from(b).includes(t), utf16 = (t) => Buffer.from(t, 'utf16le').swap16().toString('hex').toUpperCase();
  await d.click('#d-file'); await d.click('#at-phone'); await d.click('.sea-dir:has-text("Prova dentro")'); await row('testo.md').waitFor(); await tag(names, 'prima'); await d.waitForTimeout(3200); assert.ok(names.every(keep)); for (const n of names.slice(0, 3)) await row(n).locator('input').check(); await d.click('#sea-ok'); await mine('carta.pdf').waitFor(); await mine('scritta.jpg').waitFor(); await mine('testo.md').waitFor();
  // accendendola non tocca quelli già taggati, finché non lo si chiede
  await d.click('#tabs [data-view=impostazioni]'); await d.locator('label:has(#tag-in)').click(); await d.waitForSelector('#tag-in-all:text-is("Scrivi anche nei 4 file già taggati")'); await d.waitForTimeout(2800); assert.ok(names.every(keep)); await d.locator('#tag-in-all').scrollIntoViewIfNeeded(); await d.shot('tag-dentro'); await d.click('#tag-in-all');
  await until(() => !names.slice(0, 3).some(keep)); await d.waitForSelector('#tag-in-state:has-text("1 file no")'); assert.ok(keep('muto.txt')); assert.ok(inn(disk[`${P}scritta.jpg`], '<rdf:li>prima</rdf:li>')); assert.equal(disk[`${P}testo.md`].toString(), '---\ntags: [prima]\n---\n# Ciao\n'); assert.ok(disk[`${P}carta.pdf`].subarray(0, pdf.length).equals(pdf) && inn(disk[`${P}carta.pdf`].toString('latin1').toUpperCase(), utf16('prima')));
  { const c = await copies(); for (const n of names.slice(0, 3)) { assert.equal(c[n].hash, await sha(disk[P + n]), n); assert.equal(c[n].src.size, disk[P + n].length); } }
  // le copie e gli originali vanno ancora d'accordo; nei dettagli si legge; una nota mostra il testo senza la testa
  await d.click('#tabs [data-view=dossier]'); if (!await d.isVisible('#d-list')) { await d.click('.open-folder:has-text("Lavoro")'); } await d.click('#p-file'); await d.waitForSelector('#d-check-text:has-text("nessuna novità")'); await mine('testo.md').locator('.file-main').click(); await d.waitForSelector('#note-body .md h2:text-is("Ciao")'); assert.equal(await d.locator('#note-body .md hr').count(), 0); await d.click('#note-end');
  // un tag tolto sparisce anche dal file, dalla copia e dall'originale
  await d.click('#d-mark'); await mine('scritta.jpg').locator('input').check(); await mine('testo.md').locator('input').check(); await d.click('#m-tag'); await pick('prima'); await d.fill('#tagger-new', 'seconda'); await save(); await d.click('#m-end'); await until(() => inn(disk[`${P}scritta.jpg`], 'seconda') && inn(disk[`${P}testo.md`], 'seconda')); assert.ok(!inn(disk[`${P}scritta.jpg`], 'prima') && !inn(disk[`${P}testo.md`], 'prima')); await until(async () => (await copies())['testo.md'].hash === await sha(disk[`${P}testo.md`]));
  // una nota cambiata qui aggiorna, se si vuole, anche l'originale sul telefono, con i suoi tag
  await d.click('#toast').catch(() => {}); await mine('testo.md').locator('.file-main').click(); await d.click('#note-view button:text-is("Testo")'); await d.fill('#note-text', '# Nuovo\n'); await d.click('#note-end'); await d.waitForSelector('#both[open]'); await d.click('#both-yes'); await d.waitForSelector('#toast-text:text-is("Salvata qui e nell’originale")'); assert.ok(inn(disk[`${P}testo.md`], '# Nuovo')); await until(() => disk[`${P}testo.md`].toString() === '---\ntags: [seconda]\n---\n# Nuovo\n');
  // Seafile: senza rete aspetta, poi scrive
  if (!real) { const dir = tree.casa.dirs['/']; dir['lontana.jpg'] = photo; await d.click('#d-file'); await d.click('#at-sea'); await d.click('.sea-dir:has-text("Casa")'); await row('lontana.jpg').waitFor(); await tag(['lontana.jpg'], 'nuvola'); lan = false; await d.click('#sea-close'); await d.waitForTimeout(3200); assert.ok(dir['lontana.jpg'] === photo); lan = true; await d.reload(); await until(() => inn(dir['lontana.jpg'], '<rdf:li>nuvola</rdf:li>')); delete dir['lontana.jpg']; await d.click('#tabs [data-view=dossier]'); await d.click('.open-folder:has-text("Lavoro")'); await d.click('#p-file'); }
  await d.evaluate(() => localStorage.setItem('tag-nei-file', 'no')); await d.click('#d-mark'); for (const n of names.slice(0, 3)) await mine(n).locator('input').check(); await d.click('#m-del'); await d.click('#bulk-go'); await idle(d); await d.waitForFunction((n) => document.querySelectorAll('#d-list li.file').length === n, was); if (await d.isVisible('#m-end')) await d.click('#m-end'); for (const k of Object.keys(disk)) if (k.includes('/Prova dentro/')) delete disk[k]; console.log('ok tag nei file'); }
// tag: dagli originali alle copie e viceversa, filtri, ordine, file rinominati e spostati, annulla
{ const P = `${R}/Prova tag/`, row = (n) => d.locator(`#sea-list li:has(.pick-text > span:text-is("${n}"))`), tags = (l) => l.locator('.tag').allTextContents(), hold = async (l) => { await l.evaluate((n) => n.scrollIntoView({ block: 'center' })); const b = await l.boundingBox(); await d.mouse.move(b.x + 100, b.y + 15); await d.mouse.down(); await d.waitForSelector('#peek[open]'); await d.mouse.up(); };
  const order = () => d.locator('#sea-list .pick-text > span:first-child').allTextContents(), pick = (t) => d.click(`#tagger-list .tag-pick:text-is("#${t}")`), save = () => d.click('#tagger-form .primary'), mine = (n) => d.locator(`#d-list li.file:has(.title:text-is("${n}"))`), names = () => d.locator('#d-list li.file .title').allTextContents(), filter = (v) => d.selectOption('#q-tag', v), found = (t) => d.waitForSelector(`#sea-found:text-is("${t}")`);
  ['alfa.txt', 'beta.txt', 'gamma.txt', 'delta.txt'].forEach((n, i) => { disk[P + n] = Buffer.from('tag'.repeat(30 + i)); }); const was = await d.locator('#d-list li.file').count();
  await d.click('#d-file'); await d.click('#at-phone'); await d.click('.sea-dir:has-text("Prova tag")'); await row('alfa.txt').waitFor();
  for (const n of ['alfa', 'beta']) await row(`${n}.txt`).locator('input').check(); await d.click('#sea-tag'); assert.match(await d.textContent('#tagger-title'), /Tag di 2 file/); await d.fill('#tagger-new', '#Fatture, casa nuova'); await d.keyboard.press('Enter'); await d.shot('tag-scelta'); await save();
  assert.deepEqual(await tags(row('alfa.txt')), ['#casa nuova', '#Fatture']); await d.waitForSelector('#sea-did-text:has-text("Tag aggiornati in 2 file")'); await d.shot('tag-elenco');
  // colori: diversi tra loro, uguali ovunque, modificabili
  { const c = (s) => d.locator(s).first().evaluate((n) => n.style.getPropertyValue('--c')), T_ = '#sea-list .tag:text-is("#Fatture")', old = await c(T_), house = await c('#sea-list .tag:text-is("#casa nuova")'); assert.ok(old && house && old !== house); await d.click('#sea-tag'); assert.equal(await c('#tagger-list .tag-pick:text-is("#Fatture")'), old); await d.click('#tagger-tint'); await pick('Fatture'); assert.match(await d.textContent('#colors-title'), /#Fatture/); await d.shot('tag-colori'); await d.click('#color-list .swatch[aria-label^="Verde"]:not([aria-label*=tenue])'); assert.match(await c(T_), /^hsl\(135/); assert.equal(await d.getAttribute('#tagger-list .tag-pick:text-is("#Fatture")', 'aria-pressed'), 'true'); await d.shot('tag-scelta'); await d.click('#tagger-no'); }
  // solo su alcuni, poi annulla
  await row('beta.txt').locator('input').uncheck(); await row('gamma.txt').locator('input').check(); await d.click('#sea-tag'); assert.equal(await d.getAttribute('#tagger-list .tag-pick:text-is("#Fatture")', 'aria-pressed'), 'mixed'); await pick('Fatture'); await pick('casa nuova'); await pick('casa nuova'); await d.fill('#tagger-new', 'fatture'); await save();
  assert.deepEqual(await tags(row('gamma.txt')), ['#Fatture']); assert.deepEqual(await tags(row('alfa.txt')), ['#Fatture']); await d.click('#sea-did-undo'); assert.deepEqual(await tags(row('alfa.txt')), ['#casa nuova', '#Fatture']); assert.equal(await row('gamma.txt').locator('.tag').count(), 0);
  // ordine nella cartella, filtri, ricerca scritta
  await d.click('#sea-none'); await d.click('#q-more summary'); await d.selectOption('#q-sort', 'tag'); assert.deepEqual(await order(), ['alfa.txt', 'beta.txt', 'delta.txt', 'gamma.txt']); await d.selectOption('#q-sort', 'path'); assert.deepEqual(await order(), ['alfa.txt', 'beta.txt', 'delta.txt', 'gamma.txt']); await d.selectOption('#q-sort', 'size'); assert.deepEqual(await order(), ['delta.txt', 'gamma.txt', 'beta.txt', 'alfa.txt']); await d.shot('tag-filtri'); await d.selectOption('#q-sort', '');
  await filter('Fatture'); await found('2 risultati'); await filter('*'); await found('2 risultati'); await filter('-'); await d.fill('#sea-find', 'gamma'); await found('1 risultato'); await d.click('#q-reset'); await d.fill('#sea-find', '#fatt alfa'); await found('1 risultato'); await d.fill('#sea-find', 'tag:"casa nuova" -#fatture'); await d.waitForSelector('#sea-empty:text("Nessun file trovato")'); await d.fill('#sea-find', ''); await row('gamma.txt').waitFor(); await d.click('#q-more summary');
  // dall'anteprima; rinominando il tag segue; un file nuovo con il nome di uno eliminato non lo eredita
  await hold(row('gamma.txt').locator('label')); await d.click('#peek-tag'); await pick('casa nuova'); await save(); await d.waitForSelector('#peek-did-text:text-is("Tag aggiornati")'); await d.click('#peek-more'); await d.waitForSelector('#peek-info .tag:text-is("#casa nuova")'); await d.shot('tag-anteprima'); await d.click('#peek-more');
  await d.click('#peek-edit'); await d.fill('#peek-new', 'gamma bis'); await d.keyboard.press('Enter'); await d.waitForSelector('#peek-name:text-is("gamma bis.txt")'); await d.click('#peek-delete'); await d.click('#peek-yes'); await d.waitForSelector('#peek-undo:not([hidden])'); await d.click('#peek-undo'); await d.waitForSelector('#peek-name:text-is("gamma bis.txt")'); await d.click('#peek-close'); assert.deepEqual(await tags(row('gamma bis.txt')), ['#casa nuova']);
  // aggiunti alla relazione portano i tag; filtro e ordine anche lì; cambiandoli dalla copia cambiano sull'originale
  for (const n of ['alfa.txt', 'gamma bis.txt', 'delta.txt']) await row(n).locator('input').check(); await d.click('#sea-ok'); await mine('delta.txt').waitFor(); await d.waitForFunction((n) => document.querySelectorAll('#d-list li.file').length === n, was + 3); assert.deepEqual(await tags(mine('alfa.txt')), ['#casa nuova', '#Fatture']);
  await d.selectOption('#d-sort', 'tag'); assert.deepEqual((await names()).slice(0, 2), ['gamma bis.txt', 'alfa.txt']); await d.click('#d-tags .tag-pick:text-is("#Fatture")'); assert.deepEqual(await names(), ['alfa.txt']); await d.click('#d-tags .tag-pick:text-is("#casa nuova")'); assert.deepEqual(await names(), ['alfa.txt']); await d.click('#d-tags .tag-pick:text-is("#Fatture")'); assert.equal((await names()).length, 2); await d.evaluate(() => scrollTo(0, 0)); await d.shot('tag-relazione');
  await d.click('#d-mark'); await d.click('#m-all'); await d.click('#m-tag'); await pick('casa nuova'); await d.fill('#tagger-new', 'archivio'); await save(); await d.waitForFunction(() => document.querySelectorAll('#d-tags .tag-pick').length === 2); await d.click('#m-end'); assert.equal(await d.locator('#d-tags [aria-pressed=true]').count(), 0); assert.deepEqual(await tags(mine('alfa.txt')), ['#archivio', '#Fatture']);
  // spostati fuori dall'app: senza copie (beta) e con una copia (alfa); tutto resta dopo il riavvio
  disk[`${R}/Prova tag/altrove/beta.txt`] = disk[`${P}beta.txt`]; delete disk[`${P}beta.txt`]; disk[`${R}/Prova tag/altrove/alfa.txt`] = disk[`${P}alfa.txt`]; delete disk[`${P}alfa.txt`];
  await d.reload(); await d.click('#tabs [data-view=dossier]'); await d.click('.open-folder:has-text("Lavoro")'); await d.click('#p-file'); assert.equal(await d.inputValue('#d-sort'), 'tag'); assert.match(await mine('alfa.txt').locator('.tag:text-is("#Fatture")').evaluate((n) => n.style.getPropertyValue('--c')), /^hsl\(135/); assert.deepEqual(await tags(mine('alfa.txt')), ['#archivio', '#Fatture']); await d.selectOption('#d-sort', '');
  await d.click('#d-file'); await d.click('#at-phone'); await d.click('.sea-dir:has-text("Prova tag")'); await d.click('.sea-dir:has-text("altrove")'); await row('beta.txt').locator('.tag').first().waitFor(); assert.deepEqual(await tags(row('beta.txt')), ['#casa nuova', '#Fatture']); await row('alfa.txt').locator('.tag').first().waitFor(); assert.deepEqual(await tags(row('alfa.txt')), ['#archivio', '#Fatture']); await d.click('#sea-close');
  // via le copie di prova
  await d.click('#d-mark'); for (const n of ['alfa.txt', 'gamma bis.txt', 'delta.txt']) await mine(n).locator('input').check(); await d.click('#m-del'); await d.click('#bulk-go'); await idle(d); await d.waitForFunction((n) => document.querySelectorAll('#d-list li.file').length === n, was); if (await d.isVisible('#m-end')) await d.click('#m-end'); for (const k of Object.keys(disk)) if (k.includes('Prova tag') || k.includes('gamma')) delete disk[k]; console.log('ok tag'); }
// in massa sugli originali: seleziona, rinomina, elimina, sposta e copia tra telefono e Seafile, cartelle, griglia, condivisione
{ const T = `${R}/Prova/`, B = (n) => Buffer.from(n.repeat(3)), on = () => Object.keys(disk).filter((k) => k.startsWith(`${R}/Prova`) && !k.includes('/.')).map((k) => k.slice(R.length)).sort(), did = (t) => d.waitForSelector(`#sea-did-text:has-text("${t}")`), dirs = (n) => d.waitForFunction((n) => document.querySelectorAll('#sea-list label').length === n, n);
  for (const n of ['IMG_1.jpg', 'IMG_2.jpg', 'IMG_10.jpg', 'note.txt']) disk[T + n] = n.endsWith('jpg') ? photo : B(n);
  await d.click('#d-file'); await d.click('#at-phone'); await d.click('.sea-dir:has-text("Prova")'); await dirs(4); await d.click('#sea-all'); assert.equal(await d.textContent('#sea-count'), '4 selezionati'); assert.match(await d.textContent('#sea-all'), /Deseleziona/); await d.click('#sea-list label:has-text("note")'); await d.shot('massa-selezione');
  // griglia: miniature, spunte, anteprima grande
  await d.click('#sea-grid'); await d.waitForFunction(() => document.querySelectorAll('#grid-list img').length === 3); await d.shot('massa-griglia'); await d.click('.tile:has-text("IMG_10")'); assert.equal(await d.textContent('#grid-title'), '2 selezionati'); { const b = await d.locator('.tile:has-text("IMG_1.jpg")').boundingBox(); await d.mouse.move(b.x + 60, b.y + 60); await d.mouse.down(); await d.waitForSelector('#peek[open] img'); await d.mouse.up();
    // zoom: due dita, il punto resta fermo, un dito sposta senza cambiare file, doppio tocco esce
    { const cdp = await d.context().newCDPSession(d), t = (type, ...p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p.map(([x, y], id) => ({ x, y, id })) }), box = () => d.locator('#peek-body > img').boundingBox(), calm = () => d.waitForFunction(() => !document.querySelector('#peek-body > img').getAnimations().length), name = await d.textContent('#peek-name');
      const b0 = await box(), fx = b0.x + b0.width * .3, fy = b0.y + b0.height * .5; await t('touchStart', [fx - 30, fy], [fx + 30, fy]); for (let k = 1; k <= 10; k++) await t('touchMove', [fx - 30 - k * 6, fy], [fx + 30 + k * 6, fy]); const b1 = await box(); assert.ok(Math.abs(b1.width / b0.width - 3) < .05, `zoom ${b1.width / b0.width}`); await t('touchEnd'); await calm(); await d.shot('zoom');
      const b2 = await box(), v = await d.locator('#peek-body').boundingBox(); assert.ok(b2.width > 2.9 * b0.width && b2.x <= v.x + 1 && b2.x + b2.width >= v.x + v.width - 1); assert.ok(Math.abs((fx - b2.x) / b2.width - .3) < .03, `fermo ${(fx - b2.x) / b2.width}`);
      await t('touchStart', [300, fy]); for (let k = 1; k <= 8; k++) await t('touchMove', [300 - k * 20, fy]); await t('touchEnd'); const b3 = await box(); assert.ok(b3.x < b2.x - 100); assert.equal(await d.textContent('#peek-name'), name);
      for (let i = 0; i < 2; i++) { await t('touchStart', [200, fy]); await t('touchEnd'); } await calm(); assert.ok(Math.abs((await box()).width - b0.width) < 1); await d.waitForTimeout(400);
      for (let i = 0; i < 2; i++) { await t('touchStart', [200, fy]); await t('touchEnd'); } await calm(); assert.ok((await box()).width > 2.4 * b0.width); await t('touchStart', [100, fy], [300, fy]); for (let k = 1; k <= 9; k++) await t('touchMove', [100 + k * 9, fy], [300 - k * 9, fy]); await t('touchEnd'); await calm(); assert.ok(Math.abs((await box()).width - b0.width) < 1); await d.waitForTimeout(400); console.log('ok zoom');
      // su: dettagli; giù li chiude
      await t('touchStart', [200, fy]); for (let k = 1; k <= 8; k++) await t('touchMove', [200, fy - k * 12]); await t('touchEnd'); await d.waitForSelector('#peek-info dd:has-text("1600 × 1200 (1,9 megapixel)")'); assert.match(await d.textContent('#peek-info'), /IMG_1\.jpg.*Modificato.*Telefono/); await d.waitForTimeout(200); await d.shot('dettagli');
      await t('touchStart', [200, fy - 60]); for (let k = 1; k <= 8; k++) await t('touchMove', [200, fy - 60 + k * 12]); await t('touchEnd'); assert.equal(await d.isVisible('#peek-info'), false); assert.equal(await d.isVisible('#peek'), true); console.log('ok dettagli');
      // giù: poco torna al suo posto, tanto chiude, e non tocca la griglia sotto
      await t('touchStart', [200, fy]); for (let k = 1; k <= 6; k++) { await t('touchMove', [200, fy + k * 10]); await d.waitForTimeout(20); } await d.waitForTimeout(120); await t('touchEnd'); await d.waitForTimeout(250); assert.equal(await d.isVisible('#peek'), true); assert.equal(await d.evaluate(() => document.getElementById('peek').style.transform), '');
      await t('touchStart', [200, fy]); for (let k = 1; k <= 9; k++) await t('touchMove', [200, fy + k * 20]); await d.shot('giu'); await t('touchEnd'); await d.waitForSelector('#peek', { state: 'hidden' }); assert.equal(await d.isVisible('#grid'), true); console.log('ok giù'); } await d.waitForSelector('#peek', { state: 'hidden' }); } assert.equal(await d.textContent('#grid-title'), '2 selezionati'); await d.click('.tile:has-text("IMG_10")');
  // dimensione della griglia: tasti, due dita (continuo, poi si ferma a uno scalino), e resta scelta
  { const cols = () => d.evaluate(() => getComputedStyle(document.getElementById('grid-list')).gridTemplateColumns.split(' ').length), w = () => d.evaluate(() => document.querySelector('#grid-list li').getBoundingClientRect().width), calmG = () => d.waitForFunction(() => !document.getElementById('grid-list').style.transform && !document.getElementById('grid-list').getAnimations({ subtree: true }).length);
    await d.click('#grid-end'); for (let i = 1; i < 40; i++) disk[`${T}z${i}.txt`] = B('z'); await d.click('#sea-close'); await d.click('#d-file'); await d.click('#at-phone'); await d.click('.sea-dir:has-text("Prova")'); await dirs(43); await d.click('#sea-all'); await d.click('#sea-grid'); await d.waitForFunction(() => document.querySelectorAll('#grid-list img').length === 3);
    assert.equal(await cols(), 2); await d.click('#grid-less'); assert.equal(await cols(), 3); await calmG(); await d.click('#grid-more'); await d.click('#grid-more'); assert.equal(await cols(), 1); assert.equal(await d.isDisabled('#grid-more'), true); await calmG(); await d.shot('griglia-1'); await d.click('#grid-less'); await calmG();
    await d.evaluate(() => { document.getElementById('grid').scrollTop = 900; }); const cdp = await d.context().newCDPSession(d), touch = (type, ...p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p.map(([x, y], id) => ({ x, y, id })) });
    const row = (t) => d.evaluate((t) => { const l = [...document.querySelectorAll('.tile')], r = (t ? l.find((x) => x.title === t) : l.find((x) => { const r = x.getBoundingClientRect(); return r.top < 420 && r.bottom > 420; })).getBoundingClientRect(), x = t ?? l.find((x) => { const r = x.getBoundingClientRect(); return r.top < 420 && r.bottom > 420 && r.left < 150; }).title; return [x, r.top < 424 && r.bottom > 416]; }, t), was = (await row())[0], sizes = [], n0 = await d.textContent('#grid-title');
    await touch('touchStart', [95, 420], [295, 420]); for (let k = 0; k <= 20; k++) { await touch('touchMove', [95 + k * 3.2, 420], [295 - k * 3.2, 420]); sizes.push(await d.evaluate(() => { const l = document.getElementById('grid-list'), m = new DOMMatrix(getComputedStyle(l).transform); return l.firstChild.offsetWidth * m.a; })); if (k === 7) await d.shot('griglia-pinch'); }
    for (let i = 1; i < sizes.length; i++) assert.ok(sizes[i] < sizes[i - 1] + .6 && sizes[i - 1] - sizes[i] < 9, `salto: ${sizes.map(Math.round)}`);
    assert.deepEqual(await row(was), [was, true]); await touch('touchEnd'); await calmG(); const n = await cols(); assert.ok(n >= 5, `colonne ${n}`); assert.ok(Math.abs(await w() - sizes.at(-1)) < 12); await d.shot('griglia-piccola'); assert.equal(await d.textContent('#grid-title'), n0);
    await d.click('#grid-end'); await d.click('#sea-grid'); await d.waitForSelector('#grid-list li'); assert.equal(await cols(), n);
    await touch('touchStart', [150, 420], [240, 420]); for (let k = 0; k <= 10; k++) await touch('touchMove', [150 - k * 10, 420], [240 + k * 10, 420]); await touch('touchEnd'); await calmG(); assert.equal(await cols(), 2);
    await d.click('#grid-end'); for (let i = 1; i < 40; i++) delete disk[`${T}z${i}.txt`]; await d.click('#sea-close'); await d.click('#d-file'); await d.click('#at-phone'); await d.click('.sea-dir:has-text("Prova")'); await dirs(4); await d.click('#sea-all'); await d.click('#sea-list label:has-text("note")'); await d.click('#sea-grid'); await d.waitForSelector('#grid-list img'); console.log('ok griglia', sizes.map(Math.round).join()); }
  // rinomina con regola, e indietro
  await d.click('#grid-name'); await d.waitForSelector('#bulk[open]'); assert.equal(await d.isDisabled('#bulk-go'), true); await d.fill('#b-find', 'img_'); await d.fill('#b-to', 'Mare $1 '); await d.waitForSelector('#bulk-list .new:text-is("Mare $1 10.jpg")'); await d.shot('massa-rinomina');
  await d.selectOption('#b-mode', 'number'); await d.fill('#b-base', 'Mare'); await d.fill('#b-start', '9'); assert.deepEqual(await d.locator('#bulk-list .new').allTextContents(), ['Mare 09.jpg', 'Mare 10.jpg', 'Mare 11.jpg']); await d.click('#bulk-go'); await idle(d); await did('Rinominati 3 file'); assert.deepEqual(on(), ['/Prova/Mare 09.jpg', '/Prova/Mare 10.jpg', '/Prova/Mare 11.jpg', '/Prova/note.txt']); assert.equal(await d.textContent('#sea-count'), '3 selezionati'); await d.shot('massa-fatto');
  await d.click('#sea-did-undo'); await did('Nomi di prima'); assert.deepEqual(on(), ['/Prova/IMG_1.jpg', '/Prova/IMG_10.jpg', '/Prova/IMG_2.jpg', '/Prova/note.txt']);
  // elimina e annulla
  await d.click('#sea-del'); assert.match(await d.textContent('#bulk-text'), /3 da Telefono \/ Prova\..*30 giorni/); await d.shot('massa-elimina'); await d.click('#bulk-go'); await idle(d); await did('Eliminati 3 file'); assert.deepEqual(on(), ['/Prova/note.txt']); await dirs(1); await d.click('#sea-did-undo'); await did('Ripristinati 3 file'); await dirs(4);
  // cartella nuova, sposta, annulla
  await d.click('#sea-mk'); await d.fill('#mk-name', 'Estate'); await d.press('#mk-name', 'Enter'); await did('Creata la cartella'); await d.waitForSelector('.sea-dir:has-text("Estate")'); await d.click('#sea-mk'); await d.fill('#mk-name', 'Estate'); await d.click('#mk-go'); await d.waitForSelector('#mk-error:has-text("già qualcosa")'); await d.click('#mk-no');
  await d.click('#sea-list label:has-text("IMG_1.jpg")'); await d.click('#sea-list label:has-text("IMG_2.jpg")'); await d.click('#sea-move'); await d.click('#dest-list .sea-dir:has-text("Estate")'); await d.waitForSelector('#dest-path:has-text("Telefono / Prova / Estate")'); await d.shot('massa-sposta'); await d.click('#dest-go'); await idle(d); await did('Spostati 2 file'); await dirs(2); assert.ok(disk[`${T}Estate/IMG_1.jpg`]); await d.click('#sea-did-undo'); await did('Tutto come prima'); await dirs(4); assert.ok(!disk[`${T}Estate/IMG_1.jpg`]);
  // telefono -> Seafile (sposta) e Seafile -> telefono (copia)
  await d.click('#sea-list label:has-text("note.txt")'); await d.click('#sea-list label:has-text("IMG_2.jpg")'); await d.click('#sea-move'); await d.click('#to-sea'); await d.click('#dest-list .sea-dir:has-text("Casa")'); await d.waitForSelector('#dest-path:text-is("Casa & lavoro")'); await d.click('#dest-mk'); await d.fill('#mk-name', 'Dal telefono'); await d.click('#mk-go'); await d.waitForSelector('#dest-path:has-text("Dal telefono")'); await d.click('#dest-go'); await idle(d); await did('Spostati 2 file. In Casa & lavoro / Dal telefono'); assert.deepEqual(on(), ['/Prova/IMG_1.jpg', '/Prova/IMG_10.jpg']);
  await d.click('#at-sea'); await d.click('.sea-dir:has-text("Casa")'); await d.click('.sea-dir:has-text("Dal telefono")'); await dirs(2); await d.click('#sea-all'); await d.click('#sea-copy'); await d.click('#to-phone'); await d.click('#dest-list .sea-dir:has-text("Prova")'); await d.waitForSelector('#dest-path:text-is("Telefono / Prova")'); await d.click('#dest-go'); await idle(d); await did('Copiati 2 file'); assert.equal(disk[`${T}note.txt`].toString(), B('note.txt').toString()); assert.deepEqual(disk[`${T}IMG_2.jpg`], photo);
  await d.click('#sea-did-undo'); await did('Tutto come prima'); assert.ok(!disk[`${T}note.txt`]);
  // dentro Seafile: rinomina, copia in un'altra libreria, elimina, annulla
  await d.click('#sea-all'); await d.click('#sea-name'); await d.selectOption('#b-mode', 'add'); await d.fill('#b-before', 'è #1 '); await d.click('#bulk-go'); await idle(d); await did('Rinominati 2 file'); await d.waitForSelector('#sea-list label:has-text("è #1 note.txt")'); await d.click('#sea-move'); await d.click('#dest-up'); await d.waitForSelector('#dest-path:text-is("Casa & lavoro")'); await d.click('#dest-go'); await idle(d); await did('Spostati 2 file. In Casa & lavoro.'); await dirs(0); await d.click('#sea-did-undo'); await did('Tutto come prima'); await dirs(2);
  await d.click('#sea-all'); await d.click('#sea-del'); assert.match(await d.textContent('#bulk-text'), /2 da Seafile \(Casa & lavoro \/ Dal telefono\).*cestino del server/); await d.click('#bulk-go'); await idle(d); await did('Eliminati 2 file'); await dirs(0); await d.click('#sea-did-undo'); await did('Ripristinati 2 file'); await dirs(2);
  // condividi un originale del telefono: passa l'indirizzo del file, senza copie
  await d.click('#at-phone'); await d.click('.sea-dir:has-text("Prova")'); await d.click('#sea-list label:has-text("IMG_10")'); await d.click('#sea-share'); await d.waitForFunction(() => window.shared?.length); assert.deepEqual(await d.evaluate(() => window.shared[0].files), [`file://${T}IMG_10.jpg`]); await d.click('#sea-close'); }
// gli stessi comandi dall'anteprima, sul file mostrato
{ const T = `${R}/Triage/`, has = (n) => Object.keys(disk).includes(n), did = (t) => d.waitForSelector(`#peek-did-text:has-text("${t}")`), name = (n) => d.waitForSelector(`#peek-name:text-is("${n}")`), count = (t) => d.waitForFunction((t) => document.getElementById('peek-count').textContent === t, t), shut = async () => { await d.click('#peek-close'); await d.waitForSelector('#peek', { state: 'hidden' }); };
  const hold = async (sel) => { const l = d.locator(sel).first(); await l.evaluate((n) => n.scrollIntoView({ block: 'center' })); const b = await l.boundingBox(); await d.mouse.move(b.x + 90, b.y + 20); await d.mouse.down(); await d.waitForSelector('#peek[open]'); await d.mouse.up(); await d.waitForTimeout(60); };
  for (const n of ['a.txt', 'b.txt', 'c.txt']) disk[T + n] = Buffer.from(`triage ${n}`); disk[`${T}Fatti/z.txt`] = Buffer.from('z');
  await d.click('#d-file'); await d.click('#at-phone'); await d.click('.sea-dir:has-text("Triage")'); await hold('#sea-list label:has-text("a.txt")'); await count('File 1 di 3');
  await d.check('#peek-on'); await count('File 1 di 3, 1 selezionato'); await d.click('#peek-next'); await name('b.txt'); assert.equal(await d.isChecked('#peek-on'), false); await d.check('#peek-on'); await count('File 2 di 3, 2 selezionati'); await d.click('#peek-prev'); assert.equal(await d.isChecked('#peek-on'), true); await d.waitForSelector('#peek-body pre'); await d.shot('comandi-anteprima');
  await shut(); assert.equal(await d.textContent('#sea-count'), '2 selezionati'); assert.ok(await d.isChecked('#sea-list li:has-text("b.txt") input'));
  // aggiungi e togli
  await hold('#sea-list label:has-text("b.txt")'); await d.click('#peek-add'); await did('Aggiunto a Lavoro'); await d.waitForSelector('#peek-add[aria-pressed=true]:has-text("Già aggiunto")'); assert.equal((await d.stored()).filter((f) => f.name === 'b.txt' && !f.gone).length, 1); await d.shot('comandi-aggiunto');
  await d.click('#peek-add'); await did('Tolto da Lavoro'); await d.waitForSelector('#peek-add[aria-pressed=false]'); await d.click('#peek-undo'); await d.waitForSelector('#peek-add[aria-pressed=true]'); await d.click('#peek-add'); await d.waitForSelector('#peek-add[aria-pressed=false]'); assert.ok(has(`${T}b.txt`));
  // copia: resta selezionato. Sposta: si passa al prossimo, e Annulla lo riporta con la sua spunta
  await d.click('#peek-copy'); await d.click('#dest-list .sea-dir:has-text("Fatti")'); await d.waitForSelector('#dest-path:has-text("Fatti")'); await d.click('#dest-go'); await idle(d); await did('Copiato in Telefono / Triage / Fatti: b.txt'); assert.ok(has(`${T}b.txt`) && has(`${T}Fatti/b.txt`)); assert.equal(await d.isChecked('#peek-on'), true); await d.click('#peek-undo'); await did('Tutto come prima'); assert.ok(!has(`${T}Fatti/b.txt`) && has(`${T}b.txt`));
  await d.click('#peek-move'); await d.click('#dest-list .sea-dir:has-text("Fatti")'); await d.waitForSelector('#dest-path:has-text("Fatti")'); await d.click('#dest-go'); await idle(d); await did('Spostato in Telefono / Triage / Fatti: b.txt'); await name('c.txt'); await count('File 2 di 2, 1 selezionato'); assert.ok(!has(`${T}b.txt`) && has(`${T}Fatti/b.txt`)); await d.shot('comandi-spostato'); await d.click('#peek-undo'); await did('Tutto come prima'); await name('b.txt'); await count('File 2 di 3, 2 selezionati'); assert.ok(has(`${T}b.txt`) && !has(`${T}Fatti/b.txt`));
  // elimina e annulla: la spunta torna
  await d.click('#peek-delete'); await d.click('#peek-yes'); await did('Eliminato: b.txt'); await count('File 2 di 2, 1 selezionato'); await d.click('#peek-undo'); await name('b.txt'); await count('File 2 di 3, 2 selezionati');
  const shares = await d.evaluate(() => window.shared?.length ?? 0); await d.click('#peek-share'); await d.waitForFunction((n) => window.shared?.length > n, shares); assert.deepEqual(await d.evaluate(() => window.shared.at(-1).files), [`file://${T}b.txt`]);
  // verso Seafile, e dalla griglia
  await d.click('#peek-move'); await d.click('#to-sea'); await d.click('#dest-list .sea-dir:has-text("Casa")'); await d.waitForSelector('#dest-path:text-is("Casa & lavoro")'); await d.click('#dest-go'); await idle(d); await did('Spostato in Casa & lavoro: b.txt'); assert.ok(!has(`${T}b.txt`)); await d.click('#peek-undo'); await did('Tutto come prima'); assert.ok(has(`${T}b.txt`)); await shut();
  await d.click('#sea-grid'); await hold('.tile:has-text("a.txt")'); await count('File 1 di 2, 2 selezionati'); await d.uncheck('#peek-on'); await shut(); await d.waitForSelector('#grid-title:text-is("1 selezionato")'); await hold('.tile:has-text("b.txt")'); await d.click('#peek-move'); await d.click('#dest-list .sea-dir:has-text("Fatti")'); await d.waitForSelector('#dest-path:has-text("Fatti")'); await d.click('#dest-go'); await idle(d); await did('Spostato'); await name('a.txt'); await shut(); await d.waitForFunction(() => document.querySelectorAll('.tile').length === 1); await d.click('#grid-end'); await d.waitForSelector('#sea-did-text:has-text("Spostato in")'); await d.click('#sea-close');
  // scheda File: la selezione comincia anche da qui, e si sposta in un'altra relazione
  const row = (await d.locator('#d-list .file-main .title').first().textContent()); await hold('#d-list .file-main'); assert.equal(await d.isVisible('#peek-add'), false); assert.equal(await d.isVisible('#peek-copy'), false); await d.check('#peek-on'); await d.waitForFunction(() => /1 selezionato$/.test(document.getElementById('peek-count').textContent)); await d.waitForTimeout(100); await d.shot('comandi-file');
  await d.click('#peek-move'); await d.waitForSelector('#bulk[open] #b-folder'); await d.selectOption('#b-folder', ''); await d.click('#bulk-go'); await idle(d); await did('Senza relazione'); await d.waitForFunction((n) => ![...document.querySelectorAll('#d-list .title')].some((x) => x.textContent === n), row); await d.click('#peek-undo'); await name(row); await d.waitForFunction((n) => [...document.querySelectorAll('#d-list .title')].some((x) => x.textContent === n), row);
  await d.click('#peek-share'); await d.waitForFunction((n) => window.shared?.length > n, shares + 1); await shut(); if (await d.isVisible('#m-end')) await d.click('#m-end'); }
// Word ed Excel
{ for (const n of ['lettera.docx', 'lettera.doc', 'spese.xlsx', 'spese.xls']) disk[`${R}/Ufficio/${n}`] = await readFile(`test/office/${n}`);
  disk[`${R}/Ufficio/banca.xls`] = Buffer.from('<html><body><table><tr><td>Saldo</td><td>12,50</td></tr></table><script>parent.x=1</script></body></html>'); disk[`${R}/Ufficio/rotto.docx`] = Buffer.from('PK\x03\x04boh');
  await d.click('#d-file'); await d.click('#at-phone'); await d.click('.sea-dir:has-text("Ufficio")');
  const see = async (n, sel, text) => { const l = d.locator(`#sea-list label:has-text("${n}")`).first(); await l.evaluate((x) => x.scrollIntoView({ block: 'center' })); const b = await l.boundingBox(); await d.mouse.move(b.x + 120, b.y + 20); const t = Date.now(); await d.mouse.down(); await d.waitForSelector(`#peek-body ${sel}:has-text("${text}")`); console.log(`anteprima ${n}: ${Date.now() - t} ms`); await d.mouse.up(); await d.shot(`ufficio-${n}`); };
  const shut = async () => { await d.click('#peek-close'); await d.waitForSelector('#peek', { state: 'hidden' }); };
  await see('lettera.docx', 'h3', 'Contratto'); await shut(); await see('lettera.doc', 'td', 'r1c2'); await shut(); await see('spese.xlsx', '.num', '1.234,50 €'); await d.click('#peek-body .chip:has-text("Altro")'); await d.waitForSelector('#peek-body td:has-text("secondo foglio")'); await shut(); await see('spese.xls', '.num', '25%'); await shut(); await see('banca.xls', 'td', 'Saldo'); await shut();
  await d.click('#sea-all'); await d.click('#sea-grid'); await d.waitForFunction(() => document.querySelectorAll('#grid-list pre').length >= 5); await d.shot('ufficio-griglia'); await d.click('#grid-end'); await d.click('#sea-close'); }
// "Già aggiunto": la provenienza segue l'originale, anche se lo si sposta fuori dall'app
{ const row = (n) => d.locator('#sea-list li').filter({ has: d.locator(`.pick-text > span:text-is("${n}")`) }), on = async (n) => { await row(n).locator('[role=switch]').waitFor(); assert.match(await row(n).textContent(), /Già aggiunto a Lavoro/); }, srcs = async () => (await d.stored()).filter((f) => f.src).map((f) => f.src.path).sort(), phone = async (...dirs) => { await d.click('#d-file'); await d.click('#at-phone'); for (const x of dirs) await d.click(`.sea-dir:has-text("${x}")`); }, O = `${R}/Origine/`;
  disk[`${O}ricevuta.txt`] = Buffer.from('ricevuta del gas'); disk[`${O}altra.txt`] = Buffer.from('ricevuta del GAS');
  await phone('Origine'); await row('ricevuta.txt').locator('input').check(); await d.click('#sea-ok'); await d.waitForSelector('#sea', { state: 'hidden' }); await idle(d);
  await phone('Origine'); await on('ricevuta.txt'); assert.equal(await row('altra.txt').locator('[role=switch]').count(), 0); await d.shot('gia-aggiunto'); await d.click('#sea-all'); assert.equal(await d.textContent('#sea-ok'), 'Aggiungi 1'); assert.match(await d.textContent('#sea-count'), /2 selezionati, 1 già aggiunto/); await d.click('#sea-none');
  // rinominato dall'app, poi fuori dall'app in un'altra cartella
  await row('ricevuta.txt').locator('input').check(); await d.click('#sea-name'); await d.selectOption('#b-mode', 'add'); await d.fill('#b-after', ' luglio'); await d.click('#bulk-go'); await idle(d); await on('ricevuta luglio.txt'); await d.click('#sea-close');
  disk[`${O}Casa/gas.txt`] = disk[`${O}ricevuta luglio.txt`]; delete disk[`${O}ricevuta luglio.txt`]; await phone('Origine', 'Casa'); await on('gas.txt'); assert.ok((await srcs()).includes('/Origine/Casa/gas.txt'));
  // spegnere l'interruttore toglie la copia, non l'originale
  const n = (await d.stored()).filter((f) => !f.gone).length; await row('gas.txt').locator('[role=switch]').click(); await d.waitForSelector('#sea-did-text:has-text("Tolto da Lavoro")'); await row('gas.txt').locator('[role=switch]').waitFor({ state: 'detached' }); assert.equal((await d.stored()).filter((f) => !f.gone).length, n - 1); assert.ok(disk[`${O}Casa/gas.txt`]); await d.click('#sea-did-undo'); await on('gas.txt');
  // spostato su Seafile dall'app, poi dentro Seafile fuori dall'app
  await row('gas.txt').locator('input').check(); await d.click('#sea-move'); await d.click('#to-sea'); await d.click('#dest-list .sea-dir:has-text("Casa")'); await d.waitForSelector('#dest-path:text-is("Casa & lavoro")'); await d.click('#dest-go'); await idle(d); await d.waitForSelector('#sea-did-text:has-text("Spostati 1 file")'); await d.click('#at-sea'); await d.click('.sea-dir:has-text("Casa")'); await on('gas.txt'); await d.click('#sea-close');
  if (!real) { const t = tree.casa.dirs; t['/Così è & 100%/']['bolletta gas.txt'] = t['/']['gas.txt']; delete t['/']['gas.txt']; await d.click('#d-file'); await d.click('#at-sea'); await d.click('.sea-dir:has-text("Casa")'); await d.click('.sea-dir:has-text("Così")'); await on('bolletta gas.txt'); await d.click('#sea-close'); }
  // un file aggiunto prima della 1.20, senza provenienza
  disk[`${O}vecchio.txt`] = Buffer.from('file di una volta'); await phone('Origine'); await row('vecchio.txt').locator('input').check(); await d.click('#sea-ok'); await d.waitForSelector('#sea', { state: 'hidden' }); await idle(d);
  await d.evaluate(() => new Promise((ok) => { const q = indexedDB.open('dafare'); q.onsuccess = () => { const t = q.result.transaction('files', 'readwrite'), s = t.objectStore('files'); s.getAll().onsuccess = (e) => e.target.result.forEach(({ src, ...f }) => s.put(f)); t.oncomplete = () => { q.result.close(); ok(); }; }; })); await d.reload(); await d.click('#tabs [data-view=dossier]'); await d.click('.open-folder:has-text("Lavoro")'); await d.click('#p-file');
  await phone('Origine'); await on('vecchio.txt'); await d.click('#sea-close');
  // in un'altra relazione si vede dov'è, ma si può aggiungere
  await d.click('#d-back'); await d.click('#manage-folders'); await d.fill('#folder-name', 'Viaggi'); await d.press('#folder-name', 'Enter'); await d.waitForSelector('#folder-list li:nth-child(2)'); await d.click('#close-folders'); await d.click('.open-folder:has-text("Viaggi")'); await d.click('#p-file'); await phone('Origine'); await row('vecchio.txt').locator('.added:has-text("Già aggiunto in Lavoro")').waitFor(); assert.equal(await row('vecchio.txt').locator('[role=switch]').count(), 0); await d.click('#sea-close'); await d.click('#d-back'); await d.click('.open-folder:has-text("Lavoro")'); await d.click('#p-file'); }
// percorso degli originali, controllo all'apertura, e modifiche anche all'originale
{ const T = `${R}/Origini/`, row = (n) => d.locator('#d-list .file').filter({ has: d.locator(`.title:text-is("${n}")`) }), again = async () => { await d.click('#d-back'); await d.click('.open-folder:has-text("Cantiere")'); await d.click('#p-file'); }, calm = () => d.waitForFunction(() => document.getElementById('d-check-text').textContent && !/Controllo gli/.test(document.getElementById('d-check-text').textContent)), text = () => d.textContent('#d-check-text'), blob = (n) => d.stored().then((l) => l.find((f) => f.name === n && !f.gone));
  const pick = async (...n) => { for (const x of n) await d.locator('#sea-list li').filter({ has: d.locator(`.pick-text > span:text-is("${x}")`) }).locator('input').check(); await d.click('#sea-ok'); await d.waitForSelector('#sea', { state: 'hidden' }); await idle(d); };
  for (const n of ['uno.txt', 'due.txt', 'tre.txt', 'quattro.txt']) disk[T + n] = Buffer.from(`testo di ${n}`);
  await d.click('#d-back'); await d.click('#manage-folders'); await d.fill('#folder-name', 'Cantiere'); await d.press('#folder-name', 'Enter'); await d.waitForSelector('#folder-list li:nth-child(3)'); await d.click('#close-folders'); await d.click('.open-folder:has-text("Cantiere")'); await d.click('#p-file');
  await d.click('#d-file'); await d.click('#at-phone'); await d.click('.sea-dir:has-text("Origini")'); await pick('uno.txt', 'due.txt', 'tre.txt', 'quattro.txt');
  await d.click('#d-file'); await d.click('#at-sea'); await d.click('.sea-dir:has-text("Casa")'); await pick('dati.json');
  await again(); await calm(); assert.match(await text(), /nessuna novità/); assert.match(await row('uno.txt').textContent(), /Originale: Telefono \/ Origini/); await row('dati.json').locator('.due:text-is("Originale: Seafile / Casa & lavoro")').waitFor(); await d.shot('originali-percorso');
  // cambiato, spostato e rinominato, eliminato; la data nuova con lo stesso contenuto non conta
  disk[`${T}uno.txt`] = Buffer.from('testo nuovo e più lungo'); disk[`${T}Altrove/secondo.txt`] = disk[`${T}due.txt`]; delete disk[`${T}due.txt`]; delete disk[`${T}tre.txt`];
  if (!real) tree.casa.dirs['/']['dati.json'] = '{"a": 2, "b": 3}\n';
  await d.click('#d-back'); await d.click('.open-folder:has-text("Cantiere")'); await d.waitForSelector('#d-check-go:has-text("Vedi i file")'); await calm(); await d.shot('originali-avviso'); await d.click('#d-check-go');
  await row('uno.txt').locator('.differs:has-text("è cambiato")').waitFor(); await row('due.txt').locator('.differs:has-text("spostato o rinominato")').waitFor(); await row('tre.txt').locator('.differs:has-text("non c’è più")').waitFor(); assert.equal(await row('quattro.txt').locator('.differs').count(), 0); await d.shot('originali-differenze');
  assert.match(await row('due.txt').textContent(), /Originale: Telefono \/ Origini \/ Altrove \/ secondo\.txt/); assert.equal((await blob('uno.txt')).hash, await sha('testo di uno.txt'));
  await row('due.txt').locator('.chip').click(); await row('secondo.txt').waitFor(); await row('tre.txt').locator('.chip:has-text("Ignora")').click(); await row('tre.txt').locator('.differs').waitFor({ state: 'detached' });
  await row('uno.txt').locator('.chip:has-text("Aggiorna")').click(); await row('uno.txt').locator('.differs').waitFor({ state: 'detached' }); assert.equal((await blob('uno.txt')).hash, await sha('testo nuovo e più lungo')); await d.click('#undo'); await row('uno.txt').locator('.differs').waitFor(); assert.equal((await blob('uno.txt')).hash, await sha('testo di uno.txt')); await row('uno.txt').locator('.chip:has-text("Aggiorna")').click(); await row('uno.txt').locator('.differs').waitFor({ state: 'detached' });
  if (!real) { await row('dati.json').locator('.chip:has-text("Ignora")').click(); await row('dati.json').locator('.differs').waitFor({ state: 'detached' }); }
  await again(); await calm(); assert.match(await text(), /nessuna novità/); assert.equal(await d.locator('.differs').count(), 0);
  // senza rete non è "eliminato"
  lan = false; await again(); await calm(); assert.match(await text(), /Seafile non risponde: 1 originale non controllato/); assert.equal(await d.locator('.differs').count(), 0); await d.shot('originali-senza-rete'); lan = true; await again(); await calm();
  // rinomina: prima solo la copia, poi anche l'originale
  const hold = async (n) => { const l = row(n).locator('.file-main'); await l.evaluate((x) => x.scrollIntoView({ block: 'center' })); const b = await l.boundingBox(); await d.mouse.move(b.x + 90, b.y + 20); await d.mouse.down(); await d.waitForSelector('#peek[open]'); await d.mouse.up(); await d.waitForTimeout(60); }, rename = async (n) => { await d.click('#peek-edit'); await d.fill('#peek-new', n); await d.press('#peek-new', 'Enter'); await d.waitForSelector('#both[open]'); };
  await hold('uno.txt'); await rename('primo'); await d.shot('originali-rinomina'); await d.press('#both-title', 'Tab'); await d.click('#both-only'); await d.waitForSelector('#peek-name:text-is("primo.txt")'); assert.ok(disk[`${T}uno.txt`]);
  await rename('quattro'); await d.click('#both-yes'); await d.waitForSelector('#both-error:has-text("già un file")'); assert.ok(await blob('primo.txt')); await d.click('#both-no'); await rename('inizio'); await d.click('#both-yes'); await d.waitForSelector('#peek-name:text-is("inizio.txt")'); assert.ok(disk[`${T}inizio.txt`] && !disk[`${T}uno.txt`]);
  // elimina copia e originale, dall'anteprima e dalla riga, e annulla
  await d.click('#peek-delete'); assert.match(await d.textContent('#both-text'), /Telefono \/ Origini.*30 giorni/); await d.shot('originali-elimina'); await d.click('#both-yes'); await d.waitForSelector('#peek-did-text:has-text("copia e originale")'); assert.ok(!disk[`${T}inizio.txt`]); await d.click('#peek-undo'); await d.waitForSelector('#peek-name:text-is("inizio.txt")'); await d.waitForTimeout(200); assert.ok(disk[`${T}inizio.txt`]); await d.click('#peek-close');
  await row('dati.json').locator('[aria-label^=Elimina]').click(); await d.click('#both-yes'); await row('dati.json').waitFor({ state: 'detached' }); if (!real) assert.ok(!('dati.json' in tree.casa.dirs['/'])); await d.click('#undo'); await row('dati.json').waitFor(); await d.waitForTimeout(300); if (!real) assert.ok('dati.json' in tree.casa.dirs['/']);
  await row('tre.txt').locator('[aria-label^=Elimina]').click(); await row('tre.txt').waitFor({ state: 'detached' }); assert.equal(await d.isVisible('#both'), false); await d.click('#undo'); await row('tre.txt').waitFor();
  // in massa
  await d.click('#d-mark'); for (const n of ['inizio.txt', 'quattro.txt']) await row(n).locator('input').check(); await d.click('#m-name'); await d.selectOption('#b-mode', 'add'); await d.fill('#b-before', 'X '); assert.match(await d.textContent('#bulk-also'), /2 originali/); await d.shot('originali-massa'); await d.check('#bulk-both'); await d.click('#bulk-go'); await idle(d); await row('X quattro.txt').waitFor(); assert.ok(disk[`${T}X quattro.txt`] && disk[`${T}X inizio.txt`]); await d.click('#undo'); await row('quattro.txt').waitFor(); await d.waitForFunction(() => !document.querySelector('#toast:not([hidden])')); assert.ok(disk[`${T}quattro.txt`] && disk[`${T}inizio.txt`]);
  await d.click('#m-del'); await d.click('#bulk-go'); await idle(d); await row('quattro.txt').waitFor({ state: 'detached' }); assert.ok(disk[`${T}quattro.txt`]); await d.click('#undo'); await row('quattro.txt').waitFor(); if (!(await d.isVisible('#marks'))) await d.click('#d-mark'); for (const n of ['inizio.txt', 'quattro.txt']) await row(n).locator('input').check(); await d.click('#m-del'); await d.check('#bulk-both'); await d.click('#bulk-go'); await idle(d); await row('quattro.txt').waitFor({ state: 'detached' }); assert.ok(!disk[`${T}quattro.txt`] && !disk[`${T}inizio.txt`]); await d.click('#undo'); await row('quattro.txt').waitFor(); await d.waitForTimeout(300); assert.ok(disk[`${T}quattro.txt`] && disk[`${T}inizio.txt`]); if (await d.isVisible('#m-end')) await d.click('#m-end');
  if (!real) tree.casa.dirs['/']['dati.json'] = '{"a": "è"}\n';
  // cartelle della relazione, solo nell'app
  const was = JSON.stringify(Object.keys(disk).sort()), dir = (n) => d.locator('#d-list .dir').filter({ has: d.locator(`.title:text-is("${n}")`) }), mkdir = async (n) => { await d.click('#d-mkdir'); await d.fill('#mk-name', n); await d.press('#mk-name', 'Enter'); await d.waitForSelector('#mk', { state: 'hidden' }); await dir(n).waitFor(); }, names = () => d.locator('#d-list .title').allTextContents();
  await mkdir('Contratti'); await d.click('#d-mkdir'); await d.fill('#mk-name', 'contratti'); await d.click('#mk-go'); await d.waitForSelector('#mk-error:has-text("già una cartella")'); await d.click('#mk-no'); assert.match(await dir('Contratti').textContent(), /Vuota/);
  await dir('Contratti').locator('button').click(); await d.waitForSelector('#dir-name:text-is("Contratti")'); await mkdir('Vecchi'); await d.click('#d-file'); await d.click('#at-phone'); await d.click('.sea-dir:has-text("Origini")'); disk[`${T}cinque.txt`] = Buffer.from('cinque!'); await d.click('#sea-close'); await d.click('#d-file'); await d.click('#at-phone'); await d.click('.sea-dir:has-text("Origini")'); await pick('cinque.txt'); await row('cinque.txt').waitFor(); await d.shot('cartelle-dentro'); await d.click('#dir-up'); assert.equal(await row('cinque.txt').count(), 0); assert.match(await dir('Contratti').textContent(), /1 file · 1 cartella/);
  // più file insieme, con selezione che resta passando da una cartella all'altra
  await d.click('#d-mark'); await row('tre.txt').locator('input').check(); await row('quattro.txt').locator('input').check(); await dir('Contratti').locator('button').click(); assert.match(await d.textContent('#m-count'), /^2 /); await row('cinque.txt').locator('input').check(); await d.click('#m-move'); await d.selectOption('#b-dir', { label: '\u2003Vecchi' }); await d.shot('cartelle-sposta'); await d.click('#bulk-go'); await idle(d); await row('cinque.txt').waitFor({ state: 'detached' }); assert.match(await dir('Vecchi').textContent(), /3 file/); assert.equal(await d.isVisible('#both'), false); await d.click('#undo'); await row('cinque.txt').waitFor(); await d.click('#m-move'); await d.selectOption('#b-dir', '+'); assert.equal(await d.isDisabled('#bulk-go'), true); await d.fill('#b-newdir', 'Nuovi'); await d.click('#bulk-go'); await idle(d); await dir('Nuovi').waitFor(); assert.match(await dir('Nuovi').textContent(), /3 file/); await d.click('#m-end');
  // rinomina, sposta una cartella, dall'anteprima, e dopo il riavvio
  await dir('Nuovi').locator('button').click(); await d.click('#dir-rename'); assert.equal(await d.inputValue('#mk-name'), 'Nuovi'); await d.fill('#mk-name', 'Firmati'); await d.click('#mk-go'); await d.waitForSelector('#dir-name:text-is("Firmati")'); await d.click('#dir-move'); assert.equal(await d.isVisible('#b-folder'), false); assert.ok(!(await d.locator('#b-dir option').allTextContents()).some((x) => /Firmati/.test(x))); await d.selectOption('#b-dir', ''); await d.click('#bulk-go'); await idle(d); await d.waitForSelector('#dir-up-text:text-is("Cantiere")');
  await hold('tre.txt'); await d.click('#peek-move'); await d.selectOption('#b-dir', { label: 'Contratti' }); await d.click('#bulk-go'); await idle(d); await d.waitForSelector('#peek-did-text:has-text("Cantiere / Contratti")'); await d.waitForFunction(() => document.getElementById('peek-name').textContent !== 'tre.txt'); await d.click('#peek-close');
  await d.reload(); await d.click('#tabs [data-view=dossier]'); await d.click('.open-folder:has-text("Cantiere")'); await d.click('#p-file'); await dir('Firmati').waitFor(); await calm(); assert.deepEqual((await names()).slice(0, 2), ['Contratti', 'Firmati']); assert.match(await dir('Firmati').textContent(), /2 file/); await d.shot('cartelle-elenco');
  // eliminare: si tiene il contenuto, oppure no, e si annulla
  const all = (await d.stored()).filter((f) => !f.gone).length, left = async () => (await d.stored()).filter((f) => !f.gone).length;
  await dir('Firmati').locator('button').click(); await d.click('#dir-del'); assert.match(await d.textContent('#both-text'), /2 file\. Se li tieni, passano in Cantiere\./); await d.shot('cartelle-elimina'); await d.click('#both-only'); await row('quattro.txt').waitFor(); await dir('Firmati').waitFor({ state: 'detached' }); await d.click('#undo'); await dir('Firmati').waitFor(); await row('quattro.txt').waitFor({ state: 'detached' });
  await dir('Firmati').locator('button').click(); await d.click('#dir-del'); await d.click('#both-yes'); await dir('Firmati').waitFor({ state: 'detached' }); await d.waitForTimeout(200); assert.equal(await left(), all - 2); await d.click('#undo'); await dir('Firmati').waitFor(); await d.waitForTimeout(200); assert.equal(await left(), all); await dir('Firmati').locator('button').click(); await row('quattro.txt').waitFor();
  delete disk[`${T}cinque.txt`]; assert.equal(JSON.stringify(Object.keys(disk).sort()), was);
  await d.click('#d-back'); await d.click('.open-folder:has-text("Lavoro")'); await d.click('#p-file'); }
// in massa sulle copie nella scheda File
{ const rows = () => d.locator('#d-list .file .title').allTextContents(), had = (await rows()).length; assert.ok(had >= 2);
  await d.click('#d-mark'); assert.equal(await d.isDisabled('#m-del'), true); await d.click('#m-all'); assert.match(await d.textContent('#m-count'), new RegExp(`^${had} `)); await d.shot('massa-file'); await d.click('#m-name'); await d.selectOption('#b-mode', 'case'); await d.selectOption('#b-letters', 'upper'); await d.click('#bulk-go'); await idle(d); await d.waitForSelector('#d-list .title:text-is("NOTA.txt")'); await d.click('#undo'); await d.waitForSelector('#d-list .title:text-is("nota.txt")');
  await d.click('#m-grid'); await d.waitForSelector('#grid-list pre, #grid-list img'); await d.shot('massa-griglia-file'); await d.click('#grid-end');
  await d.click('#m-move'); await d.selectOption('#b-folder', ''); await d.click('#bulk-go'); await idle(d); await d.waitForSelector('#d-list .empty'); await d.click('#undo'); await d.waitForFunction((n) => document.querySelectorAll('#d-list .file').length === n, had);
  await d.click('#d-mark'); await d.click('#m-all'); await d.click('#m-del'); await d.click('#bulk-go'); await idle(d); await d.waitForSelector('#d-list .empty'); await d.click('#undo'); await d.waitForFunction((n) => document.querySelectorAll('#d-list .file').length === n, had); }
assert.deepEqual(d.errs, []); console.log('ok telefono');

/* ---------- browser ---------- */
const w = await open(false); await sea(w); await login(w); await err(w, 'non accetta richieste dal browser'); await w.shot('seafile-browser');
if (!real) {
  cors = true; await w.click('#sea-ok'); await w.click('.sea-dir:has-text("Casa")'); await w.click('#sea-list label:has-text("dati.json")'); await w.click('#sea-ok');
  await w.waitForSelector('#sea', { state: 'hidden' }); await idle(w); assert.equal((await w.stored())[0].hash, await sha('{"a": "è"}\n'));
  // video: aggiunto parte subito; da Seafile in streaming o scaricato
  const long = async (sel) => { await w.locator(sel).first().evaluate((n) => n.scrollIntoView({ block: 'center' })); await w.waitForTimeout(100); const b = await w.locator(sel).first().boundingBox(); await w.mouse.move(b.x + 60, b.y + b.height / 2); await w.mouse.down(); await w.waitForSelector('#peek[open] .play'); await w.mouse.up(); await w.click('#peek .play'); };
  await w.click('#d-file'); await w.click('#at-phone'); const [fc] = await Promise.all([w.waitForEvent('filechooser'), w.click('#sea-pick')]); await fc.setFiles({ name: 'mio.webm', mimeType: 'video/webm', buffer: clip }); await w.waitForSelector('#d-list .file:has-text("mio.webm")'); await long('#d-list .file:has-text("mio.webm") .file-main'); await plays(w); await w.shot('video-browser'); await w.click('#peek-close');
  Object.assign(tree.casa.dirs['/'], films); await sea(w); await w.click('.sea-dir:has-text("Casa")'); await long('#sea-list label:has-text("gita.webm")'); await tap(w, 'Guarda in streaming'); await plays(w); await w.click('#peek-close');
  await long('#sea-list label:has-text("gita.webm")'); await tap(w, 'Scarica e guarda'); await plays(w); assert.match(await w.evaluate(() => document.querySelector('#peek video').src), /^blob:/); await w.click('#peek-close');
}
assert.deepEqual(w.errs, []); console.log('ok browser');
if (!real) { await cloudTest(); await queueTest(); await syncTest(); }
await browser.close(); site.close(); fake.close(); fake.closeAllConnections();
