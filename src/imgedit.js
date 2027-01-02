// Modificare un'immagine con l'app "Da fare Editor Immagini" (cartella img/): si apre sopra questa e, salvando, riporta qui il file.
import { Capacitor, registerPlugin } from '@capacitor/core';

const ImgEdit = registerPlugin('ImgEdit'); // ImgEditPlugin.java, dall'APK 1.29
export const APK = 'https://raw.githubusercontent.com/clodi95/da-fare/gh-pages/app/da-fare-immagini.apk';
export const available = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('ImgEdit');
export const installed = async () => (await ImgEdit.state()).installed;
const plain = (t) => (t === 'image/jpg' ? 'image/jpeg' : t ?? '');
export const sameType = (a, b) => plain(a) === plain(b);

// La risposta dell'editor, con il contenuto già letto: { id, uri, file | null }. Il file può avere un altro formato, anche PDF.
export async function opened(r) {
  if (!r.uri) return { id: r.id, uri: null, file: null };
  const type = plain(r.type) || 'image/jpeg', blob = await (await fetch(Capacitor.convertFileSrc(r.uri))).blob();
  return { id: r.id, uri: r.uri, file: new File([blob], r.name || 'Immagine.jpg', { type }) };
}
export const edit = async ({ id, uri, type, name, theme }) => opened(await ImgEdit.edit({ id, uri, type, name, ...(theme && { theme }) }));
