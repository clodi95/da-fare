// Notifiche delle altre app (solo Android): NotificationReader.java le mette da parte, qui diventano todo.
import { registerPlugin } from '@capacitor/core';
import { newTodo } from './model.js';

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
  mail: { from: null, app: a.app, text: [a.title, a.text].filter(Boolean).join('\n').slice(0, 4000), link: null },
});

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
