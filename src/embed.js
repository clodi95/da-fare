// Scrive i tag dentro un file, nei campi che leggono anche gli altri programmi (opzione avanzata, di base spenta):
// foto JPEG e PNG: XMP dc:subject. PDF: parole chiave, aggiunte in fondo senza riscrivere il documento. Note .md: "tags" in testa.
// Immagine, pagine e testo non si toccano. Ogni risultato si rilegge prima di usarlo; se qualcosa non torna si rinuncia.
import { decode } from './text.js';
import { plain } from './search.js';
const fail = (code) => Object.assign(new Error(`tag: ${code}`), { code });
export const formatOf = ({ name = '', type = '' }) => (/^image\/jpeg$/.test(type) || /\.jpe?g$/i.test(name) ? 'jpg' : /^image\/png$/.test(type) || /\.png$/i.test(name) ? 'png'
  : type === 'application/pdf' || /\.pdf$/i.test(name) ? 'pdf' : type === 'text/markdown' || /\.(md|markdown)$/i.test(name) ? 'md' : null);
// Restano le parole chiave messe da altri programmi; si tolgono solo quelle scritte da qui e non più volute.
function blend(had, tags, drop) {
  const out = new Map(), no = new Set(drop.map(plain).filter((t) => !tags.some((x) => plain(x) === t)));
  for (const t of [...had, ...tags]) if (!no.has(plain(t)) && !out.has(plain(t))) out.set(plain(t), t);
  return [...out.values()];
}
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/* ---------- XMP ---------- */
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#', DC = 'http://purl.org/dc/elements/1.1/', PDF = 'http://ns.adobe.com/pdf/1.3/';
const EMPTY = `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="${RDF}"><rdf:Description rdf:about=""/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
const parsed = (text) => new DOMParser().parseFromString(text.replace(/^[\ufeff\s]+/, '').replace(/[\0\s]+$/, ''), 'application/xml');
const wordsIn = (doc) => [...doc.getElementsByTagNameNS(DC, 'subject')].flatMap((s) => [...s.getElementsByTagNameNS(RDF, 'li')].map((l) => l.textContent.trim())).filter(Boolean);
// Risponde con il testo nuovo, o null se i tag ci sono già.
export function xmp(text, tags, drop, more = null) { // more: le parole chiave già nel PDF
  const doc = parsed(text ?? EMPTY), rdf = doc.getElementsByTagNameNS(RDF, 'RDF')[0];
  if (doc.getElementsByTagName('parsererror').length || !rdf) throw fail('odd');
  const old = [...doc.getElementsByTagNameNS(DC, 'subject')], had = wordsIn(doc), list = blend([...had, ...(more ?? [])], tags, drop);
  if (same(had, list) && !more) return null;
  let home = old[0]?.parentNode ?? rdf.getElementsByTagNameNS(RDF, 'Description')[0];
  if (!home) { home = doc.createElementNS(RDF, 'rdf:Description'); home.setAttributeNS(RDF, 'rdf:about', ''); rdf.append(home); }
  for (const s of old) s.remove();
  if (list.length) {
    const s = doc.createElementNS(DC, 'dc:subject'), bag = doc.createElementNS(RDF, 'rdf:Bag');
    for (const t of list) bag.append(Object.assign(doc.createElementNS(RDF, 'rdf:li'), { textContent: t }));
    s.append(bag);
    home.append(s);
  }
  if (more) {
    for (const k of [...doc.getElementsByTagNameNS(PDF, 'Keywords')]) k.remove();
    for (const d of doc.getElementsByTagNameNS(RDF, 'Description')) d.removeAttributeNS(PDF, 'Keywords');
    if (list.length) home.append(Object.assign(doc.createElementNS(PDF, 'pdf:Keywords'), { textContent: list.join(', ') }));
  }
  return new XMLSerializer().serializeToString(doc);
}
const enc = (s) => new TextEncoder().encode(s), latin = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
const splice = (b, from, to, mid) => { const out = new Uint8Array(b.length - (to - from) + mid.length); out.set(b.subarray(0, from)); out.set(mid, from); out.set(b.subarray(to), from + mid.length); return out; };

/* ---------- JPEG ---------- */
const XAP = 'http://ns.adobe.com/xap/1.0/\0';
function jpg(b, tags, drop) {
  if (b[0] !== 0xff || b[1] !== 0xd8) throw fail('odd');
  let i = 2, old = null, mpf = null, put = 2, lead = true;
  for (;;) {
    while (b[i] === 0xff && b[i + 1] === 0xff) i++;
    const m = b[i + 1], n = b[i + 2] << 8 | b[i + 3];
    if (b[i] !== 0xff || i + 4 > b.length) throw fail('odd');
    if (m === 0xda) break;
    if (n < 2 || i + 2 + n > b.length) throw fail('odd');
    if (m === 0xe1 && latin(b, i + 4, XAP.length) === XAP) old ??= [i, i + 2 + n];
    else if (m === 0xe2 && latin(b, i + 4, 4) === 'MPF\0') mpf = i + 8;
    lead &&= m === 0xe0 || (m === 0xe1 && latin(b, i + 4, 4) === 'Exif');
    i += 2 + n;
    if (lead) put = i; // dopo JFIF ed EXIF, prima di tutto il resto
  }
  const text = xmp(old && decode(b.slice(old[0] + 4 + XAP.length, old[1]).buffer), tags, drop);
  if (text === null) return null;
  const body = enc(XAP + text), n = body.length + 2;
  if (n > 65535) throw fail('odd');
  const seg = new Uint8Array(body.length + 4), [from, to] = old ?? [put, put], grew = seg.length - (to - from);
  seg.set([0xff, 0xe1, n >> 8, n & 255]);
  seg.set(body, 4);
  const out = splice(b, from, to, seg);
  // Foto con più immagini dentro (HDR, anteprime grandi): l'indice dice dove stanno le altre, contando da sé stesso.
  if (mpf !== null) {
    const at = mpf + (from < mpf ? grew : 0), d = new DataView(out.buffer, at), le = d.getUint16(0) === 0x4949, u32 = (p) => d.getUint32(p, le), ifd = u32(4);
    let found = false;
    for (let k = d.getUint16(ifd, le), p = ifd + 2; k-- > 0; p += 12) if (d.getUint16(p, le) === 0xb002) {
      found = true;
      const list = u32(p + 8), count = u32(p + 4) / 16;
      d.setUint32(list + 4, u32(list + 4) + grew, le);
      if (from > mpf) for (let e = 1; e < count; e++) { const q = list + 16 * e + 8; if (u32(q)) d.setUint32(q, u32(q) + grew, le); }
    }
    if (!found) throw fail('odd');
  }
  return out;
}

/* ---------- PNG ---------- */
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const ITXT = 'XML:com.adobe.xmp\0';
function png(b, tags, drop) {
  if (latin(b, 0, 8) !== '\x89PNG\r\n\x1a\n') throw fail('odd');
  const d = new DataView(b.buffer, b.byteOffset, b.length);
  let old = null, put = 0, text = null;
  for (let i = 8; i + 12 <= b.length;) {
    const n = d.getUint32(i), kind = latin(b, i + 4, 4), end = i + 12 + n;
    if (end > b.length) throw fail('odd');
    if (kind === 'IHDR') put = end;
    if (kind === 'iTXt' && latin(b, i + 8, Math.min(n, ITXT.length)) === ITXT) {
      const at = i + 8 + ITXT.length;
      if (b[at]) throw fail('odd'); // compresso
      const lang = b.indexOf(0, at + 2), key = b.indexOf(0, lang + 1);
      old = [i, end];
      text = decode(b.slice(key + 1, end - 4).buffer);
    }
    if (kind === 'IEND') break;
    i = end;
  }
  if (!put) throw fail('odd');
  const next = xmp(text, tags, drop);
  if (next === null) return null;
  const data = enc(`iTXt${ITXT}\0\0\0\0${next}`), c = new Uint8Array(data.length + 8), v = new DataView(c.buffer);
  v.setUint32(0, data.length - 4);
  c.set(data, 4);
  v.setUint32(data.length + 4, crc(data));
  return splice(b, ...(old ?? [put, put]), c);
}

/* ---------- Markdown ---------- */
// Le righe "chiave: valore" in testa a una nota, tra due righe di trattini. { head: righe, rest, eol } o null.
function front(text) {
  const m = /^\ufeff?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text);
  const head = m && (m[1] ?? '').split(/\r?\n/);
  return head?.every((l) => !l.trim() || /^(?:\s|-\s|#|[^\s:#-][^:]*:(?:\s|$))/.test(l)) ? { head, rest: text.slice(m[0].length) } : null;
}
export const bodyOf = (text) => front(text)?.rest ?? text;
const unquote = (s) => { s = s.trim(); if (/^"(.*)"$/s.test(s)) try { return JSON.parse(s); } catch { return s.slice(1, -1); } return /^'(.*)'$/s.test(s) ? s.slice(1, -1).replace(/''/g, "'") : s; };
const quote = (t) => (/^\p{L}[\p{L}\p{N} _/-]*$/u.test(t) && !/^(y|n|yes|no|on|off|true|false|null)$/i.test(t) ? t : JSON.stringify(t));
function md(b, tags, drop) {
  const text = decode(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), eol = /\r\n/.test(text) ? '\r\n' : '\n', f = front(text), head = f?.head.filter((l, i, a) => l || i < a.length - 1) ?? [];
  const at = head.findIndex((l) => /^tags\s*:/i.test(l));
  let end = at + 1, had = [];
  if (at >= 0) {
    const v = head[at].replace(/^tags\s*:\s*/i, '').trim();
    while (end < head.length && /^(?:\s+\S|-\s|\s*$)/.test(head[end])) end++;
    const under = head.slice(end - (end - at - 1), end);
    if (/^[|>&*!{]/.test(v) || (v.startsWith('[') && !v.endsWith(']')) || (v && under.some((l) => l.trim())) || under.some((l) => l.trim() && !/^\s*-\s+\S/.test(l))) throw fail('odd');
    had = (v ? (v.replace(/^\[|\]$/g, '').match(/\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,]+)/g) ?? []) : under.map((l) => l.replace(/^\s*-\s+/, ''))).map(unquote).map((t) => t.replace(/^#/, '')).filter((t) => t.trim());
  }
  const list = blend(had, tags, drop);
  if (same(had, list)) return null;
  const line = list.length ? [`tags: [${list.map(quote).join(', ')}]`] : [], next = at < 0 ? [...head, ...line] : head.toSpliced(at, end - at, ...line);
  const rest = f ? f.rest : text.replace(/^\ufeff/, '');
  return enc(next.some((l) => l.trim()) ? ['---', ...next, '---', rest].join(eol) : rest);
}

/* ---------- PDF ---------- */
const pdfLib = () => import(new URL('pdf/tags.js', document.baseURI).href);
async function pdf(b, tags, drop) {
  const r = await (await pdfLib()).write(b, (had, text) => { const seen = text === null ? [] : wordsIn(parsed(text)), list = blend([...seen, ...had], tags, drop); return same(had, list) && (text === null || same(seen, list)) ? null : { list, xmp: text === null ? null : xmp(text, tags, drop, had) }; });
  if (r?.code) throw fail(r.code);
  return r;
}

const HOW = { jpg, png, md, pdf };
const sizeOf = async (blob) => { const i = await createImageBitmap(blob).catch(() => null), s = i && `${i.width} ${i.height}`; i?.close(); return s; };
// Il file con i tag dentro, o null se ci sono già. code dell'errore: 'format' | 'odd' (struttura insolita) | 'locked' | 'signed'
export async function embed(blob, file, tags, drop = []) {
  const kind = formatOf(file);
  if (!kind) throw fail('format');
  const from = new Uint8Array(await blob.arrayBuffer());
  let out;
  try { out = await HOW[kind](from, tags, drop); } catch (e) { if (e.code) throw e; console.warn(e); throw fail('odd'); }
  if (!out) return null;
  const made = new Blob([out], { type: blob.type || { jpg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf', md: 'text/markdown' }[kind] });
  if (kind === 'jpg' || kind === 'png') { const was = await sizeOf(blob); if (!was || was !== await sizeOf(made)) throw fail('odd'); }
  if (await HOW[kind](out, tags, drop)) throw fail('odd'); // rileggendolo i tag devono esserci
  return made;
}
