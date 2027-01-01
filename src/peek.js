import { decode } from './text.js';
import { officeOf, draw as office, text as officeText } from './office.js';
import { video } from './video.js';
import { draw as note, isNote, switcher } from './note.js';
export { decode };
// Anteprima lampo: si tiene premuto un file. Si comincia a leggere appena il dito si ferma, prima ancora di mostrare qualcosa.
// Una fonte è { key, name, type, size, thumb?(), all(), head(n), range?(da, a) }: per i file lontani si scarica solo il necessario.
const TEXT = /\.(txt|md|markdown|csv|tsv|log|json|xml|html?|css|js|mjs|ts|py|java|c|h|cpp|sh|ini|conf|cfg|ya?ml|toml|srt|vtt|tex|sql|vcf|ics|eml|gpx|kml)$/i;
const IMAGE = /\.(jpe?g|png|gif|webp|avif|bmp|svg|heic|heif)$/i;
const VIDEO = /\.(mp4|m4v|webm|mov|mkv|3gp|ogv|avi|wmv|flv|mpe?g)$/i;
export const kindOf = ({ name, type = '' }) => (type === 'application/pdf' || /\.pdf$/i.test(name) ? 'pdf'
  : /^image\//.test(type) || IMAGE.test(name) ? 'image' : /^text\//.test(type) || TEXT.test(name) ? 'text' : /^video\//.test(type) || VIDEO.test(name) ? 'video' : officeOf(name));

const HEAD = 48 * 1024, WHOLE = 1.5 * 2 ** 20, CHUNK = 128 * 1024;

let lib = null, worker = null;
const pdfjs = () => (lib ??= import(new URL('pdf/pdf.js', document.baseURI).href).then((m) => {
  m.GlobalWorkerOptions.workerSrc = new URL('pdf/worker.js', document.baseURI).href;
  worker = new m.PDFWorker();
  return m;
}).catch((e) => { lib = null; throw e; }));
// Preparare il lettore di PDF richiede qualche decimo di secondo: meglio farlo prima che serva.
export const warm = () => { (window.requestIdleCallback ?? setTimeout)(() => pdfjs().catch(console.warn)); };

async function pdf(src, width) {
  const m = await pdfjs(), opts = { worker, wasmUrl: new URL('pdf/', document.baseURI).href, disableAutoFetch: true, disableStream: true, rangeChunkSize: CHUNK, verbosity: 0 };
  let failed;
  const broken = new Promise((_, no) => { failed = no; });
  broken.catch(() => {});
  if (!src.range || src.size <= WHOLE) opts.data = new Uint8Array(await (await src.all()).arrayBuffer());
  else {
    const t = new m.PDFDataRangeTransport(src.size, null), again = () => new Promise((ok) => setTimeout(ok, 1500));
    t.requestDataRange = (from, to) => {
      const get = () => src.range(from, Math.min(to, src.size));
      get().catch(() => again().then(get)).then((b) => b.arrayBuffer()).then((b) => t.onDataRange(from, new Uint8Array(b))).catch(failed);
    };
    opts.range = t;
  }
  const task = m.getDocument(opts), free = () => { task.destroy().catch(() => {}); };
  const node = document.createElement('div');
  node.className = 'pages';
  let doc, slots = [];
  const draw = async (i) => {
    const page = await doc.getPage(i + 1), base = page.getViewport({ scale: 1 }), view = page.getViewport({ scale: Math.min(width / base.width, 3200 / base.height) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(view.width);
    canvas.height = Math.round(view.height);
    slots[i].style.aspectRatio = `${canvas.width} / ${canvas.height}`;
    await page.render({ canvas, viewport: view }).promise;
    slots[i].replaceChildren(canvas);
  };
  try {
    await Promise.race([broken, (async () => {
      doc = await task.promise;
      slots = Array.from({ length: doc.numPages }, () => document.createElement('div'));
      node.append(...slots);
      await draw(0); // le altre pagine si disegnano scorrendo
      for (const s of slots) s.style.aspectRatio = slots[0].style.aspectRatio;
    })()]);
  } catch (e) { free(); throw e; }
  // Disegna le pagine vicine a quella che si guarda e libera la memoria delle altre. Risponde con la funzione per smettere.
  const watch = (root, onPage) => {
    const near = new Set();
    let at = 0, busy = false, on = true;
    const pump = async () => {
      if (busy) return;
      busy = true;
      while (on) {
        const next = [...near].filter((i) => !slots[i].firstChild && !slots[i].dataset.bad).sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0];
        if (next === undefined) break;
        try { await Promise.race([broken, draw(next)]); } catch (e) { console.warn(e); slots[next].dataset.bad = '1'; }
        if (!near.has(next) && next) slots[next].replaceChildren();
      }
      busy = false;
    };
    const eye = new IntersectionObserver((list) => {
      for (const { target, isIntersecting } of list) {
        const i = slots.indexOf(target);
        if (isIntersecting) near.add(i); else { near.delete(i); if (i) target.replaceChildren(); }
      }
      pump();
    }, { root, rootMargin: '120% 0px' });
    slots.forEach((s) => { delete s.dataset.bad; eye.observe(s); });
    const move = () => {
      const line = root.getBoundingClientRect().top + root.clientHeight / 3;
      let lo = 0, hi = slots.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (slots[mid].getBoundingClientRect().top <= line) lo = mid; else hi = mid - 1; }
      at = root.scrollTop + root.clientHeight >= root.scrollHeight - 2 ? slots.length - 1 : lo;
      onPage(slots.length > 1 ? `Pagina ${at + 1} di ${slots.length}` : '');
    };
    root.addEventListener('scroll', move, { passive: true });
    move();
    return () => { on = false; eye.disconnect(); root.removeEventListener('scroll', move); };
  };
  return { node, note: '', watch, free };
}
async function image(src) {
  const i = new Image();
  i.alt = src.name;
  let small = null;
  let url = URL.createObjectURL(await (src.thumb ? src.thumb().then((b) => { small = b; return b; }, () => src.all()) : src.all()));
  i.src = url;
  try { await i.decode(); } catch { URL.revokeObjectURL(url); throw Object.assign(new Error('formato'), { code: 'format' }); }
  // Ingrandendo serve l'originale: la miniatura del server si sgrana.
  if (small && src.size > small.size && src.size < 40 * 2 ** 20) i.sharpen = () => {
    i.sharpen = null;
    src.all().then(async (b) => {
      const full = URL.createObjectURL(b), probe = new Image();
      probe.src = full;
      try { await probe.decode(); } catch { return URL.revokeObjectURL(full); } // formato che il telefono non legge: resta la miniatura
      URL.revokeObjectURL(url);
      i.style.width = `${i.offsetWidth}px`; // stessa misura a schermo: cambia solo il dettaglio
      i.style.height = `${i.offsetHeight}px`;
      i.src = url = full;
    }).catch(console.warn);
  };
  return { node: i, note: '', free: () => URL.revokeObjectURL(url) };
}
async function text(src) {
  const pre = document.createElement('pre'), b = src.size ? await src.head(HEAD) : new Blob([]);
  const words = decode(await b.arrayBuffer(), src.size > b.size), about = src.size > b.size ? 'Solo l’inizio del file' : '';
  pre.textContent = words || 'Il file è vuoto.';
  if (!words || !isNote(src)) return { node: pre, note: about };
  // Markdown: formattato, o il testo com'è.
  const box = document.createElement('div'), body = document.createElement('div'), nice = note(words);
  box.className = 'md-peek';
  box.append(switcher(true, (on) => body.replaceChildren(on ? nice : pre)).node, body);
  return { node: box, note: about };
}

async function none(src) {
  const d = document.createElement('div');
  d.className = 'no-peek';
  d.textContent = (/\.([a-z0-9]{1,5})$/i.exec(src.name)?.[1] ?? 'file').toUpperCase();
  return { node: d, note: src.big ? 'Troppo grande per l’anteprima' : 'Questo tipo di file non ha un’anteprima' };
}
const kept = new Map(); // le ultime anteprime: riaprirle è immediato
export function load(src, width) {
  const had = kept.get(src.key);
  if (had) { kept.delete(src.key); kept.set(src.key, had); return had; }
  const isVideo = src.video && kindOf(src) === 'video', kind = src.big && !isVideo ? null : kindOf(src), p = isVideo ? video(src) : kind === 'pdf' ? pdf(src, width) : kind === 'image' ? image(src) : kind === 'text' ? text(src) : kind ? office(src) : none(src);
  kept.set(src.key, p);
  p.catch(() => kept.delete(src.key));
  if (kept.size > 12) {
    const [old, q] = kept.entries().next().value;
    kept.delete(old);
    q.then(({ free }) => free?.(), () => {});
  }
  return p;
}

// Miniatura per la griglia: un'immagine leggera o l'inizio di un testo. Una alla volta per tre file, e niente resta in memoria oltre al risultato.
const SIDE = 400;
let running = 0;
const queue = [];
export const tile = (src, side = SIDE) => new Promise((ok, no) => { queue.push({ src, side, ok, no }); pump(); });
export const dropTiles = () => { for (const q of queue.splice(0)) q.no(new Error('chiusa')); };
function pump() {
  while (running < 3 && queue.length) {
    const { src, side, ok, no } = queue.shift();
    running++;
    small(src, side).then(ok, no).finally(() => { running--; pump(); });
  }
}
const shrink = (c) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('immagine'))), 'image/jpeg', .85));
async function small(src, side) {
  const kind = src.big && !src.mini ? null : kindOf(src);
  if (kind === 'text') { const b = src.size ? await src.head(1500) : new Blob([]); return decode(await b.arrayBuffer(), src.size > b.size); }
  if (kind === 'pdf') {
    const p = await pdf(src, side);
    try { return await shrink(p.node.querySelector('canvas')); } finally { p.free(); }
  }
  if (kind === 'doc' || kind === 'sheet') return officeText(src);
  if (kind !== 'image' && kind !== 'video') return null;
  const sharp = side > SIDE && kind === 'image' && !src.big; // casella larga: non basta la miniatura
  const b = await (sharp ? src.thumb?.().catch(() => null) : src.mini?.().catch(() => null)) ?? (src.big || kind === 'video' ? null : await src.all());
  if (!b) return null;
  const whole = await createImageBitmap(b), k = Math.min(1, side / Math.max(whole.width, whole.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(whole.width * k));
  c.height = Math.max(1, Math.round(whole.height * k));
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; // il JPEG non ha trasparenza
  x.fillRect(0, 0, c.width, c.height);
  x.drawImage(whole, 0, 0, c.width, c.height);
  whole.close();
  return shrink(c);
}

// Dito fermo per HOLD ms: anteprima. Muoversi per scorrere annulla.
const EARLY = 90, HOLD = 280;
export function holdable(root, sourceOf, prepare, show) {
  let timers = [], from = null, eat = false;
  const stop = () => { timers.forEach(clearTimeout); timers = []; from = null; };
  root.addEventListener('pointerdown', (e) => {
    eat = false;
    stop();
    if (!e.isPrimary || e.button) return;
    const src = sourceOf(e.target);
    if (!src) return;
    from = [e.clientX, e.clientY];
    timers = [setTimeout(() => prepare(src), EARLY), setTimeout(() => { stop(); eat = true; show(src); }, HOLD)];
  });
  root.addEventListener('pointermove', (e) => { if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 10) stop(); });
  for (const t of ['pointerup', 'pointercancel']) root.addEventListener(t, stop);
  root.addEventListener('scroll', stop, true);
  // Alzando il dito non si deve anche aprire o spuntare il file.
  root.addEventListener('click', (e) => { if (eat) { eat = false; e.preventDefault(); e.stopPropagation(); } }, true);
  // Tasto destro, tastiera, e la pressione lunga di Android (che altrimenti selezionerebbe il testo).
  root.addEventListener('contextmenu', (e) => {
    const src = sourceOf(e.target);
    if (!src) return;
    e.preventDefault();
    if (!eat && e.pointerType !== 'touch') { stop(); show(src); }
  });
}
