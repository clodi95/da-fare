// Copia dei dati in un file: serve a cambiare telefono e a passare tra PWA e app Android.
// Formato 2: una riga con la lunghezza dell'indice, l'indice JSON, poi i contenuti uno dopo l'altro.
// Così il file si scrive e si legge senza tenerlo tutto in memoria. Il formato 1 (app 1.6 e 1.7) era solo JSON.
import { clean as cleanSrc } from './origin.js';
import { cleanDirs } from './folders.js';
import { cleanName } from './files.js';
import { clean, extras } from './people.js';
import { cleanPlace } from './arrivals.js';
import { clean as cleanTags, inside as cleanInside, read as readTags, readColors } from './tags.js';
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null);
const num = (v) => (Number.isFinite(v) ? v : null);
const FAIRMAIL = /^https:\/\/link\.fairemail\.net\/#\d+$/;

const IMAGE = /^image\/(webp|png|jpeg)$/;
const MAGIC = 'da-fare 2 ';
const BAD = 'Questo file non è una copia di Da fare.';

// images: { id, full, thumb } e files: { ...dati, blob }, con i contenuti come Blob.
export function pack(todos, folders, images, files, people = [], now = Date.now(), tags = {}, tagColors = {}) {
  const of = (b) => [b.size, b.type];
  // Le immagini di persone e relazioni vanno tra le altre, con un id riconoscibile.
  const own = [...people.filter((p) => p.img).map((p) => ({ id: `persona:${p.id}`, ...p.img })), ...folders.filter((f) => f.cover?.img).map((f) => ({ id: `copertina:${f.id}`, ...f.cover.img }))];
  images = [...images, ...own];
  people = people.map(({ img, ...p }) => p);
  folders = folders.map((f) => (f.cover?.img ? { ...f, cover: { own: true } } : f));
  const index = new Blob([JSON.stringify({ app: 'da-fare', format: 2, exportedAt: now, todos, folders, people, tags, tagColors,
    images: images.map((i) => ({ id: i.id, full: of(i.full), thumb: of(i.thumb) })),
    files: files.map(({ blob, ...f }) => ({ ...f, content: of(blob) })) })]);
  return new Blob([`${MAGIC}${index.size}\n`, index, ...images.flatMap((i) => [i.full, i.thumb]), ...files.map((f) => f.blob)]);
}

// Il contenuto delle voci dell'indice, nell'ordine in cui è stato scritto.
async function read(file) {
  const head = /^da-fare (\d+) (\d{1,10})\n/.exec(await file.slice(0, 40).text());
  if (!head) {
    let d;
    try { d = JSON.parse(await file.text()); } catch { d = null; }
    if (d?.app !== 'da-fare' || !Array.isArray(d.todos)) throw new Error(BAD);
    if (d.format === 1) {
      const isImg = (s) => typeof s === 'string' && /^data:image\/(webp|png|jpeg);base64,/.test(s);
      const blob = async (u) => (await fetch(u)).blob();
      d.images = await Promise.all((Array.isArray(d.images) ? d.images : []).filter((i) => isImg(i?.full) && isImg(i?.thumb))
        .map(async (i) => ({ id: i.id, full: await blob(i.full), thumb: await blob(i.thumb) })));
      return { ...d, files: [] };
    }
  }
  if (head?.[1] !== '2') throw new Error('Questa copia viene da una versione più nuova. Aggiorna l’app e riprova.');
  let at = head[0].length, d;
  const take = (size, type) => {
    if (!Number.isInteger(size) || size < 0 || at + size > file.size) throw new Error('Questa copia è incompleta. Prova con un’altra.');
    at += size;
    return file.slice(at - size, at, typeof type === 'string' ? type : '');
  };
  const content = (c) => (Array.isArray(c) ? take(...c) : take());
  const index = take(+head[2]);
  try { d = JSON.parse(await index.text()); } catch { d = null; }
  if (d?.app !== 'da-fare' || ![d.todos, d.images, d.files].every(Array.isArray)) throw new Error(BAD);
  d.images = d.images.map((i) => ({ id: i?.id, full: content(i?.full), thumb: content(i?.thumb) }));
  d.files = d.files.map((f) => ({ ...f, blob: content(f?.content) }));
  return d;
}

