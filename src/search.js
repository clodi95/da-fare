// Ricerca nei nomi dei file. Per ogni libreria c'è un solo testo con un percorso per riga: cercare lì dentro
// con indexOf è molto più veloce che controllare i file uno per uno.
export const plain = (s) => (/^[\x00-\x7f]*$/.test(s) ? s : s.normalize('NFD').replace(/\p{M}+/gu, '')).toLowerCase();

const words = (s) => new Set(s.split(' '));
export const KINDS = {
  doc: ['Documenti', words('pdf doc docx odt rtf txt md xls xlsx ods csv ppt pptx odp epub pages numbers key tex')],
  img: ['Immagini', words('jpg jpeg png gif webp heic heif avif bmp tif tiff svg raw cr2 cr3 nef arw dng psd xcf')],
  video: ['Video', words('mp4 mkv mov avi webm m4v mpg mpeg wmv 3gp ts')],
  audio: ['Audio', words('mp3 flac m4a ogg opus wav aac wma mid')],
  zip: ['Archivi', words('zip rar 7z tar gz tgz bz2 xz zst iso')],
  dir: ['Cartelle', null],
};

// dirs: [{ p: '/a/', id, n: nomi, s: dimensioni (-1 = cartella), m: date in secondi, d: { cartella: id } }]
export function build(id, name, dirs) {
  const lines = [], size = [], time = [];
  for (const { p, n, s, m } of dirs) for (let i = 0; i < n.length; i++) {
    if (n[i].includes('\n')) continue;
    lines.push(p + n[i]);
    size.push(s[i]);
    time.push(m[i]);
  }
  const text = lines.join('\n'), hay = plain(text);
  return { id, name, text, hay, at: starts(text, lines.length), hat: starts(hay, lines.length), size: Float64Array.from(size), time: Float64Array.from(time), files: size.reduce((n, x) => n + (x >= 0), 0) };
}
function starts(s, n) {
  const at = new Uint32Array(n + 1);
  for (let i = 1, p = -1; i < n; i++) at[i] = (p = s.indexOf('\n', p + 1)) + 1;
  at[n] = s.length + 1;
  return at;
}

