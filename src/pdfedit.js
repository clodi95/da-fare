// Modificare un PDF con l'app "Da fare PDF" (cartella pdf/): si apre sopra questa e, salvando, riporta qui il file.
import { Capacitor, registerPlugin } from '@capacitor/core';

const PdfEdit = registerPlugin('PdfEdit'); // PdfEditPlugin.java, dall'APK 1.26
export const APK = 'https://raw.githubusercontent.com/clodi95/da-fare/gh-pages/app/da-fare-pdf.apk';
export const isPdf = ({ name = '', type = '' }) => type === 'application/pdf' || /\.pdf$/i.test(name);
export const available = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('PdfEdit');
export const about = () => PdfEdit.state(); // { installed, code?, version? }: gli ultimi due dall'APK 1.27
export const installed = async () => (await PdfEdit.state()).installed;

const read = async (uri, name) => new File([await (await fetch(Capacitor.convertFileSrc(uri))).blob()], name, { type: 'application/pdf' });
// La risposta dell'editor, con i contenuti già letti: { id, uri, file | null, extracted: [File] }.
export async function opened(r, name = 'Documento.pdf') {
  const extracted = [];
  for (const x of r.extracted ?? []) extracted.push(await read(x.uri, x.name));
  return { id: r.id, uri: r.uri ?? null, file: r.uri ? await read(r.uri, name) : null, extracted };
}
// uri: il file, sul telefono o già nella cache. id torna com'è: serve se Android chiude questa app mentre si modifica.
export const edit = async ({ id, uri, name, theme }) => opened(await PdfEdit.edit({ id, uri, name, ...(theme && { theme }) }), name);
