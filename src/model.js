// Logica pura, senza DOM: usata da app, service worker e test.
export const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;

export function newTodo({ title, due = null, pinned = false }, now = Date.now()) {
  return {
    id: crypto.randomUUID(),
    // Android vuole id interi a 32 bit: 2*nid = notifica fissa, 2*nid+1 = promemoria.
    nid: 1 + Math.floor(Math.random() * 1e9),
    title, due, pinned,
    done: false, doneAt: null, createdAt: now,
    snooze: null,     // promemoria rimandato a questa ora
    notified: null,   // (solo browser) ora dell'ultimo promemoria mostrato
  };
}

export const pinId = (t) => t.nid * 2;
export const remId = (t) => t.nid * 2 + 1;
// Promemoria a parte ("Inviami una notifica"): id negativi, uno per volta programmata. Il resto della divisione fa sì
// che la stessa volta abbia sempre lo stesso id; l'ultimo è per "Tra 10 minuti".
const SLOTS = 32;
const nudgeId = (t, k) => -(t.nid * 2 + k);
export const nudgeIds = (t) => Array.from({ length: SLOTS + 1 }, (_, k) => nudgeId(t, k));
/* t.nudge: { at, repeat: { n, unit } o null, snooze, notified }. Indipendente dalla scadenza.
   Le prossime volte, al massimo max: Android non ripete da solo "ogni 2 settimane", quindi si programmano in anticipo. */
export function nudgeTimes(t, now = Date.now(), max = 30) {
  const u = t.nudge, out = [];
  if (!u || t.done || t.proposed) return out;
  if (u.snooze > now) out.push({ id: nudgeId(t, SLOTS), at: u.snooze });
  if (!u.repeat) return u.at > now ? [...out, { id: nudgeId(t, 0), at: u.at }] : out;
  for (let k = 0; k < 20000 && out.length < Math.min(max, SLOTS - 2); k++) {
    const at = addTime(u.at, u.repeat.n * k, u.repeat.unit);
    if (at > now) out.push({ id: nudgeId(t, k % SLOTS), at });
  }
  return out;
}
export const nextNudge = (t, now = Date.now()) => nudgeTimes(t, now, 1).map((x) => x.at).sort((a, b) => a - b)[0] ?? null;
// (solo browser) L'ultima volta già arrivata.
export function lastNudge(t, now = Date.now()) {
  const u = t.nudge;
  if (!u || t.done || t.proposed) return null;
  let last = u.at <= now ? u.at : null;
  if (u.repeat) for (let k = 1; k < 20000; k++) { const at = addTime(u.at, u.repeat.n * k, u.repeat.unit); if (at > now) break; last = at; }
  return u.snooze <= now && u.snooze > (last ?? 0) ? u.snooze : last;
}
// Todo ricorrente fatto: un promemoria singolo resta alla stessa distanza dalla scadenza; uno che si ripete va avanti da solo.
function moveNudge(u, from, to, now) {
  if (!u) return {};
  const at = u.repeat ? u.at : addTime(u.at, Math.round((dayStart(to) - dayStart(from)) / DAY), 2);
  return { nudge: { ...u, at, snooze: null, notified: u.repeat ? u.notified ?? null : at <= now ? at : null } };
}

export const remindAt = (t) => (t.done ? null : t.snooze ?? t.due);

export function applyAction(t, action, now = Date.now()) {
  if (action === 'done' && t.repeat && t.due != null) {
    // Ricorrente: resta da fare, con la scadenza successiva. Il percorso ricorda le ultime 30 volte.
    const done = [...(t.steps ?? []), { id: crypto.randomUUID(), at: now, kind: 'done', text: t.title }];
    const extra = done.filter((s) => s.kind === 'done').slice(0, -30);
    const due = nextDue(t, now);
    return { ...t, ...moveNudge(t.nudge, t.due, due, now), due, snooze: null, notified: null, steps: done.filter((s) => !extra.includes(s)) };
  }
  if (action === 'done') return { ...t, done: true, doneAt: now, snooze: null };
  if (action === 'snooze') return { ...t, snooze: now + 10 * MIN };
  if (action === 'later' && t.nudge) return { ...t, nudge: { ...t.nudge, snooze: now + 10 * MIN } };
  if (action === 'unpin') return { ...t, pinned: false };
  return t;
}

// Percorso: inizio -> intermedi -> concluso. Inizio e fine vengono da createdAt e doneAt, qui gli intermedi:
// 'step' = tappa raggiunta, 'goal' = scopo cambiato (from = quello di prima;
// next = perché il precedente è stato raggiunto).
export function addStep(steps, kind, text, from = null, now = Date.now(), next = false) {
  text = text.trim();
  if (!text || (kind === 'goal' && text === from)) return steps;
  return [...steps, { id: crypto.randomUUID(), at: now, kind, text, ...(kind === 'goal' && { from }), ...(next && { next }) }];
}
export function lastStep(t) {
  // In un todo ricorrente contano solo le tappe dopo l'ultima volta.
  const now = (t.steps ?? []).slice((t.steps ?? []).findLastIndex((x) => x.kind === 'done') + 1);
  const s = now.findLast((x) => !x.next) ?? now.at(-1);
  if (!s) return null;
  const n = now.filter((x) => x.kind === 'step').length;
  const more = n > 1 ? ` · ${n} tappe` : '';
  return `Intermedio: ${s.kind === 'goal' ? 'scopo cambiato' : s.text}${more}`;
}

