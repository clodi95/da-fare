// Anteprima veloce di Word ed Excel: testo, titoli, elenchi e tabelle, senza impaginazione.
// Dai file nuovi (zip) si leggono solo le parti che servono, e si smette appena ce n'è abbastanza.
import { decode } from './text.js';
const XML = 1.5 * 2 ** 20, ROWS = 200, COLS = 40, CHARS = 60000, SHARED = 24 * 2 ** 20;
export const officeOf = (name) => (/\.(docx?|docm|dotx?)$/i.test(name) ? 'doc' : /\.(xlsx?|xlsm|xltx?)$/i.test(name) ? 'sheet' : null);
const bad = (code) => Object.assign(new Error(code), { code });

/* ---------- zip ---------- */
// read(da, a) -> Uint8Array
async function zip(read, size) {
  const from = Math.max(0, size - 66000), tail = await read(from, size), t = new DataView(tail.buffer, tail.byteOffset, tail.length);
  let e = tail.length - 22;
  while (e >= 0 && t.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw bad('format');
  const at = t.getUint32(e + 16, true), len = t.getUint32(e + 12, true), dir = at >= from ? tail.subarray(at - from, at - from + len) : await read(at, at + len);
  const d = new DataView(dir.buffer, dir.byteOffset, dir.length), files = new Map();
  for (let p = 0; p + 46 <= dir.length && d.getUint32(p, true) === 0x02014b50;) {
    const n = d.getUint16(p + 28, true), name = new TextDecoder().decode(dir.subarray(p + 46, p + 46 + n));
    files.set(name.replace(/^\//, ''), { method: d.getUint16(p + 10, true), size: d.getUint32(p + 20, true), at: d.getUint32(p + 42, true) });
    p += 46 + n + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
  }
  // Il testo di una parte, al massimo `max` byte o finché enough(testo finora) non dice basta. cut: non è intero.
  const text = async (name, max = Infinity, enough) => {
    const f = files.get(name);
    if (!f) return null;
    const PART = 256 * 1024, lead = 30 + name.length + 300;
    let got = await read(f.at, Math.min(size, f.at + lead + Math.min(f.size, PART)));
    const start = 30 + got[26] + got[27] * 256 + got[28] + got[29] * 256;
    let end = f.at + got.length, left = f.size - Math.max(0, got.length - start);
    got = got.subarray(start, start + f.size);
    const input = new ReadableStream({
      async pull(c) {
        if (got) { const g = got; got = null; if (g.length) return c.enqueue(g); }
        if (left <= 0) return c.close();
        const b = await read(end, end + Math.min(left, 4 * PART));
        if (!b.length) { left = 0; return c.close(); } // file tagliato
        end += b.length;
        left -= b.length;
        c.enqueue(b);
      },
    }, { highWaterMark: 0 });
    const r = (f.method ? input.pipeThrough(new DecompressionStream('deflate-raw')) : input).getReader(), dec = new TextDecoder();
    let out = '', n = 0;
    while (true) {
      const { done, value } = await r.read();
      if (done) return { text: out + dec.decode(), cut: false };
      out += dec.decode(value, { stream: true });
      n += value.length;
      if (n >= max || enough?.(out)) { r.cancel().catch(() => {}); return { text: out, cut: true }; }
    }
  };
  return { files, text };
}
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const un = (s) => (s.includes('&') ? s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => { try { return h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(+d) : NAMED[n] ?? m; } catch { return ''; } }) : s);
const attr = (s, name) => { const m = new RegExp(`(?:^|\\s)(?:\\w+:)?${name}=(?:"([^"]*)"|'([^']*)')`).exec(s); return m ? un(m[1] ?? m[2]) : null; };
const local = (n) => { const i = n.indexOf(':'); return i < 0 ? n : n.slice(i + 1); };
// Scorre i tag uno per uno: funziona anche se il testo è tagliato a metà. f risponde true per fermarsi.
function walk(xml, tag, chars) {
  const re = /<([/?!]?)([^\s/>]+)([^>]*?)(\/?)>|([^<]+)/g;
  for (let m; (m = re.exec(xml));) {
    if (m[5] !== undefined) { if (chars) chars(m[5]); continue; }
    if (m[1] === '?' || m[1] === '!') continue;
    if (tag(local(m[2]), m[1] === '/' ? -1 : m[4] ? 0 : 1, m[3])) return true;
  }
  return false;
}

/* ---------- docx ---------- */
// Blocchi: { t: 'p', runs: [{ s, b, i, u }], h, li } oppure { t: 'table', rows: [[testo]] }
export function docx(xml, cut = false) {
  const out = [];
  let p = null, run = {}, inText = false, skip = 0, table = null, depth = 0, cell = null, count = 0, inRun = false;
  const add = (s) => {
    count += s.length;
    if (cell !== null) { cell += s; return; }
    if (!p) return;
    const last = p.runs.at(-1);
    if (last && last.b === run.b && last.i === run.i && last.u === run.u) last.s += s; else p.runs.push({ s, ...run });
  };
  const on = (a) => !/^(0|false|off|none)$/.test(attr(a, 'val') ?? '');
  const stopped = walk(xml, (n, k, a) => {
    if (n === 'Fallback') { skip += k; return false; } // la stessa casella di testo scritta due volte
    if (skip) return false;
    switch (n) {
      case 'p': if (k >= 0) { if (cell !== null) { if (cell) cell += '\n'; } else if (!p || k === 0) p = { t: 'p', runs: [] }; } if (k <= 0 && cell === null && p) { out.push(p); p = null; } break;
      case 'pStyle': { const v = attr(a, 'val') ?? '', h = /^(?:heading|titolo|titre|t[ií]tulo|[üu]?berschrift|kop)\s*-?(\d)/i.exec(v); if (p && /^(list|elenco|puntoelenco|numeroelenco|aufz|liste)/i.test(v) && !/normal/i.test(v)) p.li = p.li ?? 0; if (p && h) p.h = +h[1]; else if (p && /^(title|titolo|titel|titre|t[ií]tulo)$/i.test(v)) p.h = 1; break; }
      case 'outlineLvl': { const v = +attr(a, 'val'); if (p && v < 6 && !p.h) p.h = v + 1; break; }
      case 'numId': if (p && attr(a, 'val') !== '0') p.li = p.li ?? 0; break;
      case 'ilvl': if (p) p.li = +attr(a, 'val') || 0; break;
      case 'r': inRun = k > 0; run = {}; break;
      case 'b': case 'i': if (inRun && on(a)) run[n] = true; break;
      case 'u': if (inRun && on(a)) run.u = true; break;
      case 't': inText = k > 0; break;
      case 'tab': if (inRun) add('\t'); break;
      case 'br': case 'cr': if (k >= 0) add('\n'); break;
      case 'noBreakHyphen': add('-'); break;
      case 'drawing': case 'pict': if (k > 0) add('\u{1F5BC}'); break;
      case 'tbl': depth += k; if (k > 0 && depth === 1) table = { t: 'table', rows: [] }; if (k < 0 && depth === 0 && table) { out.push(table); table = null; } break;
      case 'tr': if (depth === 1 && k > 0) table.rows.push([]); break;
      case 'tc': if (depth === 1) { if (k > 0) cell = ''; else if (cell !== null) { table.rows.at(-1)?.push(cell.trim()); cell = null; } } break;
      default:
    }
    return count > CHARS;
  }, (s) => { if (inText && !skip) add(un(s)); });
  if (cell) table?.rows.at(-1)?.push(cell.trim());
  if (table?.rows.length) out.push(table);
  if (p?.runs.length) out.push(p);
  return { blocks: out, cut: cut || stopped };
}

/* ---------- numeri come li mostra Excel, più o meno ---------- */
const DATES = new Set([14, 15, 16, 17, 22, 27, 30, 36, 50, 57]), HOURS = new Set([18, 19, 20, 21, 45, 46, 47]), two = (n) => String(n).padStart(2, '0');
const PLAIN = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 37: '#,##0', 38: '#,##0', 39: '#,##0.00', 40: '#,##0.00' };
const forms = new Map();
const form = (min, max, group) => { const k = `${min} ${max} ${group}`; if (!forms.has(k)) forms.set(k, new Intl.NumberFormat('it-IT', { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: group })); return forms.get(k); };
export function show(v, id = 0, code = '', y1904 = false) {
  const bare = (code || PLAIN[id] || '').split(';')[0].replace(/"[^"]*"|\\.|\[(?!h+\]|m+\]|s+\])[^\]]*\]|_./gi, '');
  const date = DATES.has(id) || (code && /[yd]|mmm/i.test(bare)), hour = HOURS.has(id) || id === 22 || (code && /[hs]/i.test(bare));
  if ((date || hour) && v >= 0 && v < 2958466) {
    const t = new Date(Math.round((v - (y1904 ? 24107 : v < 60 ? 25568 : 25569)) * 86400) * 1000), h = `${two(t.getUTCHours())}:${two(t.getUTCMinutes())}`;
    if (!date && /\[h+\]/i.test(bare)) return `${Math.floor(v * 24 + 1e-9)}:${two(t.getUTCMinutes())}`;
    return [date && `${two(t.getUTCDate())}/${two(t.getUTCMonth() + 1)}/${t.getUTCFullYear()}`, hour && (!date || v % 1) && h].filter(Boolean).join(' ') || h;
  }
  const pct = bare.includes('%'), coin = /\[\$([^\]-]+)/.exec(code)?.[1] ?? /€|£|\$(?!-)|CHF|EUR/.exec(code)?.[0] ?? '', dec = /\.([0#?]+)/.exec(bare)?.[1].length;
  if (pct) return `${form(dec ?? 0, dec ?? 0, false).format(v * 100)}%`;
  if (/[0#]/.test(bare) && !/e\+/i.test(bare)) return `${form(dec ?? 0, dec ?? 0, /#,|0,/.test(bare)).format(v)}${coin ? ` ${coin}` : ''}`;
  return Math.abs(v) >= 1e15 || (v && Math.abs(v) < 1e-7) ? String(v).replace('.', ',') : form(0, 9, false).format(v);
}

/* ---------- xlsx ---------- */
const colOf = (ref) => { let c = 0; for (let i = 0; i < ref.length; i++) { const x = ref.charCodeAt(i) & 95; if (x < 65 || x > 90) break; c = c * 26 + x - 64; } return c - 1; };
async function xlsx(z) {
  const root = [...z.files.keys()].find((n) => /(^|\/)workbook\.xml$/.test(n));
  if (!root) throw bad('format');
  const base = root.slice(0, root.lastIndexOf('/') + 1), [book, rels, style] = await Promise.all([z.text(root), z.text(`${base}_rels/workbook.xml.rels`), z.text(`${base}styles.xml`, 4 * 2 ** 20)]);
  const to = new Map(), sheets = [], codes = new Map(), xfs = [];
  let y1904 = false, inXfs = false, shared = `${base}sharedStrings.xml`;
  walk(rels?.text ?? '', (n, k, a) => { if (n === 'Relationship') { const t = attr(a, 'Target'), full = t.startsWith('/') ? t.slice(1) : base + t; to.set(attr(a, 'Id'), full); if (/sharedStrings$/.test(attr(a, 'Type'))) shared = full; } });
  walk(book.text, (n, k, a) => {
    if (n === 'workbookPr') y1904 = /^(1|true)$/.test(attr(a, 'date1904') ?? '');
    if (n === 'sheet' && k >= 0 && !/hidden/i.test(attr(a, 'state') ?? '') && z.files.has(to.get(/\b\w+:id="([^"]*)"/.exec(a)?.[1]))) sheets.push({ name: attr(a, 'name'), part: to.get(/\b\w+:id="([^"]*)"/.exec(a)[1]) });
  });
  walk(style?.text ?? '', (n, k, a) => {
    if (n === 'numFmt') codes.set(+attr(a, 'numFmtId'), attr(a, 'formatCode') ?? '');
    if (n === 'cellXfs') inXfs = k > 0;
    if (n === 'xf' && inXfs && k >= 0) xfs.push(+attr(a, 'numFmtId') || 0);
  });
  let strings = [], known = -1; // testi condivisi letti finora
  const need = async (max) => {
    if (max <= known) return;
    let n = 0, from = 0;
    const r = await z.text(shared, SHARED, (t) => { for (let i; (i = t.indexOf('</si>', from)) >= 0; from = i + 5) n++; return n > max; });
    strings = [];
    let s = '', inT = false, ph = 0;
    walk(r?.text ?? '', (t, k) => {
      if (t === 'rPh') ph += k; // pronuncia delle scritte giapponesi
      if (t === 't') inT = k > 0;
      if (t === 'si' && k > 0) s = '';
      if (t === 'si' && k <= 0) strings.push(k ? s : '');
      return false;
    }, (x) => { if (inT && !ph) s += un(x); });
    known = r?.cut ? strings.length - 1 : Infinity;
  };
  const open = async ({ part }) => {
    const r = await z.text(part, 12 * 2 ** 20, (t) => t.length > XML && (t.match(/<\/(?:\w+:)?row>/g)?.length ?? 0) > ROWS), rows = [];
    let row = null, c = null, inV = false, next = 0, auto = -1, max = -1, wide = false;
    const stopped = walk(r.text, (n, k, a) => {
      if (n === 'row' && k > 0) {
        next = Number(attr(a, 'r')) ? +attr(a, 'r') - 1 : next;
        if (next >= ROWS) return true;
        row = rows[next] = [];
        next++;
        auto = -1;
      } else if (n === 'c' && k > 0 && row) {
        const ref = attr(a, 'r');
        auto = ref ? colOf(ref) : auto + 1;
        c = { col: auto, t: attr(a, 't'), s: +attr(a, 's') || 0, v: '' };
      } else if (n === 'c' && k === 0) auto = attr(a, 'r') ? colOf(attr(a, 'r')) : auto + 1;
      else if (n === 'c' && k < 0 && c) {
        if (c.v !== '' && c.col >= COLS) wide = true;
        else if (c.v !== '') {
          const num = !c.t || c.t === 'n', id = xfs[c.s] ?? 0;
          row[c.col] = c.t === 's' ? { i: +c.v } : num ? { s: show(+c.v, id, codes.get(id), y1904), n: true } : { s: c.t === 'b' ? (c.v === '1' ? 'VERO' : 'FALSO') : un(c.v) };
          if (c.t === 's') max = Math.max(max, +c.v);
        }
        c = null;
      } else if (n === 'v' || n === 't') inV = k > 0;
      return n === 'sheetData' && k < 0;
    }, (s) => { if (inV && c) c.v += s; });
    if (max >= 0) await need(max);
    return { rows: Array.from(rows, (x) => Array.from(x ?? [], (y) => (y ? (y.i === undefined ? y : { s: strings[y.i] ?? '' }) : null))), cut: (stopped && next >= ROWS) || r.cut || wide };
  };
  return { sheets: sheets.map((s) => ({ name: s.name, open: () => open(s) })) };
}

/* ---------- contenitore dei vecchi formati ---------- */
function cfb(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.length), size = 1 << d.getUint16(30, true), mini = 1 << d.getUint16(32, true), cutoff = d.getUint32(56, true), per = size / 4, at = (s) => (s + 1) * size, end = 0xfffffffa;
  if (![512, 4096].includes(size) || mini !== 64) throw bad('format');
  const fats = [], most = b.length / size + 1;
  for (let i = 0; i < 109; i++) { const s = d.getUint32(76 + i * 4, true); if (s < end) fats.push(s); }
  for (let s = d.getUint32(68, true), n = 0; s < end && fats.length < most && n < most && at(s) + size <= b.length; n++) { for (let i = 0; i < per - 1; i++) { const x = d.getUint32(at(s) + i * 4, true); if (x < end) fats.push(x); } s = d.getUint32(at(s) + size - 4, true); }
  const next = (s) => { const f = fats[Math.floor(s / per)], o = f === undefined ? Infinity : at(f) + (s % per) * 4; return o + 4 <= b.length ? d.getUint32(o, true) : 0xffffffff; };
  const chain = (s, len = Infinity) => {
    const parts = [];
    let n = 0;
    for (; s < end && n < len && at(s) < b.length && parts.length <= b.length / size; s = next(s)) { const p = b.subarray(at(s), at(s) + size); parts.push(p); n += p.length; }
    const out = new Uint8Array(n);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return len < n ? out.subarray(0, len) : out;
  };
  const dir = chain(d.getUint32(48, true)), dd = new DataView(dir.buffer), list = new Map();
  let small = null, smallFat = null;
  for (let p = 0; p + 128 <= dir.length; p += 128) {
    const n = dd.getUint16(p + 64, true), kind = dir[p + 66];
    if (!n || n > 64 || (kind !== 2 && kind !== 5)) continue;
    const e = { start: dd.getUint32(p + 116, true), size: dd.getUint32(p + 120, true) };
    if (kind === 5) small = e; else { const name = new TextDecoder('utf-16le').decode(dir.subarray(p, p + n - 2)); if (!list.has(name)) list.set(name, e); }
  }
  return {
    has: (n) => list.has(n),
    get: (n) => {
      const e = list.get(n);
      if (!e) return null;
      if (e.size > b.length) throw bad('format');
      if (e.size >= cutoff) return chain(e.start, e.size);
      small = small instanceof Uint8Array ? small : chain(small.start, small.size);
      smallFat ??= new DataView(chain(d.getUint32(60, true)).buffer);
      const out = new Uint8Array(e.size);
      for (let s = e.start, o = 0, k = 0; s < end && o < e.size && k < 1e5; k++) { out.set(small.subarray(s * mini, s * mini + Math.min(mini, e.size - o)), o); o += mini; s = s * 4 + 4 <= smallFat.byteLength ? smallFat.getUint32(s * 4, true) : 0xffffffff; }
      return out;
    },
  };
}

/* ---------- doc ---------- */
const latin = new TextDecoder('windows-1252'), wide16 = new TextDecoder('utf-16le');
export function doc(box) {
  const w = box.get('WordDocument');
  if (!w || w.length < 0x60) throw bad('format');
  const d = new DataView(w.buffer, w.byteOffset, w.length), flags = d.getUint16(10, true), total = d.getInt32(0x4c, true);
  if (flags & 0x100) throw bad('locked');
  let text = '';
  if (d.getUint16(2, true) < 0xc1) text = latin.decode(w.subarray(d.getUint32(0x18, true), d.getUint32(0x1c, true))); // Word 95
  else {
    const t = box.get(flags & 0x200 ? '1Table' : '0Table'), at = d.getUint32(0x1a2, true), len = d.getUint32(0x1a6, true);
    if (!t) throw bad('format');
    const td = new DataView(t.buffer, t.byteOffset, t.length), stop = Math.min(t.length, at + len);
    let p = at;
    while (p < stop && t[p] === 1) p += 3 + td.getUint16(p + 1, true);
    if (t[p] !== 2) throw bad('format');
    const n = (td.getUint32(p + 1, true) - 4) / 12, cps = p + 5, pcds = cps + (n + 1) * 4;
    for (let i = 0; i < n && text.length < total && text.length < CHARS * 2; i++) {
      const c = td.getUint32(cps + i * 4 + 4, true) - td.getUint32(cps + i * 4, true), fc = td.getUint32(pcds + i * 8 + 2, true), o = fc & 0x3fffffff;
      text += fc & 0x40000000 ? latin.decode(w.subarray(o >> 1, (o >> 1) + c)) : wide16.decode(w.subarray(o, o + c * 2));
    }
    text = text.slice(0, total);
  }
  const cut = text.length > CHARS;
  // Dei campi (numeri di pagina, collegamenti) si tiene il risultato, non il comando.
  let clean = '', hide = 0;
  const fields = [];
  for (const ch of text.slice(0, CHARS)) {
    const c = ch.charCodeAt(0);
    if (c === 0x13) { fields.push(true); hide++; } else if (c === 0x14) { if (fields.at(-1)) { fields[fields.length - 1] = false; hide--; } } else if (c === 0x15) { if (fields.pop()) hide--; } else if (!hide) clean += ch;
  }
  clean = clean.replace(/[\x01\x08]/g, '\u{1F5BC}').replace(/\x0b/g, '\n').replace(/\x1e/g, '-').replace(/[\x00\x02-\x06\x0e-\x1f]/g, '').replace(/\x0c/g, '\r');
  const blocks = [];
  let row = [], cell = '', table = null;
  for (const [, s, e] of clean.matchAll(/([^\r\x07]*)([\r\x07]|$)/g)) {
    if (e === '\x07') {
      if (!s && !cell && row.length) { (table ??= { t: 'table', rows: [] }).rows.push(row); row = []; } else { row.push((cell + s).trim()); cell = ''; }
      continue;
    }
    // Un paragrafo in mezzo alle celle appartiene alla cella che si sta riempiendo.
    if (row.length) { cell += `${s}\n`; continue; }
    if (table) { blocks.push(table); table = null; }
    if (s || e) blocks.push({ t: 'p', runs: s ? [{ s }] : [] });
  }
  if (table) blocks.push(table);
  return { blocks, cut };
}
// Alcuni .doc sono in realtà RTF.
export function rtf(s) {
  let out = '', skip = 0, uc = 1, drop = 0;
  const stack = [], code = new TextDecoder('windows-1252');
  for (const m of s.matchAll(/\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|([^\\{}\r\n]+)/gi)) {
    const [, word, num, hex, sym, brace, plain] = m;
    if (brace === '{') stack.push([skip, uc]); else if (brace === '}') [skip, uc] = stack.pop() ?? [0, 1];
    else if (word) {
      if (/^(fonttbl|colortbl|stylesheet|info|pict|header|footer|themedata|datastore|listtable|listoverridetable|rsidtbl|generator|xmlnstbl|latentstyles|fldinst|object)[lrf]?$/.test(word)) skip = 1;
      if (skip) continue;
      if (word === 'par' || word === 'line' || word === 'row') out += '\n'; else if (word === 'tab' || word === 'cell') out += '\t';
      else if (word === 'uc') uc = +num; else if (word === 'u') { out += String.fromCharCode((+num + 65536) % 65536); drop = uc; }
    } else if (sym === '*') skip = 1;
    else if (skip) continue;
    else if (hex) { if (drop) drop--; else out += code.decode(Uint8Array.of(parseInt(hex, 16))); } else if (sym) out += sym === '~' ? ' ' : /[\\{}]/.test(sym) ? sym : '';
    else if (plain) { out += plain.slice(drop); drop = Math.max(0, drop - plain.length); }
    if (out.length > CHARS) break;
  }
  return { blocks: out.split('\n').map((x) => ({ t: 'p', runs: x ? [{ s: x }] : [] })), cut: out.length > CHARS };
}

/* ---------- xls ---------- */
export function xls(box) {
  const b = box.get('Workbook') ?? box.get('Book');
  if (!b) throw bad('format');
  const d = new DataView(b.buffer, b.byteOffset, b.length), sheets = [], codes = new Map(), xfs = [];
  let old = false, y1904 = false, strings = [];
  const text8 = (o, n) => latin.decode(b.subarray(o, o + n));
  // Testo con la sua lunghezza davanti. lenSize: 1 o 2 byte.
  const str = (o, lenSize) => {
    const n = lenSize === 1 ? b[o] : d.getUint16(o, true), p = o + lenSize;
    if (old) return text8(p, n);
    const f = b[p], q = p + 1 + (f & 8 ? 2 : 0) + (f & 4 ? 4 : 0);
    return f & 1 ? wide16.decode(b.subarray(q, q + n * 2)) : Array.from(b.subarray(q, q + n), (c) => String.fromCharCode(c)).join('');
  };
  function* records(p) { while (p + 4 <= b.length) { const id = d.getUint16(p, true), n = d.getUint16(p + 2, true); if (p + 4 + n > b.length) return; yield [id, p + 4, n]; p += 4 + n; } }
  let sst = null;
  for (const [id, o, n] of records(0)) {
    if (sst && id === 0x3c) { sst.push([o, n]); continue; }
    if (sst && !strings.length) strings = shared(sst);
    if (id === 0x809) old = d.getUint16(o, true) < 0x600;
    else if (id === 0x2f) throw bad('locked');
    else if (id === 0x22) y1904 = d.getUint16(o, true) === 1;
    else if (id === 0x85 && !b[o + 4] && !b[o + 5]) sheets.push({ at: d.getUint32(o, true), name: str(o + 6, 1) });
    else if (id === 0x41e) codes.set(d.getUint16(o, true), str(o + 2, old ? 1 : 2));
    else if (id === 0xe0) xfs.push(d.getUint16(o + 2, true));
    else if (id === 0xfc) sst = [[o, n]];
    else if (id === 0x0a) break;
  }
  // I testi condivisi proseguono in più record, e una parola può essere divisa a metà: il pezzo dopo ridice se usa 1 o 2 byte.
  function shared(parts) {
    const out = [], count = d.getUint32(parts[0][0] + 4, true);
    let k = 0, o = parts[0][0] + 8, end = parts[0][0] + parts[0][1];
    const more = () => { if (o < end) return true; if (++k >= parts.length) return false; [o] = parts[k]; end = o + parts[k][1]; return true; };
    const skip = (n) => { while (n > 0 && more()) { const s = Math.min(n, end - o); o += s; n -= s; } };
    while (out.length < count && more()) {
      let n = d.getUint16(o, true), f = b[o + 2], s = '';
      o += 3;
      const rich = f & 8 ? d.getUint16(o, true) : 0;
      if (f & 8) o += 2;
      const far = f & 4 ? d.getUint32(o, true) : 0;
      if (f & 4) o += 4;
      while (n > 0) {
        if (o >= end) { if (!more()) return out; f = b[o++]; }
        const w = f & 1 ? 2 : 1, c = Math.min(n, Math.floor((end - o) / w));
        if (!c) { o = end; continue; }
        if (w === 2) s += wide16.decode(b.subarray(o, o + c * 2)); else for (let i = 0; i < c; i++) s += String.fromCharCode(b[o + i]);
        o += c * w;
        n -= c;
      }
      out.push(s);
      skip(rich * 4 + far);
    }
    return out;
  }
  const rk = (v) => { let x; if (v & 2) x = v >> 2; else { const t = new DataView(new ArrayBuffer(8)); t.setInt32(4, v & ~3, true); x = t.getFloat64(0, true); } return v & 1 ? x / 100 : x; };
  const open = (sheet) => {
    const rows = [];
    let cut = false, wait = null, depth = 0;
    const put = (r, c, v) => { if (r >= ROWS || c >= COLS) { cut = true; return; } (rows[r] ??= [])[c] = v; };
    const num = (r, c, xf, v) => { const id = xfs[xf] ?? 0; put(r, c, { s: show(v, id, codes.get(id), y1904), n: true }); };
    for (const [id, o, n] of records(sheet.at)) {
      if (id === 0x809) { depth++; continue; }
      if (id === 0x0a && --depth <= 0) break;
      if (depth > 1) continue; // grafico dentro il foglio
      if (id === 0x207) { if (wait) put(...wait, { s: str(o, 2) }); wait = null; continue; }
      if (![0xfd, 0x203, 0x27e, 0xbd, 6, 0x205, 0x204, 0xd6].includes(id)) continue;
      const r = d.getUint16(o, true), c = d.getUint16(o + 2, true), xf = d.getUint16(o + 4, true);
      if (id === 0xfd) put(r, c, { s: strings[d.getUint32(o + 6, true)] ?? '' });
      else if (id === 0x203) num(r, c, xf, d.getFloat64(o + 6, true));
      else if (id === 0x27e) num(r, c, xf, rk(d.getInt32(o + 6, true)));
      else if (id === 0xbd) for (let i = 0; i < (n - 6) / 6; i++) num(r, c + i, d.getUint16(o + 4 + i * 6, true), rk(d.getInt32(o + 6 + i * 6, true)));
      else if (id === 0x205) { if (!b[o + 7]) put(r, c, { s: b[o + 6] ? 'VERO' : 'FALSO' }); } else if (id === 6) {
        if (d.getUint16(o + 12, true) !== 0xffff) num(r, c, xf, d.getFloat64(o + 6, true));
        else if (b[o + 6] === 0) wait = [r, c];
        else if (b[o + 6] === 1) put(r, c, { s: b[o + 8] ? 'VERO' : 'FALSO' });
      } else put(r, c, { s: str(o + 6, 2) });
    }
    return { rows: Array.from(rows, (x) => Array.from(x ?? [], (y) => y ?? null)), cut };
  };
  return { sheets: sheets.map((s) => ({ name: s.name, open: async () => open(s) })) };
}

/* ---------- sulla pagina ---------- */
const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const grid = (rows) => {
  const t = make('table'), body = make('tbody'), wide = Math.max(0, ...rows.map((r) => r.length));
  for (const r of rows) {
    const tr = make('tr');
    for (let i = 0; i < wide; i++) tr.append(make('td', r[i]?.n ? 'num' : '', r[i]?.s ?? r[i] ?? ''));
    body.append(tr);
  }
  t.append(body);
  const box = make('div', 'scroll');
  box.append(t);
  return box;
};
const START = 'Solo l’inizio del file';
// Risponde { node, note, watch? } per peek.js.
export async function draw(src) {
  const r = await read(src), node = make('div', 'office');
  if (r.blocks) {
    for (const b of r.blocks) {
      if (b.t === 'table') { node.append(grid(b.rows)); continue; }
      const p = make(b.h ? `h${Math.min(6, b.h + 2)}` : 'p', b.li !== undefined ? 'li' : '');
      if (b.li) p.style.marginInlineStart = `${Math.min(6, b.li) + 1}rem`;
      for (const x of b.runs) {
        let n = document.createTextNode(x.s);
        for (const tag of ['b', 'i', 'u']) if (x[tag]) { const w = make(tag); w.append(n); n = w; }
        p.append(n);
      }
      node.append(p);
    }
    if (!node.textContent.trim()) node.replaceChildren(make('p', '', 'Il documento è vuoto.'));
    return { node, note: r.cut ? START : '' };
  }
  if (!r.sheets.length) throw bad('format');
  const body = make('div'), names = make('div', 'sheets'), state = { node, note: '' };
  let tell = null; // cambiando foglio cambia anche la nota sotto l'anteprima
  state.watch = (root, f) => { tell = f; f(state.note); return () => { tell = null; }; };
  const show_ = async (i) => {
    const s = await r.sheets[i].open();
    [...names.children].forEach((b, k) => b.setAttribute('aria-pressed', k === i));
    body.replaceChildren(s.rows.some((x) => x.length) ? grid(s.rows) : make('p', '', 'Il foglio è vuoto.'));
    state.note = s.cut ? 'Solo l’inizio del foglio' : '';
    tell?.(state.note);
  };
  if (r.sheets.length > 1) {
    names.append(...r.sheets.map((s, i) => { const b = make('button', 'chip', s.name); b.type = 'button'; b.onclick = () => show_(i).catch(console.warn); return b; }));
    node.append(names);
  }
  node.append(body);
  await show_(0);
  return state;
}
// Poche righe di testo per la griglia.
export async function text(src) {
  const r = await read(src), rows = r.sheets ? (await r.sheets[0]?.open())?.rows ?? [] : r.blocks.flatMap((b) => (b.t === 'table' ? b.rows : [[b.runs.map((x) => x.s).join('')]]));
  return rows.slice(0, 40).map((x) => x.map((c) => c?.s ?? c ?? '').join('  ')).filter(Boolean).join('\n').slice(0, 1500);
}

/* ---------- da una fonte di peek.js ---------- */
// Risponde { blocks, cut } oppure { sheets: [{ name, open() -> { rows, cut } }] }
export async function read(src) {
  const bytes = async (b) => new Uint8Array(await b.arrayBuffer());
  let whole = null;
  const all = () => (whole ??= src.all().then(bytes)), part = src.range && src.size > 400 * 1024;
  const get = async (from, to) => { if (!part || whole) return (await all()).subarray(from, to); return bytes(await src.range(from, Math.min(to, src.size))); };
  const head = await get(0, Math.min(8, src.size)), sign = [...head].map((x) => x.toString(16).padStart(2, '0')).join('');
  if (sign.startsWith('504b')) {
    const z = await zip(get, src.size), main = [...z.files.keys()].find((n) => /^word\/document\d*\.xml$/.test(n));
    if (!main) return xlsx(z);
    const r = await z.text(main, XML);
    return docx(r.text, r.cut);
  }
  const b = await all();
  if (sign.startsWith('d0cf11e0')) {
    const box = cfb(b);
    if (box.has('EncryptedPackage')) throw bad('locked');
    return box.has('WordDocument') ? doc(box) : xls(box);
  }
  const s = latin.decode(b.subarray(0, 400000));
  if (s.startsWith('{\\rtf')) return rtf(s);
  // Molti programmi chiamano .xls una pagina HTML, un XML o un testo.
  const text = decode(b.buffer.slice(b.byteOffset, b.byteOffset + Math.min(b.length, 2 ** 20)), b.length > 2 ** 20);
  if (/^\s*</.test(text)) {
    const rows = [...new DOMParser().parseFromString(text.replace(/<\?[^>]*>/g, ''), 'text/html').querySelectorAll('tr, row')].map((r) => [...r.querySelectorAll('td, th, cell')].map((c) => ({ s: c.textContent.trim() })));
    if (rows.length) return { sheets: [{ name: '', open: async () => ({ rows: rows.slice(0, ROWS), cut: rows.length > ROWS }) }] };
  } else if (!text.slice(0, 2000).includes('\0')) return { blocks: text.slice(0, CHARS).split(/\r?\n/).map((x) => ({ t: 'p', runs: x ? [{ s: x }] : [] })), cut: text.length > CHARS };
  throw bad('format');
}
