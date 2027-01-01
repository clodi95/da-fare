// Rinomina in massa: dalle regole ai nomi nuovi, senza doppioni e nell'ordine in cui si possono applicare.
import { cleanName } from './files.js';

const cut = (name) => { const i = name.lastIndexOf('.'), at = i > 0 && name.length - i <= 12 ? i : name.length; return [name.slice(0, at), name.slice(at)]; };
const low = (s) => s.normalize('NFC').toLowerCase(); // sul telefono maiuscole e minuscole sono lo stesso nome
const day = (ms) => { const d = new Date(ms); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// rule: { mode: replace|add|number|date|case, find, to, before, after, base, start, order, letters }. Il tipo del file non cambia mai.
function stemOf(stem, rule, n, count, time) {
  switch (rule.mode) {
    case 'replace': return rule.find ? stem.replace(new RegExp(escape(rule.find), 'giu'), () => rule.to) : stem;
    case 'add': return rule.before + stem + rule.after;
    case 'number': return `${rule.base.trim()} ${String(rule.start + n).padStart(String(rule.start + count - 1).length, '0')}`.trim();
    case 'date': return time && !stem.startsWith(day(time)) ? `${day(time)} ${stem}` : stem;
    case 'case': return rule.letters === 'upper' ? stem.toLocaleUpperCase('it') : rule.letters === 'title' ? stem.toLocaleLowerCase('it').replace(/(^|[\s_\-(])(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase('it')) : stem.toLocaleLowerCase('it');
    default: return stem;
  }
}
const byName = (a, b) => a.name.localeCompare(b.name, 'it', { numeric: true, sensitivity: 'base' });
// items: { key, dir, name, time (ms) }. taken(dir): i nomi già presenti nella cartella. Risponde { item, name }, nell'ordine usato per i numeri.
export function plan(items, rule, taken = () => [], max = 200) {
  const list = rule.mode !== 'number' || !rule.order ? [...items] : items.toSorted(rule.order === 'time' ? (a, b) => (a.time ?? 0) - (b.time ?? 0) || byName(a, b) : byName);
  const out = list.map((item, n) => {
    const [stem, ext] = cut(item.name), s = stemOf(stem, rule, n, list.length, item.time);
    return { item, name: s === stem || !s.trim() ? item.name : cleanName(s.trim() + ext, max) };
  });
  const used = new Map();
  for (const { item } of out) if (!used.has(item.dir)) used.set(item.dir, new Set([...taken(item.dir)].map(low)));
  for (const { item } of out) used.get(item.dir).delete(low(item.name));
  for (const { item, name } of out) if (name === item.name) used.get(item.dir).add(low(name));
  for (const o of out) {
    if (o.name === o.item.name) continue;
    const u = used.get(o.item.dir), [stem, ext] = cut(o.name);
    for (let k = 2; u.has(low(o.name)); k++) o.name = `${stem} (${k})${ext}`;
    u.add(low(o.name));
  }
  return out;
}
// Passi da fare uno alla volta: un nome si prende solo quando chi lo aveva l'ha lasciato. Negli scambi (a -> b, b -> a) uno passa da un nome provvisorio.
export function steps(pairs) {
  const id = (dir, name) => `${dir}\n${low(name)}`, out = [];
  let left = pairs.filter((p) => p.name !== p.item.name).map(({ item, name }) => ({ key: item.key, dir: item.dir, now: item.name, to: name }));
  const held = new Map(left.map((p) => [id(p.dir, p.now), p.key]));
  while (left.length) {
    const wait = [];
    for (const p of left) {
      const owner = held.get(id(p.dir, p.to));
      if (owner !== undefined && owner !== p.key) { wait.push(p); continue; }
      held.delete(id(p.dir, p.now));
      out.push({ key: p.key, to: p.to });
    }
    if (wait.length === left.length) {
      const p = wait[0], [stem, ext] = cut(p.now);
      held.delete(id(p.dir, p.now));
      p.now = `${stem} provvisorio-${Math.random().toString(36).slice(2, 7)}${ext}`;
      out.push({ key: p.key, to: p.now, temp: true });
    }
    left = wait;
  }
  return out;
}