// Un file può essere rovinato o modificato: tiene solo i campi noti, con il tipo giusto.
export async function unpack(file) {
  const d = await read(file);
  const arr = (a) => (Array.isArray(a) ? a.filter((x) => x && typeof x === 'object' && str(x.id, 100)) : []);
  const every = arr(d.images).filter((i) => IMAGE.test(i.full.type) && IMAGE.test(i.thumb.type)), OWN = /^(persona|copertina):/;
  const images = every.filter((i) => !OWN.test(i.id)), ownImage = (kind, id) => { const i = every.find((x) => x.id === `${kind}:${id}`); return i && { full: i.full, thumb: i.thumb, at: Date.now() }; };
  const raw = arr(d.folders).filter((f) => str(f.name, 60)?.trim());
  const people = arr(d.people).map((p) => ({ id: p.id, ...clean(p), ...extras(p), ...(ownImage('persona', p.id) && { img: ownImage('persona', p.id) }) })).filter((p) => p.name), peopleIds = new Set(people.map((p) => p.id));
  const tops = new Set(raw.filter((f) => !f.parent).map((f) => f.id));
  const folders = raw.map((f) => ({ id: f.id, name: f.name.trim().slice(0, 60), parent: tops.has(f.parent) ? f.parent : null, ...(Number.isInteger(f.color) && !tops.has(f.parent) && { color: f.color }), ...(cleanDirs(f.dirs).length && { dirs: cleanDirs(f.dirs) }), person: peopleIds.has(f.person) ? f.person : null,
    ...(ownImage('copertina', f.id) ? { cover: { img: ownImage('copertina', f.id) } } : f.cover?.person === true && { cover: { person: true } }) }));
  const imageIds = new Set(images.map((i) => i.id)), folderIds = new Set(folders.map((f) => f.id));

  const todos = arr(d.todos).filter((t) => str(t.title, 300)?.trim()).map((t) => ({
    id: t.id,
    nid: Number.isInteger(t.nid) && t.nid > 0 && t.nid <= 1e9 ? t.nid : 1 + Math.floor(Math.random() * 1e9),
    title: str(t.title, 300), due: num(t.due), pinned: t.pinned === true && t.proposed !== true,
    done: t.done === true, doneAt: t.done === true ? num(t.doneAt) ?? Date.now() : null, createdAt: num(t.createdAt) ?? Date.now(),
    snooze: num(t.snooze), notified: num(t.notified),
    images: (Array.isArray(t.images) ? t.images : []).filter((i) => imageIds.has(i)),
    folder: folderIds.has(t.folder) ? t.folder : null,
    steps: arr(t.steps).filter((s) => ['step', 'goal', 'done'].includes(s.kind) && str(s.text, 300)).map((s) => ({
      id: s.id, kind: s.kind, at: num(s.at) ?? Date.now(), text: str(s.text, 300), ...(s.kind === 'goal' && { from: str(s.from, 300) }), ...(s.kind === 'goal' && s.next === true && { next: true }),
    })),
    ...(num(t.due) != null && Number.isInteger(t.repeat?.n) && t.repeat.n > 0 && t.repeat.n < 1000 && [2, 3, 4, 5].includes(t.repeat.unit)
      && { repeat: { n: t.repeat.n, unit: t.repeat.unit, from: num(t.repeat.from) ?? t.due } }),
    ...(num(t.nudge?.at) != null && { nudge: { at: t.nudge.at, repeat: Number.isInteger(t.nudge.repeat?.n) && t.nudge.repeat.n > 0 && t.nudge.repeat.n < 1000 && [2, 3, 4, 5].includes(t.nudge.repeat.unit) ? { n: t.nudge.repeat.n, unit: t.nudge.repeat.unit } : null, snooze: num(t.nudge.snooze), notified: num(t.nudge.notified) } }),
    ...(t.proposed === true && { proposed: true }),
    ...(t.mail && typeof t.mail === 'object' && { mail: {
      from: str(t.mail.from, 300), ...(str(t.mail.app, 100) && { app: str(t.mail.app, 100) }), text: str(t.mail.text, 4000) ?? '', link: FAIRMAIL.test(t.mail.link) ? t.mail.link : null,
      ...(str(t.mail.app, 100) && /^[\w.]{1,200}$/.test(t.mail.pkg) && { pkg: t.mail.pkg, ref: str(t.mail.ref, 100), who: str(t.mail.who, 4000), at: num(t.mail.at), ...(cleanPlace(t.mail.place) && { place: cleanPlace(t.mail.place) }) }),
    } }),
  }));
  // Le immagini dei todo compaiono anche tra i file: il contenuto è quello dell'immagine.
  const fulls = new Map(images.map((i) => [i.id, i.full]));
  const files = arr(d.files).filter((f) => f.shot !== true || fulls.has(f.id)).map((f) => (f.shot === true ? { ...f, blob: fulls.get(f.id) } : f)).map((f) => ({
    ...(f.shot === true && { shot: true }),
    ...(f.moved === true && { moved: true }),
    ...(num(f.edited) && { edited: f.edited }),
    ...(str(f.dir, 100) && { dir: str(f.dir, 100) }),
    ...(cleanTags(f.tags).length && { tags: cleanTags(f.tags) }),
    ...(cleanInside(f.inside) && { inside: cleanInside(f.inside) }),
    ...(cleanSrc(f.src) && { src: cleanSrc(f.src) }),
    id: f.id, name: cleanName(f.name), type: /^[\w.+-]+\/[\w.+-]+$/.test(f.type) ? f.type : 'application/octet-stream', size: f.blob.size,
    addedAt: num(f.addedAt) ?? Date.now(), todo: str(f.todo, 100), title: str(f.title, 300), folder: folderIds.has(f.folder) ? f.folder : null, blob: f.blob,
  }));
  return { todos, folders, images, files, people, tags: readTags(d.tags), tagColors: readColors(d.tagColors) };
}
