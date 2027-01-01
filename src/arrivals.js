// Notifiche delle altre app (solo Android): NotificationReader.java le mette da parte, qui diventano todo.
import { registerPlugin } from '@capacitor/core';
import { newTodo } from './model.js';
import { phonesOf } from './people.js';

export const reader = registerPlugin('Arrivals');

export function titleOf({ title, text, app }) {
  const first = (text ?? '').split('\n').find((l) => l.trim())?.trim() ?? '';
  const t = (title ?? '').trim();
  const s = (!t || t === app || first.startsWith(t) ? first || t : first ? `${t}: ${first}` : t).replace(/\s+/g, ' ') || `Notifica di ${app}`;
  return s.length > 200 ? `${s.slice(0, 199).trimEnd()}…` : s;
}
// L'id resta quello della notifica: così salvarla due volte non crea doppioni.
export const toTodo = (a) => ({
  ...newTodo({ title: titleOf(a) }), id: a.id, proposed: true,
  mail: { from: null, app: a.app, text: noticeText(a), link: null,
    // Per il tasto "Apri": ref è la notifica, anche se il todo poi si ripete con un altro id.
    ref: a.id, pkg: a.pkg, who: a.title ?? null, at: a.at, ...(a.place && { place: a.place }) },
});
export const sourceFrom = (m) => (m?.pkg ? { id: m.ref, pkg: m.pkg, app: m.app, title: m.who, text: m.text, at: m.at, place: m.place } : null);

const noticeText = (a) => [a.title, a.text].filter(Boolean).join('\n').slice(0, 4000);
/* Prima della 1.22 il todo ricordava solo il nome dell'app. known: notifiche ancora note, apps: [{ pkg, name }].
   La stessa notifica, se è una sola; altrimenti l'app con quel nome, se è una sola. */
export function guessSource(t, known, apps) {
  const m = t.mail, same = [...new Map(known.filter((a) => a.app === m.app && noticeText(a) === m.text).map((a) => [a.id, a])).values()];
  if (same.length === 1) return same[0];
  const own = apps.filter((a) => a.name === m.app);
  if (own.length !== 1) return null;
  const pkg = own[0].pkg, who = m.text?.includes('\n') ? m.text.split('\n')[0] : null;
  return { id: t.id, pkg, app: m.app, title: who, text: m.text, at: t.createdAt, ...(/^com\.whatsapp(\.w4b)?$/.test(pkg) && { place: { kind: 'wa' } }) };
}

const PLACES = ['mail', 'wa', 'sms', 'tel', 'cal'], MESSAGE = /^message:\/\/email\.faircode\.eu\/link\/#\d{1,18}$/;
export const cleanPlace = (p) => (!PLACES.includes(p?.kind) || (p.kind === 'mail' && !MESSAGE.test(p.link)) ? null
  : { kind: p.kind, ...(p.kind === 'mail' && { link: p.link }), ...(typeof p.tel === 'string' && { tel: p.tel.slice(0, 40) }) });

/* I modi di aprire l'origine di una notifica, dal più preciso. live: il collegamento vero c'è ancora; installed: l'app c'è.
   Ognuno: { label, short, args (per il plugin) | href }. */
