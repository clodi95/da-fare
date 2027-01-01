// File allegati: nome, dimensione, e come aprirli o farli uscire dall'app.
import { registerPlugin } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

const FileOpen = registerPlugin('FileOpen'); // FileOpenPlugin.java
export const MAX = 50 * 2 ** 20;

// Il nome arriva da fuori e su Android diventa un percorso.
export function cleanName(name, max = 60) {
  const n = String(name ?? '').replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[\\/:*?"<>|]/g, '_').replace(/^[.\s]+|\s+$/g, '');
  const dot = n.lastIndexOf('.'), ext = dot > 0 && n.length - dot <= 12 ? n.slice(dot) : '';
  const base = [...(ext ? n.slice(0, dot) : n)].slice(0, max).join('');
  return base + ext || 'file';
}
export const ext = (name) => (/\.([a-z0-9]{1,5})$/i.exec(name)?.[1] ?? 'file').toUpperCase();
// Un'immagine di un todo vista come file: stesso id, contenuto in "images".
export function ofImage(i, addedAt, original = '') {
  const kind = { 'image/png': 'png', 'image/jpeg': 'jpg' }[i.full.type] ?? 'webp', base = original.replace(/\.[a-z0-9]{1,5}$/i, '');
  const day = new Date(addedAt).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
  // "image" è il nome che il browser dà a ciò che si incolla.
  return { id: i.id, name: cleanName(`${!base || base === 'image' ? `Immagine del ${day}` : base}.${kind}`), type: i.full.type, size: i.full.size, addedAt, shot: true };
}
export function fmtSize(n) {
  if (n < 1024) return `${n} byte`;
  const mb = n / 2 ** 20;
  return mb < 1 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${mb.toLocaleString('it-IT', { maximumFractionDigits: 1 })} MB`;
}
// Solo questi si aprono nell'app. Una pagina HTML aperta qui potrebbe leggere i todo: gli altri tipi si scaricano.
export const isImage = (f) => /^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(f.type);

// Legge subito il contenuto: il file scelto può sparire prima che si prema Salva.
export async function fromFile(file) {
  if (file.size > MAX) throw new RangeError('troppo grande');
  const type = /^[\w.+-]+\/[\w.+-]+$/.test(file.type) ? file.type : 'application/octet-stream';
  const blob = new Blob([await file.arrayBuffer()], { type });
  return { meta: { id: crypto.randomUUID(), name: cleanName(file.name), type, size: blob.size, addedAt: Date.now() }, blob };
}

export function download(blob, name, newTab = false) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  if (newTab) a.target = '_blank'; else a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/* ---------- Android ---------- */
const DIR = 'aperti', CHUNK = 3 * 2 ** 20; // a pezzi: il ponte passa solo testo
const base64 = (blob) => new Promise((ok, ko) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1));
  r.onerror = () => ko(r.error);
  r.readAsDataURL(blob);
});
export async function toCache(blob, name) {
  const at = { path: `${DIR}/${crypto.randomUUID()}/${name}`, directory: Directory.Cache };
  const { uri } = await Filesystem.writeFile({ ...at, data: blob.size ? await base64(blob.slice(0, CHUNK)) : '', recursive: true });
  for (let i = CHUNK; i < blob.size; i += CHUNK) await Filesystem.appendFile({ ...at, data: await base64(blob.slice(i, i + CHUNK)) });
  return uri;
}
// Chiudere il pannello di condivisione non è un errore.
const send = (uri, title, dialogTitle) => Share.share({ title, files: [uri], dialogTitle }).catch((e) => {
  if (!/cancel/i.test(e?.message ?? '')) throw e;
});
// Più file insieme. items: { uri } se il file è già sul telefono, altrimenti { blob, name }.
export async function shareAll(items) {
  const files = [];
  for (const i of items) files.push(i.uri ?? await toCache(i.blob, i.name));
  await Share.share({ files, dialogTitle: 'Condividi' }).catch((e) => { if (!/cancel/i.test(e?.message ?? '')) throw e; });
}
export async function shareWeb(items) {
  const files = items.map((i) => new File([i.blob], i.name, { type: i.blob.type }));
  if (navigator.canShare?.({ files })) {
    try { return await navigator.share({ files }); } catch (e) { if (e.name === 'AbortError') return; console.warn(e); }
  }
  for (const i of items) { download(i.blob, i.name); await new Promise((r) => setTimeout(r, 300)); } // il browser non sa condividere: li scarica
}
export const share = async (blob, name, dialogTitle = 'Salva o invia') => send(await toCache(blob, name), name, dialogTitle);
export async function openNative(blob, f) {
  await openUri(await toCache(blob, f.name), f);
}
export const openUri = async (uri, f) => {
  try { await FileOpen.open({ uri, type: f.type }); } catch (e) {
    if (e?.code !== 'NO_APP') throw e;
    await send(uri, f.name, 'Nessuna app apre questo file');
  }
};
// Un file grande scritto a pezzi nella cache. fill(put) riceve la funzione che aggiunge un pezzo in base64.
export async function cacheParts(name, fill) {
  const dir = `${DIR}/${crypto.randomUUID()}`, at = { path: `${dir}/${cleanName(name)}`, directory: Directory.Cache };
  const space = (e) => { throw Object.assign(e, { code: 'space' }); };
  const drop = () => Filesystem.rmdir({ path: dir, directory: Directory.Cache, recursive: true }).catch(() => {});
  try {
    const { uri } = await Filesystem.writeFile({ ...at, data: '', recursive: true }).catch(space);
    await fill((data) => Filesystem.appendFile({ ...at, data }).catch(space), at);
    return uri;
  } catch (e) { drop(); throw e; }
}
// Tutto in una volta, dal telefono: per le librerie cifrate, che non si possono leggere a pezzi.
export async function downloadTo(at, url, want, onProgress) {
  const ear = await Filesystem.addListener('progress', (p) => { if (p.url === url) onProgress(p.bytes); });
  try { await Filesystem.downloadFile({ ...at, url, recursive: true, progress: true, connectTimeout: 12000, readTimeout: 120000 });
    const { size } = await Filesystem.stat(at);
    if (size !== want) throw new Error(`arrivati ${size} di ${want}`);
  }
  catch (e) { throw Object.assign(new Error(e?.message ?? 'rete'), { code: 'net' }); } finally { ear.remove(); }
}
// Le copie servono all'app che le ha aperte: dopo un giorno si tolgono.
export async function cleanCache() {
  const { files } = await Filesystem.readdir({ path: DIR, directory: Directory.Cache }).catch(() => ({ files: [] }));
  for (const f of files ?? []) if (f.mtime < Date.now() - 864e5) await Filesystem.rmdir({ path: `${DIR}/${f.name}`, directory: Directory.Cache, recursive: true });
}
