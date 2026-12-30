// Dossier e subdossier: { id, name, parent }, due livelli al massimo. Un todo ne ha uno o nessuno (todo.folder).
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
