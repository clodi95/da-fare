// Relazioni e sottorelazioni (nate come "dossier"): { id, name, parent, person }, due livelli al massimo. Un todo ne ha uno o nessuno (todo.folder).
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
