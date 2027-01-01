// Notifiche del browser. Condiviso tra pagina e service worker.
import { fmtDue, lastNudge, remindAt } from './model.js';

const base = { icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', lang: 'it' };

export const showPin = (reg, t) => reg.showNotification(t.title, {
  ...base, tag: `pin-${t.id}`, body: t.due ? `Scade ${fmtDue(t.due)}` : '',
  silent: true, requireInteraction: true, data: { id: t.id },
  actions: [{ action: 'done', title: 'Fatto' }, { action: 'unpin', title: 'Togli' }],
});
export const showReminder = (reg, t) => reg.showNotification(t.title, {
  ...base, tag: `rem-${t.id}`, body: t.due ? `Scadenza: ${fmtDue(t.due)}` : 'Promemoria',
  requireInteraction: true, renotify: true, vibrate: [200, 100, 200], data: { id: t.id },
  actions: [{ action: 'done', title: 'Fatto' }, { action: 'snooze', title: 'Tra 10 minuti' }],
});
export const showNudge = (reg, t) => reg.showNotification(t.title, {
  ...base, tag: `nudge-${t.id}`, body: t.due ? `Promemoria. Scade ${fmtDue(t.due)}` : 'Promemoria',
  requireInteraction: true, renotify: true, vibrate: [200, 100, 200], data: { id: t.id },
  actions: [{ action: 'done', title: 'Fatto' }, { action: 'later', title: 'Tra 10 minuti' }],
});
export async function close(reg, tag) {
  for (const n of await reg.getNotifications({ tag })) n.close();
}
export async function syncWeb(reg, t) {
  if (t.pinned && !t.done) await showPin(reg, t); else await close(reg, `pin-${t.id}`);
  if (!(lastNudge(t) > (t.nudge?.snooze ?? 0))) await close(reg, `nudge-${t.id}`);
  const at = remindAt(t);
  if (at == null || at > Date.now()) await close(reg, `rem-${t.id}`);
}