export function waysTo(a, { live, installed, people }) {
  const out = [], place = cleanPlace(a.place), has = installed.has(a.pkg), base = place && { kind: place.kind, pkg: a.pkg, at: a.at };
  if (place?.kind === 'mail' && has) out.push({ label: 'Apri la mail in FairEmail', short: 'Apri la mail', args: { ...base, link: place.link } });
  if (live.has(a.id)) out.push({ label: `Apri in ${a.app}`, short: 'Apri', args: { id: a.id } });
  const tel = ['wa', 'sms', 'tel'].includes(place?.kind) ? place.tel ?? numberFor(a.title, people) : null;
  if (tel && (place.kind !== 'wa' || has)) {
    const [label, short] = { wa: [`Apri la chat in ${a.app}`, 'Apri la chat'], sms: ['Apri gli SMS con questo numero', 'Apri gli SMS'], tel: ['Apri il numero per richiamare', 'Richiama'] }[place.kind];
    out.push({ label, short, args: { ...base, tel } });
  }
  if (place?.kind === 'cal' && has) out.push({ label: 'Apri il giorno dell’avviso nel calendario', short: 'Apri il giorno', args: base });
  const url = linkIn(a.text);
  if (url) out.push({ label: `Apri il link (${url.host})`, short: 'Apri il link', href: url.href });
  if (has) out.push({ label: `Apri l’app ${a.app}`, short: 'Apri l’app', args: { pkg: a.pkg } });
  return out;
}
// Solo se è sicuro di chi è: un numero nel titolo, o una sola persona con quel nome e un solo numero.
export function numberFor(title, people) {
  const who = (title ?? '').replace(/\s*\(\d+[^)]*\)\s*:?$/, '').trim();
  if (/^\+?[\d\s()./-]{6,25}$/.test(who)) return who;
  const same = people.filter((p) => plain(p.name).trim() === plain(who)), phones = same.length === 1 ? phonesOf(same[0]) : [];
  return phones.length === 1 ? phones[0] : null;
}
export function linkIn(text) {
  const m = /https?:\/\/[^\s<>"“”]+/i.exec(text ?? '');
  try { return m && new URL(m[0].replace(/[.,;:!?)\]'’]+$/, '')); } catch { return null; }
}

/* Come si mostrano le notifiche: g1 e g2 raggruppano, s1 e s2 ordinano. '' = niente. Per la cronologia ordina HistoryStore.java, allo stesso modo. */
export const OUTCOMES = { arrivo: 'In arrivo', todo: 'Diventata todo', tolta: 'Tolta', scartata: 'Scartata da una regola', esclusa: 'App esclusa' };
export const GROUPS = { '': 'Non raggruppare', day: 'Giorno', app: 'App', title: 'Titolo o mittente', outcome: 'Esito' };
export const SORTS = { recent: 'Più recenti', old: 'Meno recenti', app: 'App', title: 'Titolo o mittente' };
export const viewOf = (v, first) => ({ g1: v?.g1 in GROUPS ? v.g1 : first.g1, g2: v?.g1 && v?.g2 in GROUPS && v.g2 !== v.g1 ? v.g2 : '', s1: v?.s1 in SORTS ? v.s1 : 'recent', s2: v?.s2 in SORTS && v.s2 !== v?.s1 ? v.s2 : '' });
export const groupsOf = (v) => [v.g1, v.g1 && v.g2].filter(Boolean);
export const sortsOf = (v) => [v.s1, v.s2].filter(Boolean);
export const dayOf = (at) => new Date(at).toLocaleDateString('sv');
export const groupKey = (k, a) => (k === 'day' ? dayOf(a.at) : k === 'app' ? a.pkg : k === 'title' ? plain(a.title) : a.outcome);
export function arrange(list, view) {
  const keys = [...groupsOf(view), ...sortsOf(view)], [r, o] = ['recent', 'old'].map((k) => keys.indexOf(k)), oldFirst = o >= 0 && (r < 0 || o < r);
  const text = (x, y) => (x < y ? -1 : x > y ? 1 : 0), name = (a) => plain(a.app);
  const by = {
    app: (a, b) => text(name(a), name(b)) || text(a.pkg, b.pkg), title: (a, b) => text(plain(a.title), plain(b.title)),
    day: (a, b) => text(dayOf(a.at), dayOf(b.at)) * (oldFirst ? 1 : -1), recent: (a, b) => b.at - a.at, old: (a, b) => a.at - b.at, outcome: () => 0,
  };
  return [...list].sort((a, b) => { for (const k of [...keys, 'recent']) { const c = by[k](a, b); if (c) return c; } return 0; });
}

/* Regole: { id, pkg (null = qualunque app), app, words, except (parole che annullano la regola), folder, hide (scarta la notifica invece di farne un todo) } */
const plain = (s) => (s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const wordsOf = (s) => (s ?? '').split(',').map((w) => w.trim()).filter(Boolean);
export function matches(rule, a) {
  if (rule.pkg && rule.pkg !== a.pkg) return false;
  const words = wordsOf(rule.words), text = plain(`${a.title ?? ''}\n${a.text ?? ''}`);
  if (wordsOf(rule.except).some((w) => text.includes(plain(w)))) return false;
  return words.length ? words.some((w) => text.includes(plain(w))) : !!rule.pkg;
}
// Una regola con parole vale più di una per tutta l'app; a parità, scartare vince.
const rank = (r) => (wordsOf(r.words).length ? 2 : 0) + (r.hide ? 1 : 0);
export const ruleFor = (rules, a) => rules.filter((r) => matches(r, a)).sort((x, y) => rank(y) - rank(x))[0];
export const ruleText = (r) => {
  const list = (s) => wordsOf(s).map((x) => `“${x}”`).join(' o '), w = list(r.words), no = list(r.except);
  return (w ? `Se contiene ${w}` : 'Tutte le notifiche') + (no ? `, tranne se contiene ${no}` : '');
};
const KEY = 'regole';
export const loadRules = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? []; } catch { return []; } };
export const saveRules = (r) => localStorage.setItem(KEY, JSON.stringify(r));
