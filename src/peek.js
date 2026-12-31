// Anteprima lampo: si tiene premuto un file. Si comincia a leggere appena il dito si ferma, prima ancora di mostrare qualcosa.
// Una fonte è { key, name, type, size, thumb?(), all(), head(n), range?(da, a) }: per i file lontani si scarica solo il necessario.
const TEXT = /\.(txt|md|markdown|csv|tsv|log|json|xml|html?|css|js|mjs|ts|py|java|c|h|cpp|sh|ini|conf|cfg|ya?ml|toml|srt|vtt|tex|sql|vcf|ics|eml|gpx|kml)$/i;
const IMAGE = /\.(jpe?g|png|gif|webp|avif|bmp|svg|heic|heif)$/i;
export const kindOf = ({ name, type = '' }) => (type === 'application/pdf' || /\.pdf$/i.test(name) ? 'pdf'
  : /^image\//.test(type) || IMAGE.test(name) ? 'image' : /^text\//.test(type) || TEXT.test(name) ? 'text' : null);

const HEAD = 48 * 1024, WHOLE = 1.5 * 2 ** 20, CHUNK = 128 * 1024;
export function decode(buffer, cut = false) {
  const b = new Uint8Array(buffer);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  // stream: il testo può essere tagliato a metà di una lettera.
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b, { stream: cut }); } catch { return new TextDecoder('windows-1252').decode(b); }
}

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
    const t = new m.PDFDataRangeTransport(src.size, null);
    t.requestDataRange = (from, to) => { src.range(from, Math.min(to, src.size)).then((b) => b.arrayBuffer()).then((b) => t.onDataRange(from, new Uint8Array(b))).catch(failed); };
    opts.range = t;
  }
  const task = m.getDocument(opts);
  try {
    return await Promise.race([broken, (async () => {
      const doc = await task.promise, page = await doc.getPage(1), base = page.getViewport({ scale: 1 });
      const canvas = document.createElement('canvas'), view = page.getViewport({ scale: Math.min(width / base.width, 2400 / base.height) });
      canvas.width = Math.round(view.width);
      canvas.height = Math.round(view.height);
      await page.render({ canvas, viewport: view }).promise;
      return { node: canvas, note: doc.numPages > 1 ? `Pagina 1 di ${doc.numPages}` : '' };
    })()]);
  } finally { task.destroy().catch(() => {}); }
}
async function image(src) {
  const i = new Image();
  i.alt = src.name;
  const url = URL.createObjectURL(await (src.thumb ? src.thumb().catch(() => src.all()) : src.all()));
  i.src = url;
  try { await i.decode(); } catch { URL.revokeObjectURL(url); throw Object.assign(new Error('formato'), { code: 'format' }); }
  return { node: i, note: '' };
}
async function text(src) {
  const pre = document.createElement('pre'), b = src.size ? await src.head(HEAD) : new Blob([]);
  pre.textContent = decode(await b.arrayBuffer(), src.size > b.size) || 'Il file è vuoto.';
  return { node: pre, note: src.size > b.size ? 'Solo l’inizio del file' : '' };
}

const kept = new Map(); // le ultime anteprime: riaprirle è immediato
export function load(src, width) {
  const had = kept.get(src.key);
  if (had) { kept.delete(src.key); kept.set(src.key, had); return had; }
  const kind = kindOf(src), p = kind === 'pdf' ? pdf(src, width) : kind === 'image' ? image(src) : text(src);
  kept.set(src.key, p);
  p.catch(() => kept.delete(src.key));
  if (kept.size > 24) {
    const [old, q] = kept.entries().next().value;
    kept.delete(old);
    q.then(({ node }) => { if (node.src) URL.revokeObjectURL(node.src); }, () => {});
  }
  return p;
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
