// IndexedDB: leggibile anche dal service worker, quando l'app è chiusa.
// v1: todos. v2: aggiunge images. v3: aggiunge folders.
// v4: aggiunge files (dati degli allegati) e blobs (contenuto, letto solo quando serve).
// v5: aggiunge people (rubrica). I todo esistenti non vengono toccati.
let dbp;
const open = () => (dbp ??= new Promise((ok, ko) => {
  const r = indexedDB.open('dafare', 5);
  r.onupgradeneeded = () => {
    for (const s of ['todos', 'images', 'folders', 'files', 'blobs', 'people'])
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
// I file di un todo eliminato restano: "files" ha i loro dati aggiornati.
export const del = (id, files = []) => run('readwrite', ['todos', 'files'], (s, fi) => {
  files.forEach((f) => fi.put(f));
  s.delete(id);
});
export const files = () => run('readonly', ['files'], (s) => s.getAll());
// Le immagini dei todo (shot) hanno il contenuto in "images", senza doppioni.
export const blob = async (id) => (await run('readonly', ['blobs'], (s) => s.get(id)))?.blob ?? (await image(id))?.full;
export const addFile = (f, blob) => run('readwrite', ['files', 'blobs'], (fi, bl) => { fi.put(f); bl.put({ id: f.id, blob }); });
export const putFile = (f) => run('readwrite', ['files'], (s) => s.put(f));
// I file eliminati (gone) restano fino al prossimo avvio, così "Annulla" li ritrova.
export const cleanFiles = () => run('readwrite', ['files', 'blobs'], (fi, bl) => {
  fi.getAll().onsuccess = (e) => e.target.result.filter((f) => f.gone).forEach((f) => { fi.delete(f.id); bl.delete(f.id); });
});
export const putImage = (i) => run('readwrite', ['images'], (s) => s.put(i));
export const image = (id) => run('readonly', ['images'], (s) => s.get(id));
// Todo e allegati insieme: o si salva tutto o niente.
export const put = (t, images = [], files = [], blobs = []) => run('readwrite', ['todos', 'images', 'files', 'blobs'], (s, im, fi, bl) => {
  images.forEach((i) => im.put(i));
  files.forEach((f) => fi.put(f));
  blobs.forEach((b) => bl.put(b));
  return s.put(t);
});
// Restano le immagini di un todo o della parte File. Le altre vanno via al prossimo avvio, così "Annulla" le ritrova.
export const cleanImages = () => run('readwrite', ['todos', 'files', 'images'], (s, fi, im) => {
  s.getAll().onsuccess = (e) => {
    const used = new Set(e.target.result.flatMap((t) => t.images ?? []));
    fi.getAll().onsuccess = (f) => {
      f.target.result.forEach((x) => x.shot && !x.gone && used.add(x.id));
      im.getAllKeys().onsuccess = (k) => k.target.result.forEach((id) => used.has(id) || im.delete(id));
    };
  };
});
export const folders = () => run('readonly', ['folders'], (s) => s.getAll());
export const putFolder = (f) => run('readwrite', ['folders'], (s) => s.put(f));
// Elimina i dossier indicati; todo e file passano a "to", mai eliminati.
export const delFolders = (ids, to) => run('readwrite', ['folders', 'todos', 'files'], (s, ...in_) => {
  ids.forEach((id) => s.delete(id));
  for (const store of in_) store.getAll().onsuccess = (e) => {
    for (const t of e.target.result) if (ids.has(t.folder)) store.put({ ...t, folder: to });
  };
});
export const images = () => run('readonly', ['images'], (s) => s.getAll());
// Aggiunge una copia ai dati presenti. A parità di id vince la copia.
export const restore = (todos, folders, images, files, people) => run('readwrite', ['todos', 'folders', 'images', 'files', 'blobs', 'people'], (td, fo, im, fi, bl, pe) => {
  people.forEach((p) => pe.put(p));
  todos.forEach((t) => td.put(t));
  folders.forEach((f) => fo.put(f));
  images.forEach((i) => im.put(i));
  files.forEach(({ blob, ...f }) => { fi.put(f); if (!f.shot) bl.put({ id: f.id, blob }); });
});
export const people = () => run('readonly', ['people'], (s) => s.getAll());
export const putPeople = (list) => run('readwrite', ['people'], (s) => { list.forEach((p) => s.put(p)); });
// Le relazioni della persona eliminata passano a "Nessuno".
export const delPerson = (id) => run('readwrite', ['people', 'folders'], (s, fo) => {
  s.delete(id);
  fo.getAll().onsuccess = (e) => { for (const f of e.target.result) if (f.person === id) fo.put({ ...f, person: null }); };
});
