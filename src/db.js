// IndexedDB: leggibile anche dal service worker, quando l'app è chiusa.
let dbp;
const open = () => (dbp ??= new Promise((ok, ko) => {
  const r = indexedDB.open('dafare', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('todos', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ko(r.error);
}));
async function run(mode, fn) {
  const tx = (await open()).transaction('todos', mode);
  const req = fn(tx.objectStore('todos'));
  return new Promise((ok, ko) => {
    tx.oncomplete = () => ok(req.result);
    tx.onerror = tx.onabort = () => ko(tx.error);
  });
}
export const all = () => run('readonly', (s) => s.getAll());
export const get = (id) => run('readonly', (s) => s.get(id));
export const put = (t) => run('readwrite', (s) => s.put(t));
export const del = (id) => run('readwrite', (s) => s.delete(id));
