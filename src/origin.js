// Da quale file viene una copia: src = { repo, path, size, time, id }. repo è una libreria Seafile o il telefono (D.ID);
// id è quello che Seafile dà al contenuto, skip l'avviso che l'utente ha ignorato (vedi mark, oppure 'gone'). Se l'originale non è più al suo posto lo si cerca tra i file con la stessa dimensione.
const nameOf = (p) => p.slice(p.lastIndexOf('/') + 1);
export const clean = (s) => (s && typeof s === 'object' && typeof s.repo === 'string' && typeof s.path === 'string' && s.path.startsWith('/')
  ? { repo: s.repo.slice(0, 100), path: s.path.slice(0, 4000), size: Number(s.size) || 0, time: Number(s.time) || null, id: typeof s.id === 'string' ? s.id.slice(0, 100) : null, ...(typeof s.skip === 'string' && { skip: s.skip.slice(0, 200) }) } : null);

// L'originale x è ancora quello copiato? 'maybe': stessa dimensione ma altra data, decide il contenuto.
export function compare(src, x) {
  if (src.id && x.id) return src.id === x.id ? 'same' : 'changed';
  return x.size !== src.size ? 'changed' : !src.time || src.time === x.time ? 'same' : 'maybe';
}
export const mark = (x) => `${x.size} ${x.time} ${x.id ?? ''}`; // la versione che l'utente ha scelto di ignorare

// Un solo giro su tutti i file conosciuti. files: le copie nell'app. Risponde { seen: id copia -> data dell'originale, lost: [{ f, list }] }.
export function look(files, libs) {
  const known = new Map(libs.map((l) => [l.id, l])), real = files.filter((f) => !f.shot && f.size > 0), paths = new Map(), sizes = new Map(), seen = new Map();
  const claimed = new Set(real.filter((f) => f.src).map((f) => f.src.repo + f.src.path));
  for (const f of real) {
    if (f.src) { if (!known.has(f.src.repo)) continue; const k = f.src.repo + f.src.path; paths.set(k, [...(paths.get(k) ?? []), f]); }
    sizes.set(f.size, []);
  }
  for (const l of libs) {
    const exact = [...paths.keys()].some((k) => k.startsWith(`${l.id}/`));
    for (let i = 0; i < l.size.length; i++) {
      const same = l.size[i] >= 0 && sizes.get(l.size[i]);
      if (!same && !exact) continue;
      const path = l.text.slice(l.at[i], l.at[i + 1] - 1), mine = paths.get(l.id + path);
      if (mine && l.size[i] >= 0) for (const f of mine) seen.set(f.id, l.time[i]);
      if (same) same.push({ repo: l.id, path, size: l.size[i], time: l.time[i] });
    }
  }
  const lost = [];
  for (const f of real) {
    if (seen.has(f.id) || (f.src && !known.has(f.src.repo))) continue;
    const names = new Set([f.name, f.src && nameOf(f.src.path)]), score = (c) => (names.has(nameOf(c.path)) ? 2 : 0) + (f.src?.time && f.src.time === c.time ? 1 : 0);
    const list = sizes.get(f.size).filter((c) => !claimed.has(c.repo + c.path)).sort((a, b) => score(b) - score(a)).slice(0, 3);
    if (list.length) lost.push({ f, list });
  }
  return { seen, lost };
}
