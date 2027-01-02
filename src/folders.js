// Relazioni e sottorelazioni (nate come "dossier"): { id, name, parent, person }, due livelli al massimo. Un todo ne ha uno o nessuno (todo.folder).
import { clean as cleanLink } from './sync.js';
const byName = (a, b) => a.name.localeCompare(b.name, 'it', { numeric: true, sensitivity: 'base' });

// Ogni dossier seguito dai suoi subdossier, in ordine alfabetico.
export const tree = (folders) => folders.filter((f) => !f.parent).sort(byName)
  .flatMap((f) => [f, ...folders.filter((s) => s.parent === f.id).sort(byName)]);

export function pathOf(folders, id) {
  const f = folders.find((x) => x.id === id);
  if (!f) return '';
  const up = f.parent && folders.find((x) => x.id === f.parent);
  return up ? `${up.name} › ${f.name}` : f.name;
}
// Il dossier e, se è principale, i suoi subdossier.
export const family = (folders, id) =>
  new Set([id, ...folders.filter((f) => f.parent === id).map((f) => f.id)]);

export const inFolder = (todos, folders, id) => {
  if (!id) return todos;
  const ids = family(folders, id);
  return todos.filter((t) => ids.has(t.folder));
};
export const same = (folders, name, parent, except) => folders.find((f) =>
  f.id !== except && f.parent === parent && f.name.toLocaleLowerCase('it') === name.toLocaleLowerCase('it'));

// Un file sta dove sta il suo todo; se il todo non c'è più, o se è stato spostato a mano (moved), in file.folder.
export const placeOf = (f, todos) => {
  const t = f.todo && !f.moved && todos.find((x) => x.id === f.todo);
  return t ? t.folder ?? null : f.folder ?? null;
};
export const NONE = 'senza'; // la voce "Senza relazione"
export const filesIn = (files, todos, folders, id) => {
  const ids = id === NONE ? new Set([null]) : family(folders, id);
  return files.filter((f) => ids.has(placeOf(f, todos))).sort((a, b) => b.addedAt - a.addedAt);
};

/* Cartelle dei file dentro una relazione: relazione.dirs = [{ id, name, parent }], una dentro l'altra, e file.dir.
   Esistono solo nell'app. Un file con una cartella che non c'è (più) sta in cima alla relazione. */
export const dirOf = (f, folders, todos) => {
  const place = f.dir ? placeOf(f, todos) : null;
  return place && folders.find((x) => x.id === place)?.dirs?.some((d) => d.id === f.dir) ? f.dir : null;
};
export const dirsIn = (dirs, parent) => dirs.filter((d) => d.parent === parent).sort(byName);
export const dirPath = (dirs, id) => { const d = id && dirs.find((x) => x.id === id); return d ? [...dirPath(dirs, d.parent), d.name] : []; };
// Una cartella e tutto quello che ha dentro.
export const dirsUnder = (dirs, id) => new Set([id, ...dirs.filter((d) => d.parent === id).flatMap((d) => [...dirsUnder(dirs, d.id)])]);
// Tutte in ordine, con il livello.
export const dirTree = (dirs, parent = null, level = 0) => dirsIn(dirs, parent).flatMap((d) => [{ ...d, level }, ...dirTree(dirs, d.id, level + 1)]);
// Da una copia dei dati: solo campi validi, e nessuna cartella dentro se stessa.
export function cleanDirs(list) {
  const ok = new Map((Array.isArray(list) ? list : []).filter((d) => d && typeof d.id === 'string' && typeof d.name === 'string' && d.name.trim())
    .map((d) => [d.id.slice(0, 100), { id: d.id.slice(0, 100), name: d.name.trim().slice(0, 60), parent: typeof d.parent === 'string' ? d.parent : null, ...(cleanLink(d.link) && { link: cleanLink(d.link) }) }]));
  for (const d of ok.values()) {
    const seen = new Set([d.id]);
    for (let p = d.parent; p; p = ok.get(p).parent) if (seen.has(p) || !ok.has(p)) { d.parent = null; break; } else seen.add(p);
  }
  return [...ok.values()];
}
