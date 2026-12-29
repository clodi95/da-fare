// Immagini allegate: ridotte, senza metadati, salvate solo sul dispositivo.
import * as db from './db.js';

async function resize(bmp, max, quality) {
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/webp', quality));
  if (!blob) throw new Error('immagine non convertita');
  return blob;
}
export async function fromFile(file) {
  const bmp = await createImageBitmap(file);
  try {
    return { id: crypto.randomUUID(), full: await resize(bmp, 2600, 0.9), thumb: await resize(bmp, 360, 0.8) };
  } finally { bmp.close(); }
}

const thumbs = new Map(); // id -> Promise<url | null>
export const remember = (img) => thumbs.set(img.id, Promise.resolve(URL.createObjectURL(img.thumb)));
export function thumbUrl(id) {
  if (!thumbs.has(id)) thumbs.set(id, db.image(id).then((i) => i && URL.createObjectURL(i.thumb)));
  return thumbs.get(id);
}
