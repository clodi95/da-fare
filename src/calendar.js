// Calendario del mese con i todo per giorno di scadenza.
import { monthGrid, dayStart, laterDues, fmtTime } from './model.js';

let day = dayStart(Date.now()), month = day; // giorno scelto; un giorno qualunque del mese mostrato
export const selectedDay = () => day;
export function goToday() { day = month = dayStart(Date.now()); }
function shift(by) {
  const d = new Date(month);
  month = new Date(d.getFullYear(), d.getMonth() + by, 1).getTime();
  const same = new Date(month).getMonth() === new Date().getMonth() && new Date(month).getFullYear() === new Date().getFullYear();
  day = same ? dayStart(Date.now()) : month;
}
const WEEK = [['L', 'lunedì'], ['M', 'martedì'], ['M', 'mercoledì'], ['G', 'giovedì'], ['V', 'venerdì'], ['S', 'sabato'], ['D', 'domenica']];

export function renderCalendar(node, todos, { el, icon, row, colorOf, refresh }) {
  const now = Date.now(), today = dayStart(now);
  const byDay = new Map();
  for (const t of todos) {
    if (t.due == null || t.proposed) continue;
    const k = dayStart(t.due);
    byDay.set(k, [...(byDay.get(k) ?? []), t]);
  }
  // I ricorrenti si vedono anche nelle volte successive.
  const cells = monthGrid(new Date(month).getFullYear(), new Date(month).getMonth());
  const later = new Map();
  for (const t of todos) {
    if (t.proposed) continue;
    for (const d of laterDues(t, cells.at(-1) + 25 * 36e5)) if (d >= cells[0]) later.set(dayStart(d), [...(later.get(dayStart(d)) ?? []), { t, d }]);
  }
  const btn = (cls, label, act, focus) => {
    const b = el('button', cls);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.dataset.focus = focus;
    b.onclick = () => { act(); refresh(); node.querySelector(`[data-focus="${focus}"]`)?.focus({ preventScroll: true }); };
    return b;
  };
  const m = new Date(month);
  const head = el('div', 'cal-head');
  const prev = btn('round', 'Mese precedente', () => shift(-1), 'prev'), next = btn('round', 'Mese successivo', () => shift(1), 'next');
  prev.append(icon('left'));
  next.append(icon('right'));
  const now_ = btn('chip', 'Vai a oggi', goToday, 'today');
  now_.textContent = 'Oggi';
  head.append(el('h2', '', m.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })), now_, prev, next);

  const grid = el('div', 'cal-grid');
  for (const [short, long] of WEEK) {
    const h = el('span', 'cal-wd', short);
    h.title = long;
    h.setAttribute('aria-hidden', 'true');
    grid.append(h);
  }
  for (const d of cells) {
    const list = byDay.get(d) ?? [], open = list.filter((t) => !t.done);
    const date = new Date(d);
    const label = `${date.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}${d === today ? ', oggi' : ''}${open.length ? `, ${open.length} da fare` : ''}${later.has(d) ? `, ${later.get(d).length} ricorrenti` : ''}`;
    const b = btn('cal-day', label, () => { day = month = d; }, d);
    if (date.getMonth() !== m.getMonth()) b.classList.add('out');
    if (d === today) b.classList.add('today');
    b.setAttribute('aria-pressed', d === day);
    b.append(el('span', '', date.getDate()));
    const dots = el('span', 'dots');
    if (open.some((t) => t.due <= now)) b.classList.add('late');
    const dot = (t, cls = '') => { const i = el('i', cls), c = colorOf(t.folder); if (c) i.style.setProperty('--c', c); dots.append(i); };
    // Prima un punto per ogni relazione, poi gli altri todo.
    const seen = new Set(), first = open.filter((t) => { const c = colorOf(t.folder); return !seen.has(c) && seen.add(c); });
    for (const t of [...first, ...open.filter((t) => !first.includes(t))].slice(0, 4)) dot(t);
    for (const { t } of (later.get(d) ?? []).slice(0, 4 - Math.min(4, open.length))) dot(t, 'again');
    if (!open.length && list.length) dots.append(el('i', 'was'));
    b.append(dots);
    grid.append(b);
  }

  const s = el('section', 'cal-list');
  const long = new Date(day).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  s.append(el('h2', '', day === today ? `Oggi, ${long}` : long));
  const list = (byDay.get(day) ?? []).sort((a, b) => a.done - b.done || a.due - b.due);
  if (list.length) {
    const ul = el('ul');
    ul.append(...list.map(row));
    s.append(ul);
  } else if (!later.has(day)) s.append(el('p', 'none', 'Nessuna scadenza in questo giorno.'));
  if (later.has(day)) s.append(el('p', 'none', `Si ripete: ${later.get(day).map(({ t, d }) => `${t.title} (${fmtTime(d)})`).join(', ')}.`));
  const undated = todos.filter((t) => t.due == null && !t.done && !t.proposed).length;
  if (undated) s.append(el('p', 'none', undated === 1 ? '1 todo non ha una scadenza e qui non compare.' : `${undated} todo non hanno una scadenza e qui non compaiono.`));
  node.replaceChildren(head, grid, s);
}
