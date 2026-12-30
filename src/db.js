// IndexedDB: leggibile anche dal service worker, quando l'app è chiusa.
// v1: todos. v2: aggiunge images. v3: aggiunge folders. I todo esistenti non vengono toccati.
let dbp;
const open = () => (dbp ??= new Promise((ok, ko) => {
  const r = indexedDB.open('dafare', 3);
  r.onupgradeneeded = () => {
    for (const s of ['todos', 'images', 'folders'])
      if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' });
  };
  r.onsuccess = () => {
    // Lascia passare gli aggiornamenti futuri aperti da un'altra scheda.
    r.result.onversionchange = () => { r.result.close(); dbp = null; };
    ok(r.result);
  };
  r.onerror = () => { dbp = null; ko(r.error); };
}));
async function run(mode, stores, fn) {
  const tx = (await open()).transaction(stores, mode);
  const req = fn(...stores.map((s) => tx.objectStore(s)));
  return new Promise((ok, ko) => {
    tx.oncomplete = () => ok(req?.result);
    tx.onerror = tx.onabort = () => ko(tx.error);
  });
}
export const all = () => run('readonly', ['todos'], (s) => s.getAll());
export const get = (id) => run('readonly', ['todos'], (s) => s.get(id));
export const del = (id) => run('readwrite', ['todos'], (s) => s.delete(id));
export const image = (id) => run('readonly', ['images'], (s) => s.get(id));
// Todo e immagini nuove insieme: o si salva tutto o niente.
export const put = (t, images = []) => run('readwrite', ['todos', 'images'], (s, im) => {
  images.forEach((i) => im.put(i));
  return s.put(t);
});
// Le immagini di un todo eliminato restano fino al prossimo avvio, così "Annulla" le ritrova.
export const cleanImages = () => run('readwrite', ['todos', 'images'], (s, im) => {
  s.getAll().onsuccess = (e) => {
    const used = new Set(e.target.result.flatMap((t) => t.images ?? []));
    im.getAllKeys().onsuccess = (k) => k.target.result.forEach((id) => used.has(id) || im.delete(id));
  };
});
export const folders = () => run('readonly', ['folders'], (s) => s.getAll());
export const putFolder = (f) => run('readwrite', ['folders'], (s) => s.put(f));
// Elimina i dossier indicati; i loro todo passano a "to", mai eliminati.
export const delFolders = (ids, to) => run('readwrite', ['folders', 'todos'], (s, td) => {
  ids.forEach((id) => s.delete(id));
  td.getAll().onsuccess = (e) => {
    for (const t of e.target.result) if (ids.has(t.folder)) td.put({ ...t, folder: to });
  };
});
export const images = () => run('readonly', ['images'], (s) => s.getAll());
// Aggiunge una copia ai dati presenti. A parità di id vince la copia.
export const restore = (todos, folders, images) => run('readwrite', ['todos', 'folders', 'images'], (td, fo, im) => {
  todos.forEach((t) => td.put(t));
  folders.forEach((f) => fo.put(f));
  images.forEach((i) => im.put(i));
});
