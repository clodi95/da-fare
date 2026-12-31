// Un colore per ogni relazione principale (folder.color, un numero). Le sottorelazioni usano quello della principale.
const HUES = [['Rosso', 2], ['Arancione', 26], ['Giallo', 46], ['Lime', 78], ['Verde', 135], ['Acqua', 168], ['Azzurro', 196], ['Blu', 218], ['Indaco', 243], ['Viola', 272], ['Fucsia', 305], ['Rosa', 338]];
const ORDER = [7, 1, 4, 10, 2, 9, 5, 0, 3, 11, 6, 8]; // i primi colori dati sono i più diversi tra loro
export const SIZE = HUES.length * 2; // la seconda metà è la versione tenue
export const nameOf = (c) => (c < SIZE ? HUES[c % HUES.length][0] + (c < HUES.length ? '' : ' tenue') : `Colore ${c + 1}`);
// Oltre la tavolozza si continua con tinte sempre nuove, così non si ripetono mai.
export const css = (c) => {
  const hue = c < SIZE ? HUES[c % HUES.length][1] : Math.round((c * 137.508) % 360 * 10) / 10, soft = c < SIZE ? c >= HUES.length : c % 2 === 1;
  return `hsl(${hue} ${soft ? 28 : 85}% var(${soft ? '--tone-soft' : '--tone'}))`;
};
const valid = (c) => Number.isInteger(c) && c >= 0 && c < 1e6;
export function free(used) {
  for (const base of [0, HUES.length]) for (const i of ORDER) if (!used.has(base + i)) return base + i;
  let c = SIZE;
  while (used.has(c)) c++;
  return c;
}
// Le relazioni a cui manca il colore, o che ne hanno uno già preso, con il loro colore nuovo.
export function missing(folders) {
  const used = new Set(), out = [];
  const tops = folders.filter((f) => !f.parent);
  const bad = tops.filter((f) => !valid(f.color) || used.has(f.color) || !used.add(f.color));
  for (const f of bad) { const color = free(used); used.add(color); out.push({ ...f, color }); }
  return out;
}
export function colorOf(folders, id) {
  let f = folders.find((x) => x.id === id);
  if (f?.parent) f = folders.find((x) => x.id === f.parent) ?? f;
  return f && valid(f.color) ? css(f.color) : null;
}
// Scegliere un colore già preso lo scambia con quello dell'altra relazione.
export function pick(folders, id, color) {
  const f = folders.find((x) => x.id === id), other = folders.find((x) => x.id !== id && !x.parent && x.color === color);
  return [{ ...f, color }, ...(other ? [{ ...other, color: f.color }] : [])];
}
