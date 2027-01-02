// Un finto Nextcloud con quello che serve ai test: WebDAV, cestino, accesso, link diretti e anteprime. Le risposte ricalcano Nextcloud 35.
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';

export function fakeCloud({ user, pass, photo }) {
  const all = new Map([['/', null]]), trash = new Map(), direct = new Map(), app = new Set(), asked = [], state = { all, trash, app, asked, two: false, noInfinity: false, down: 0 };
  const ids = new Map(), times = new Map(), idOf = (p) => ids.get(p) ?? (ids.set(p, `${ids.size + 10}`), ids.get(p));
  const kids = (p) => [...all.keys()].filter((k) => k !== p && k.startsWith(p === '/' ? '/' : `${p}/`));
  const tag = (p) => createHash('md5').update(all.get(p) ?? kids(p).map((k) => `${k} ${all.get(k) ? tag(k) : ''}`).sort().join('\n')).digest('hex');
  const up = (p) => p.slice(0, p.lastIndexOf('/')) || '/', esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`), enc = (p) => p.split('/').map(encodeURIComponent).join('/').replace(/%C3%A8/g, '%c3%a8');
  const row = (base, p) => { const b = all.get(p), dir = b === null; return `<d:response><d:href>${base}${enc(p)}${dir && p !== '/' ? '/' : ''}</d:href><d:propstat><d:prop><d:resourcetype>${dir ? '<d:collection/>' : ''}</d:resourcetype>${dir ? '' : `<d:getcontentlength>${b.length}</d:getcontentlength>`}<d:getlastmodified>${new Date((times.get(p) ?? 1767225600) * 1000).toUTCString()}</d:getlastmodified><d:getetag>&quot;${tag(p)}&quot;</d:getetag><oc:fileid>${idOf(p)}</oc:fileid></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>${dir ? '<d:propstat><d:prop><d:getcontentlength/></d:prop><d:status>HTTP/1.1 404 Not Found</d:status></d:propstat>' : ''}</d:response>`; };
  const multi = (r, x) => { r.writeHead(207, { 'content-type': 'application/xml; charset=utf-8' }); r.end(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns" xmlns:nc="http://nextcloud.org/ns">${x.join('')}</d:multistatus>`); };
  const cutTo = (q, r, b) => { const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? ''), from = +(m?.[1] ?? 0), to = Math.min(m?.[2] ? +m[2] + 1 : b.length, b.length); r.writeHead(m ? 206 : 200, { 'accept-ranges': 'bytes', 'content-length': to - from, ...(m && { 'content-range': `bytes ${from}-${to - 1}/${b.length}` }) }); r.end(b.subarray(from, to)); };
  const site = createServer(async (q, r) => {
    const raw = Buffer.concat(await Array.fromAsync(q)), u = new URL(q.url, 'http://x'), path = decodeURIComponent(u.pathname), end = (s) => { r.writeHead(s); r.end(); }, ocs = (data) => { r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ ocs: { meta: { statuscode: 200 }, data } })); };
    asked.push(`${q.method} ${path}`);
    if (state.down) return end(state.down);
    if (path === '/nc/status.php') { r.writeHead(200, { 'content-type': 'application/json' }); return r.end('{"installed":true,"maintenance":false,"productname":"Nextcloud"}'); }
    if (path.startsWith('/nc/remote.php/direct/')) { const p = direct.get(path.split('/').pop()); return all.get(p) ? cutTo(q, r, all.get(p)) : end(404); }
    const [who, key] = Buffer.from((q.headers.authorization ?? '').slice(6), 'base64').toString().split(':');
    if (who !== user || !(app.has(key) || (key === pass && !state.two))) return end(401);
    if (path.startsWith('/nc/ocs/')) {
      if (!q.headers['ocs-apirequest']) return end(412);
      if (path.endsWith('/cloud/user')) return ocs({ id: 'me uno' });
      if (path.endsWith('/capabilities')) return ocs({ capabilities: { files: { undelete: !state.noTrash } } });
      if (path.endsWith('/getapppassword')) { if (app.has(key)) return end(403); const k = randomUUID(); app.add(k); return ocs({ apppassword: k }); }
      if (path.endsWith('/core/apppassword')) { app.delete(key); return ocs([]); }
      if (path.endsWith('/direct')) { const id = new URLSearchParams(raw.toString()).get('fileId'), p = [...ids].find(([, v]) => v === id)?.[0], k = randomUUID(); direct.set(k, p); return ocs({ url: `https://altrove.invalid/remote.php/direct/${k}` }); }
    }
    if (path === '/nc/index.php/core/preview.png') { if (!photo() || !/\.jpg$/.test(u.searchParams.get('file'))) return end(404); r.writeHead(200, { 'content-type': 'image/jpeg' }); return r.end(photo()); }
    const bin = '/nc/remote.php/dav/trashbin/me uno', dav = '/nc/remote.php/dav/files/me uno', to = q.headers.destination && decodeURIComponent(new URL(q.headers.destination).pathname);
    if (path === `${bin}/trash` && q.method === 'PROPFIND') return multi(r, [...trash].map(([n, t]) => `<d:response><d:href>${enc(`${bin}/trash/${n}`)}</d:href><d:propstat><d:prop><nc:trashbin-original-location>${esc(t.from.slice(1))}</nc:trashbin-original-location><nc:trashbin-deletion-time>${t.at}</nc:trashbin-deletion-time></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`));
    if (path.startsWith(`${bin}/trash/`) && q.method === 'MOVE') { const n = path.slice(bin.length + 7), t = trash.get(n); if (!t || !to.startsWith(`${bin}/restore/`)) return end(404); for (const [k, v] of t.what) all.set(k, v); trash.delete(n); return end(201); }
    if (!path.startsWith(dav)) return end(404);
    const p = path.slice(dav.length).replace(/(.)\/$/, '$1') || '/';
    if (q.method === 'PUT') { if (!all.has(up(p))) return end(409); if (q.headers['if-none-match'] && all.has(p)) return end(412); all.set(p, raw); if (q.headers['x-oc-mtime']) times.set(p, +q.headers['x-oc-mtime']); else times.delete(p); return end(201); }
    if (q.method === 'MKCOL') { if (all.has(p)) return end(405); if (!all.has(up(p))) return end(409); all.set(p, null); return end(201); }
    if (!all.has(p)) return end(404);
    if (q.method === 'PROPFIND') { const d = q.headers.depth; if (d === 'infinity' && state.noInfinity) return end(403); return multi(r, [p, ...(d === '0' ? [] : kids(p).filter((k) => d === 'infinity' || up(k) === p))].map((k) => row(enc(dav), k))); }
    if (q.method === 'GET') return cutTo(q, r, all.get(p));
    const mine = [p, ...kids(p)];
    if (q.method === 'DELETE') { trash.set(`${p.split('/').pop()}.d${trash.size + 1}`, { from: p, at: trash.size + 1, what: mine.map((k) => [k, all.get(k)]) }); for (const k of mine) all.delete(k); return end(204); }
    if (q.method === 'MOVE' || q.method === 'COPY') { const t = to.slice(dav.length); if (all.has(t) && q.headers.overwrite === 'F') return end(412); if (!all.has(up(t))) return end(409); for (const k of mine) { const n = t + k.slice(p.length); all.set(n, all.get(k)); if (times.has(k)) times.set(n, times.get(k)); if (q.method === 'MOVE') { all.delete(k); if (ids.has(k)) { ids.set(n, ids.get(k)); ids.delete(k); } } } return end(201); }
    end(405);
  }).listen(0);
  return Object.assign(state, { site, url: () => `http://localhost:${site.address().port}/nc` });
}
