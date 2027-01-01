// Parole chiave di un PDF. Si aggiunge un pezzo in fondo (aggiornamento incrementale): i byte di prima restano identici.
// Sta in un file a parte, caricato solo quando serve.
import { PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFString, decodePDFRawStream } from '@cantoo/pdf-lib';
const KEY = PDFName.of('Keywords'), META = PDFName.of('Metadata');
const has = (b, word) => { const w = new TextEncoder().encode(word); for (let i = b.indexOf(w[0]); i >= 0; i = b.indexOf(w[0], i + 1)) if (w.every((c, k) => b[i + k] === c)) return true; return false; };
// change(parole che ci sono, testo XMP o null) -> null se va già bene, altrimenti { list, xmp }
export async function write(b, change) {
  if (has(b, '/ByteRange')) return { code: 'signed' }; // una firma segnalerebbe la modifica
  let doc;
  try { doc = await PDFDocument.load(b, { forIncrementalUpdate: true, updateMetadata: false }); } catch (e) { return { code: /encrypted/i.test(e.message) ? 'locked' : 'odd' }; }
  if (doc.isEncrypted) return { code: 'locked' };
  const pages = doc.getPageCount(), info = doc.getInfoDict(), now = info.lookup(KEY), words = now instanceof PDFString || now instanceof PDFHexString ? now.decodeText() : '';
  const had = words.split(/[,;]/).map((t) => t.trim()).filter(Boolean), ref = doc.catalog.get(META), stream = ref instanceof PDFRef ? doc.context.lookup(ref) : null;
  const text = stream instanceof PDFRawStream ? new TextDecoder().decode(decodePDFRawStream(stream).decode()) : null, next = change(had, text);
  if (!next) return null;
  if (next.list.length) info.set(KEY, PDFHexString.fromText(next.list.join(', '))); else info.delete(KEY);
  if (next.xmp) doc.context.assign(ref, doc.context.stream(new TextEncoder().encode(next.xmp), { Type: 'Metadata', Subtype: 'XML' }));
  if (next.xmp) doc.context.snapshot.markRefForSave(ref);
  const last = doc.context.largestObjectNumber, mine = [doc.context.trailerInfo.Info, next.xmp && ref];
  if (!mine.some((r) => r?.objectNumber === last)) doc.context.nextRef(); // senza, la libreria dichiara un oggetto in meno e l'ultimo sparirebbe nei lettori più severi
  const out = await doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
  if (out.length <= b.length || !b.every((c, i) => c === out[i])) return { code: 'odd' };
  const again = await PDFDocument.load(out, { updateMetadata: false });
  return again.getPageCount() === pages ? out : { code: 'odd' };
}