// Parole in qualunque ordine, "frase esatta", -parola da escludere, *.pdf e f?to, est:pdf, #tag o tag:"due parole"
export function parse(text) {
  const q = { all: [], not: [], like: [], ext: null, tags: [], noTags: [] };
  for (const [, minus, tag, phrase, word] of plain(text).matchAll(/(-?)(#|tag:)?(?:"([^"]*)"?|(\S+))/g)) {
    const w = phrase ?? word;
    if (!w || (w === '-' && !minus)) continue;
    if (tag) { (minus ? q.noTags : q.tags).push(w); continue; }
    const ext = phrase === undefined && /^(?:est|ext):\.?([a-z0-9]+(?:,[a-z0-9]+)*)$/.exec(w);
    if (ext && !minus) q.ext = new Set([...(q.ext ?? []), ...ext[1].split(',')]);
    else if (phrase === undefined && /[*?]/.test(w)) {
      const re = new RegExp(`^${w.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\?/g, '.')}$`);
      q.like.push({ re, not: !!minus });
      if (!minus) q.hint = w.split(/[*?]+/).reduce((a, b) => (b.length > a.length ? b : a), q.hint ?? '');
    } else (minus ? q.not : q.all).push(w);
  }
  return q;
}
export const active = (q, f) => !!(q.all.length || q.not.length || q.like.length || q.ext || q.tags.length || q.noTags.length || f.tag || f.kind || f.from || f.to || f.min || f.max);

const extOf = (name) => { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(i + 1) : ''; };
const wordStart = (s, i) => i === 0 || !/[\p{L}\p{N}]/u.test(s[i - 1]);

// f: { kind, lib, from, to (secondi), min, max (byte), visible (niente file nascosti), sort: '' | 'time' | 'size' | 'name' | 'path' | 'tag',
// tag: un tag, '*' (almeno uno) o '-' (nessuno), tagsOf: da libreria + percorso ai tag }. Conta tutto, restituisce i primi `limit`.
export function search(libs, q, f = {}, limit = 100) {
  const found = [], keys = [], kind = KINDS[f.kind]?.[1], dirsOnly = f.kind === 'dir';
  const seek = [...q.all, q.hint ?? ''].reduce((a, b) => (b.length > a.length ? b : a), '');
  const tagged = f.tag || q.tags.length || q.noTags.length, want = f.tag && plain(f.tag);
  const pathOf = (lib, i) => lib.id + lib.text.slice(lib.at[i], lib.at[i + 1] - 1), tagsOf = (lib, i) => (lib.size[i] < 0 ? [] : f.tagsOf(pathOf(lib, i)).map(plain));
  const onlyFiles = kind || q.ext || f.min || f.max || tagged;
  for (const lib of libs) {
    if (f.lib && lib.id !== f.lib) continue;
    const { hay, hat, size, time } = lib, n = size.length;
    for (let i = 0, p = 0; i < n; i++) {
      if (seek) {
        p = hay.indexOf(seek, hat[i]);
        if (p < 0) break;
        if (p >= hat[i + 1]) { // salta alla riga trovata
          let lo = i + 1, hi = n - 1;
          while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (hat[mid] <= p) lo = mid; else hi = mid - 1; }
          i = lo;
        }
      }
      const s = size[i], t = time[i];
      if ((onlyFiles && s < 0) || (dirsOnly && s >= 0) || (f.from && t < f.from) || (f.to && t >= f.to) || (f.min && s < f.min) || (f.max && s > f.max)) continue;
      const line = hay.slice(hat[i], hat[i + 1] - 1);
      if (f.visible && line.includes('/.')) continue;
      if (q.all.length > 1 && !q.all.every((w) => line.includes(w))) continue;
      if (q.not.some((w) => line.includes(w))) continue;
      const name = line.slice(line.lastIndexOf('/') + 1);
      if (q.like.some(({ re, not }) => re.test(name) === not)) continue;
      if (kind || q.ext) { const e = extOf(name); if ((kind && !kind.has(e)) || (q.ext && !q.ext.has(e))) continue; }
      if (tagged) {
        const tags = tagsOf(lib, i);
        if ((want === '*' && !tags.length) || (want === '-' && tags.length) || (want && want !== '*' && want !== '-' && !tags.includes(want))) continue;
        if (!q.tags.every((w) => tags.some((x) => x.startsWith(w))) || q.noTags.some((w) => tags.some((x) => x.startsWith(w)))) continue;
      }
      let key = t;
      if (f.sort === 'size') key = s;
      else if (!f.sort) {
        let score = 0;
        for (const w of q.all) {
          const at = name.indexOf(w);
          if (at >= 0) score += at === 0 ? 4 : wordStart(name, at) ? 3 : 2;
          if (name === w || (at === 0 && name[w.length] === '.' && name.lastIndexOf('.') === w.length)) score += 3;
        }
        key += score * 1e11;
      }
      found.push([lib, i]);
      keys.push(key);
    }
  }
  const name = ([lib, i]) => { const l = lib.hay.slice(lib.hat[i], lib.hat[i + 1] - 1); return l.slice(l.lastIndexOf('/') + 1); };
  let top;
  if (f.sort === 'tag') top = found.map((x) => [tagsOf(...x).join(', '), name(x), x]).sort((a, b) => !a[0] - !b[0] || a[0].localeCompare(b[0], 'it', { numeric: true }) || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)).slice(0, limit).map((x) => x[2]);
  else if (f.sort === 'path') {
    // Cartella per cartella, con i numeri in ordine (2 prima di 10): confrontare testi già pronti è molto più svelto.
    const way = ([lib, i]) => (plain(lib.name) + lib.hay.slice(lib.hat[i], lib.hat[i + 1] - 1)).replaceAll('/', '\x01').replace(/\d+/g, (n) => n.padStart(12, '0'));
    top = found.map((x) => [way(x), x]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).slice(0, limit).map((x) => x[1]);
  } else if (f.sort === 'name') top = found.map((x) => [name(x), x]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).slice(0, limit).map((x) => x[1]);
  else {
    let min = -Infinity;
    if (found.length > limit) min = Float64Array.from(keys).sort()[found.length - limit];
    top = found.map((_, i) => i).filter((i) => keys[i] >= min).sort((a, b) => keys[b] - keys[a]).slice(0, limit).map((i) => found[i]);
  }
  return {
    total: found.length,
    items: top.map(([lib, i]) => {
      const full = lib.text.slice(lib.at[i], lib.at[i + 1] - 1), cut = full.lastIndexOf('/') + 1;
      return { lib: lib.id, library: lib.name, path: full, folder: full.slice(0, cut), name: full.slice(cut), dir: lib.size[i] < 0, size: Math.max(0, lib.size[i]), time: lib.time[i] };
    }),
  };
}

// Pezzi del nome da evidenziare: [testo, trovato?]
export function marks(name, terms) {
  const p = plain(name);
  if (p.length !== name.length) return [[name, false]];
  const on = new Uint8Array(name.length);
  for (const w of terms) for (let i = p.indexOf(w); i >= 0; i = p.indexOf(w, i + w.length)) on.fill(1, i, i + w.length);
  const out = [];
  for (let i = 0, j; i < name.length; i = j) { for (j = i + 1; j < name.length && on[j] === on[i]; j++); out.push([name.slice(i, j), !!on[i]]); }
  return out;
}
