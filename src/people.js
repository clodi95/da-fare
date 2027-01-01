// Rubrica: { id, name, phones: [], emails: [], note, img?: { full, thumb, at }, own?, tel?: { key, sign } }.
// own: l'immagine l'ha scelta (o tolta) l'utente, quindi la foto del telefono non la cambia. tel: il contatto del telefono da cui viene.
// Una relazione ne indica una (folder.person) o nessuna.
export const plain = (s) => (s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
export const byName = (a, b) => a.name.localeCompare(b.name, 'it', { sensitivity: 'base', numeric: true });
// "+41 79 123 45 67" e "079 123 45 67" sono lo stesso numero.
const phoneKey = (p) => { const d = p.replace(/\D/g, ''); return d.length > 9 ? d.slice(-9) : d; };
export const phonesOf = (p) => union(p.phones, [], phoneKey);
const union = (a, b, key) => { const seen = new Set(); return [...a, ...b].filter((x) => { const k = key(x); return k && !seen.has(k) && seen.add(k); }); };
const list = (v, max) => (Array.isArray(v) ? v : []).filter((x) => typeof x === 'string').map((x) => x.trim().slice(0, max)).filter(Boolean).slice(0, 20);

export function clean(p) {
  const name = String(p?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 100);
  return { name, phones: union(list(p?.phones, 40), [], phoneKey), emails: union(list(p?.emails, 200), [], plain), note: typeof p?.note === 'string' ? p.note.slice(0, 2000) : '' };
}
export const extras = (p) => ({ ...(p?.own === true && { own: true }), ...(typeof p?.tel?.key === 'string' && { tel: { key: p.tel.key.slice(0, 1000), ...(typeof p.tel.sign === 'string' && { sign: p.tel.sign.slice(0, 1000) }) } }) });
export function find(people, text) {
  const q = plain(text), digits = text.replace(/\D/g, '');
  if (!q) return people;
  return people.filter((p) => plain(p.name).includes(q) || p.emails.some((e) => plain(e).includes(q))
    || (digits.length > 2 && p.phones.some((n) => n.replace(/\D/g, '').includes(digits))));
}

// Completa chi c'è già e aggiunge gli altri. Lo stesso numero non basta: in famiglia può essere condiviso.
export function merge(people, incoming) {
  const out = [], used = new Set();
  for (const raw of incoming) {
    const c = clean(raw);
    if (!c.name) c.name = c.phones[0] ?? c.emails[0] ?? '';
    if (!c.name) continue;
    const words = new Set(plain(c.name).split(' '));
    const shares = (p) => p.phones.some((x) => c.phones.some((y) => phoneKey(x) === phoneKey(y))) || p.emails.some((x) => c.emails.some((y) => plain(x) === plain(y)));
    const free = people.filter((p) => !used.has(p.id));
    const old = free.find((p) => shares(p) && plain(p.name).split(' ').some((w) => words.has(w))) ?? free.find((p) => plain(p.name) === plain(c.name));
    const tel = raw.key ? { tel: { key: raw.key } } : {}, photo = raw.photo && !old?.img && !old?.own ? { photo: raw.photo } : {}; // photo: da ridurre prima di salvare
    if (!old) { out.push({ ...c, ...tel, ...photo, id: crypto.randomUUID() }); continue; }
    used.add(old.id);
    const next = { ...old, ...(!old.tel && tel), ...photo, phones: union(old.phones, c.phones, phoneKey), emails: union(old.emails, c.emails, plain), note: old.note || c.note };
    if (next.phones.length !== old.phones.length || next.emails.length !== old.emails.length || next.note !== old.note || next.tel !== old.tel || photo.photo) out.push(next);
  }
  return out;
}

// File .vcf esportato dai contatti (vCard 2.1, 3 e 4).
export function parseVcards(text) {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n'), out = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (/^BEGIN:VCARD/i.test(line)) { cur = { name: '', phones: [], emails: [] }; continue; }
    if (/^END:VCARD/i.test(line)) { if (cur) out.push(cur); cur = null; continue; }
    const m = cur && /^(?:[\w-]+\.)?(FN|N|TEL|EMAIL|ORG|PHOTO)((?:;[^:]*)?):(.*)$/i.exec(line);
    if (!m) continue;
    let v = m[3];
    if (/^photo$/i.test(m[1])) {
      const data = /^data:image\/[\w.+-]+;base64,(.+)$/i.exec(v)?.[1] ?? (/;(?:encoding=)?(?:b|base64)(?:;|$)/i.test(m[2]) ? v : null);
      if (data && /^[A-Za-z0-9+/=\s]+$/.test(data)) cur.photo = data.replace(/\s/g, '');
      continue;
    }
    if (/quoted-printable/i.test(m[2])) {
      while (v.endsWith('=') && i + 1 < lines.length) v = v.slice(0, -1) + lines[++i];
      const bytes = [];
      for (let j = 0; j < v.length; j++) {
        const h = v[j] === '=' && /^[0-9a-f]{2}$/i.test(v.slice(j + 1, j + 3));
        if (h) { bytes.push(parseInt(v.slice(j + 1, j + 3), 16)); j += 2; } else bytes.push(...new TextEncoder().encode(v[j]));
      }
      v = new TextDecoder().decode(new Uint8Array(bytes));
    }
    const parts = v.split(/(?<!\\);/).map((x) => x.replace(/\\n/gi, ' ').replace(/\\(.)/g, '$1').trim());
    const key = m[1].toUpperCase(), all = parts.join(' ').trim();
    if (key === 'FN' && all) cur.name = all;
    else if (key === 'N' && !cur.name) cur.name = [parts[1], parts[2], parts[0]].filter(Boolean).join(' ');
    else if (key === 'ORG' && !cur.name) cur.org = parts[0];
    else if (key === 'TEL') cur.phones.push(all.replace(/^tel:/i, ''));
    else if (key === 'EMAIL') cur.emails.push(all);
  }
  return out.map(({ org, photo, ...p }) => ({ ...clean({ ...p, name: p.name || org }), ...(photo && { photo }) })).filter((p) => p.name || p.phones.length || p.emails.length);
}