export const dayStart = (ms, plus = 0) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus).getTime();
};

// Le settimane intere, da lunedì, che contengono il mese.
export function monthGrid(year, month) {
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  return Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => new Date(year, month, 1 - lead + i).getTime());
}

export function groupTodos(todos, now = Date.now()) {
  const g = { proposed: [], late: [], today: [], tomorrow: [], later: [], none: [], done: [] };
  const t1 = dayStart(now, 1), t2 = dayStart(now, 2);
  for (const t of todos) {
    if (t.proposed) g.proposed.push(t);
    else if (t.done) g.done.push(t);
    else if (t.due == null) g.none.push(t);
    else if (t.due <= now) g.late.push(t);
    else if (t.due < t1) g.today.push(t);
    else if (t.due < t2) g.tomorrow.push(t);
    else g.later.push(t);
  }
  for (const k of ['late', 'today', 'tomorrow', 'later']) g[k].sort((a, b) => a.due - b.due);
  g.proposed.sort((a, b) => b.createdAt - a.createdAt);
  g.none.sort((a, b) => b.createdAt - a.createdAt);
  g.done.sort((a, b) => b.doneAt - a.doneAt);
  return g;
}

export const fmtTime = (ms) =>
  new Date(ms).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

export function fmtDue(ms, now = Date.now()) {
  const time = fmtTime(ms), s = dayStart(ms);
  if (s === dayStart(now)) return `oggi alle ${time}`;
  if (s === dayStart(now, 1)) return `domani alle ${time}`;
  if (s === dayStart(now, -1)) return `ieri alle ${time}`;
  const o = { weekday: 'short', day: 'numeric', month: 'short' };
  if (new Date(ms).getFullYear() !== new Date(now).getFullYear()) o.year = 'numeric';
  return `${new Date(ms).toLocaleDateString('it-IT', o)}, ${time}`;
}

export function fmtDistance(ms, now = Date.now()) {
  const a = Math.abs(ms - now);
  const n = (v, one, many) => `${v} ${v === 1 ? one : many}`;
  const s = a < MIN ? 'meno di un minuto'
    : a < HOUR ? n(Math.floor(a / MIN), 'minuto', 'minuti')
    : a < DAY ? n(Math.floor(a / HOUR), 'ora', 'ore')
    : n(Math.floor(a / DAY), 'giorno', 'giorni');
  return ms > now ? `tra ${s}` : `${s} fa`;
}

const p2 = (n) => String(n).padStart(2, '0');
export const toDateInput = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};
export const toTimeInput = (ms) => {
  const d = new Date(ms);
  return `${p2(d.getHours())}:${p2(d.getMinutes())}`;
};

// Data senza ora: 09:00. Ora senza data: la prossima volta che è quell'ora.
export function parseDue(date, time, now = Date.now()) {
  if (!date && !time) return null;
  if (date) return new Date(`${date}T${time || '09:00'}`).getTime();
  const today = new Date(`${toDateInput(now)}T${time}`).getTime();
  return today > now ? today : new Date(`${toDateInput(dayStart(now, 1))}T${time}`).getTime();
}

export const UNITS = [
  ['minuto', 'minuti'], ['ora', 'ore'], ['giorno', 'giorni'],
  ['settimana', 'settimane'], ['mese', 'mesi'], ['anno', 'anni'],
];
// "Tra n unità", al minuto intero successivo. Da giorni in su resta la stessa ora, anche con il cambio
// dell'ora legale; il 31 gennaio più un mese è l'ultimo giorno di febbraio.
export function dueIn(n, unit, now = Date.now()) {
  return addTime(Math.ceil(now / MIN) * MIN, n, unit);
}
export function addTime(ms, n, unit) {
  const d = new Date(ms);
  if (unit === 0) return d.getTime() + n * MIN;
  if (unit === 1) return d.getTime() + n * HOUR;
  if (unit <= 3) d.setDate(d.getDate() + n * (unit === 3 ? 7 : 1));
  else {
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + n * (unit === 5 ? 12 : 1));
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  }
  return d.getTime();
}

/* Ricorrenza: { n, unit, from }. Si conta sempre da "from", la prima scadenza: così il 31 resta il 31. */
export const fmtRepeat = ({ n, unit }) => `Ogni ${n === 1 ? UNITS[unit][0] : `${n} ${UNITS[unit][1]}`}`;
export function nextDue(t, now = Date.now()) {
  const after = Math.max(now, t.due), { n, unit, from } = t.repeat;
  for (let k = 1; k < 20000; k++) {
    const d = addTime(from ?? t.due, n * k, unit);
    if (d > after) return d;
  }
  return addTime(after, n, unit);
}
// Le volte dopo la prossima, per il calendario.
export function laterDues(t, to) {
  const out = [];
  if (!t.repeat || t.due == null || t.done) return out;
  for (let d = nextDue(t, t.due); d < to && out.length < 400; d = nextDue({ ...t, due: d }, d)) out.push(d);
  return out;
}
