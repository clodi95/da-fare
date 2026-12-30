// Calendario del mese con i todo per giorno di scadenza.
import { monthGrid, dayStart } from './model.js';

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

export function renderCalendar(node, todos, { el, icon, row, refresh }) {
  const now = Date.now(), today = dayStart(now);
  const byDay = new Map();
  for (const t of todos) {
    if (t.due == null || t.proposed) continue;
    const k = dayStart(t.due);
    byDay.set(k, [...(byDay.get(k) ?? []), t]);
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
  for (const d of monthGrid(m.getFullYear(), m.getMonth())) {
    const list = byDay.get(d) ?? [], open = list.filter((t) => !t.done);
    const date = new Date(d);
    const label = `${date.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}${d === today ? ', oggi' : ''}${open.length ? `, ${open.length} da fare` : ''}`;
    const b = btn('cal-day', label, () => { day = month = d; }, d);
    if (date.getMonth() !== m.getMonth()) b.classList.add('out');
    if (d === today) b.classList.add('today');
    b.setAttribute('aria-pressed', d === day);
    b.append(el('span', '', date.getDate()));
    const dots = el('span', 'dots');
    for (const t of open.slice(0, 3)) dots.append(el('i', t.due <= now ? 'late' : ''));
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
  } else s.append(el('p', 'none', 'Nessuna scadenza in questo giorno.'));
  const undated = todos.filter((t) => t.due == null && !t.done && !t.proposed).length;
  if (undated) s.append(el('p', 'none', undated === 1 ? '1 todo non ha una scadenza e qui non compare.' : `${undated} todo non hanno una scadenza e qui non compaiono.`));
  node.replaceChildren(head, grid, s);
}
