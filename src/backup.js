// Copia dei dati in un file: serve a cambiare telefono e a passare tra PWA e app Android.
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null);
const num = (v) => (Number.isFinite(v) ? v : null);
const FAIRMAIL = /^https:\/\/link\.fairemail\.net\/#\d+$/;

export const pack = (todos, folders, images, now = Date.now()) =>
  JSON.stringify({ app: 'da-fare', format: 1, exportedAt: now, todos, folders, images });

// Un file può essere rovinato o modificato: tiene solo i campi noti, con il tipo giusto.
export function unpack(text) {
  let d;
  try { d = JSON.parse(text); } catch { d = null; }
  if (d?.app !== 'da-fare' || !Array.isArray(d.todos)) throw new Error('Questo file non è una copia di Da fare.');
  if (d.format !== 1) throw new Error('Questa copia viene da una versione più nuova. Aggiorna l’app e riprova.');
  const arr = (a) => (Array.isArray(a) ? a.filter((x) => x && typeof x === 'object' && str(x.id, 100)) : []);
  const isImg = (s) => typeof s === 'string' && /^data:image\/(webp|png|jpeg);base64,/.test(s);

  const images = arr(d.images).filter((i) => isImg(i.full) && isImg(i.thumb)).map(({ id, full, thumb }) => ({ id, full, thumb }));
  const raw = arr(d.folders).filter((f) => str(f.name, 60)?.trim());
  const tops = new Set(raw.filter((f) => !f.parent).map((f) => f.id));
  const folders = raw.map((f) => ({ id: f.id, name: f.name.trim().slice(0, 60), parent: tops.has(f.parent) ? f.parent : null }));
  const imageIds = new Set(images.map((i) => i.id)), folderIds = new Set(folders.map((f) => f.id));

  const todos = arr(d.todos).filter((t) => str(t.title, 300)?.trim()).map((t) => ({
    id: t.id,
    nid: Number.isInteger(t.nid) && t.nid > 0 && t.nid <= 1e9 ? t.nid : 1 + Math.floor(Math.random() * 1e9),
    title: str(t.title, 300), due: num(t.due), pinned: t.pinned === true && t.proposed !== true,
    done: t.done === true, doneAt: t.done === true ? num(t.doneAt) ?? Date.now() : null, createdAt: num(t.createdAt) ?? Date.now(),
    snooze: num(t.snooze), notified: num(t.notified),
    images: (Array.isArray(t.images) ? t.images : []).filter((i) => imageIds.has(i)),
    folder: folderIds.has(t.folder) ? t.folder : null,
    steps: arr(t.steps).filter((s) => ['step', 'goal'].includes(s.kind) && str(s.text, 300)).map((s) => ({
      id: s.id, kind: s.kind, at: num(s.at) ?? Date.now(), text: str(s.text, 300), ...(s.kind === 'goal' && { from: str(s.from, 300) }), ...(s.kind === 'goal' && s.next === true && { next: true }),
    })),
    ...(t.proposed === true && { proposed: true }),
    ...(t.mail && typeof t.mail === 'object' && { mail: {
      from: str(t.mail.from, 300), text: str(t.mail.text, 4000) ?? '', link: FAIRMAIL.test(t.mail.link) ? t.mail.link : null,
    } }),
  }));
  return { todos, folders, images };
}

export const toDataUrl = (blob) => new Promise((ok, ko) => {
  const r = new FileReader();
  r.onload = () => ok(r.result);
  r.onerror = () => ko(r.error);
  r.readAsDataURL(blob);
});
export const toBlob = async (url) => (await fetch(url)).blob();
