// Cosa dice un'immagine di sé, leggendo solo l'inizio del file: dimensioni, e per le foto data, fotocamera, scatto e luogo (EXIF).
const str = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
// Larghezza e altezza da JPEG, PNG, GIF e WebP. null se non si capisce.
export function sizeIn(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.length);
  if (b.length < 30) return null;
  if (str(b, 1, 3) === 'PNG') return [d.getUint32(16), d.getUint32(20)];
  if (str(b, 0, 3) === 'GIF') return [d.getUint16(6, true), d.getUint16(8, true)];
  if (str(b, 0, 4) === 'RIFF' && str(b, 8, 4) === 'WEBP') {
    const kind = str(b, 12, 4);
    if (kind === 'VP8X') return [1 + (b[24] | b[25] << 8 | b[26] << 16), 1 + (b[27] | b[28] << 8 | b[29] << 16)];
    if (kind === 'VP8 ') return [d.getUint16(26, true) & 0x3fff, d.getUint16(28, true) & 0x3fff];
    if (kind === 'VP8L') { const v = d.getUint32(21, true); return [1 + (v & 0x3fff), 1 + (v >> 14 & 0x3fff)]; }
    return null;
  }
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [d.getUint16(i + 7), d.getUint16(i + 5)];
    i += 2 + d.getUint16(i + 2);
  }
  return null;
}
export function exifIn(b) {
  let t = -1;
  for (let i = b.indexOf(0x45); i >= 0 && i + 14 < b.length; i = b.indexOf(0x45, i + 1)) { // "Exif\0\0" e poi un TIFF: vale per JPEG e HEIC
    if (str(b, i, 6) === 'Exif\0\0' && ['II*\0', 'MM\0*'].includes(str(b, i + 6, 4))) { t = i + 6; break; }
  }
  if (t < 0) return {};
  const d = new DataView(b.buffer, b.byteOffset + t, b.length - t), le = b[t] === 0x49, u16 = (p) => d.getUint16(p, le), u32 = (p) => d.getUint32(p, le);
  const read = (at) => {
    const out = {};
    try {
      for (let n = u16(at), p = at + 2; n-- > 0; p += 12) {
        const type = u16(p + 2), count = u32(p + 4), bytes = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8][type];
        if (!bytes || count > 1000) continue;
        const q = bytes * count > 4 ? u32(p + 8) : p + 8;
        if (q + bytes * count > d.byteLength) continue;
        const one = (i) => (type === 3 ? u16(q + 2 * i) : type === 4 ? u32(q + 4 * i) : type === 5 ? u32(q + 8 * i) / u32(q + 8 * i + 4) : type === 10 ? d.getInt32(q + 8 * i, le) / d.getInt32(q + 8 * i + 4, le) : d.getUint8(q + i));
        out[u16(p)] = type === 2 ? new TextDecoder().decode(b.subarray(t + q, t + q + count)).split('\0')[0].trim() : count === 1 ? one(0) : Array.from({ length: count }, (_, i) => one(i));
      }
    } catch { /* tagliato o rovinato: vale quello letto */ }
    return out;
  };
  const a = read(u32(4)), x = a[0x8769] ? read(a[0x8769]) : {}, g = a[0x8825] ? read(a[0x8825]) : {};
  const deg = (v, r) => { if (!Array.isArray(v) || v.length < 3) return null; const k = v[0] + v[1] / 60 + v[2] / 3600; return Number.isFinite(k) ? (/[SW]/.test(r) ? -k : k) : null; };
  const lat = deg(g[2], g[1]), lon = deg(g[4], g[3]), m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/.exec(x[0x9003] ?? a[0x132] ?? ''), num = (v) => (Number.isFinite(v) && v > 0 ? v : null), one = (v) => num(Array.isArray(v) ? v[0] : v);
  return {
    taken: m && +m[1] > 1900 ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime() : null,
    camera: [a[0x10f], a[0x110]].filter(Boolean).filter((v, i, l) => i || !l[1]?.toLowerCase().startsWith(v.toLowerCase())).join(' ') || null, lens: x[0xa434] || null,
    f: one(x[0x829d]), exposure: one(x[0x829a]), iso: one(x[0x8827]), focal: one(x[0x920a]), turned: a[0x112] >= 5 && a[0x112] <= 8,
    place: lat !== null && lon !== null && (lat || lon) ? [lat, lon] : null,
  };
}
const dec = (n, k = 1) => n.toLocaleString('it-IT', { maximumFractionDigits: k });
export const shotText = ({ f, exposure, iso, focal }) => [f && `f/${dec(f)}`, exposure && (exposure >= .3 ? `${dec(exposure)} s` : `1/${Math.round(1 / exposure)} s`), iso && `ISO ${iso}`, focal && `${dec(focal)} mm`].filter(Boolean).join(', ');
