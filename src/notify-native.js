// Notifiche Android: le consegna il sistema, anche ad app chiusa e senza rete.
import { LocalNotifications as LN } from '@capacitor/local-notifications';
import { Preferences } from '@capacitor/preferences';
import { fmtDue, nudgeIds, nudgeTimes, pinId, remId, remindAt } from './model.js';

const pinPayload = (t) => ({
  id: pinId(t), title: t.title, body: t.due ? `Scade ${fmtDue(t.due)}` : 'Da fare',
  channelId: 'fissati', actionTypeId: 'pin', ongoing: true, autoCancel: false,
  isExactNotification: false, group: 'fissati', extra: { id: t.id },
});
const remPayload = (t) => ({
  id: remId(t), title: t.title, body: t.due ? `Scadenza: ${fmtDue(t.due)}` : 'Promemoria',
  largeBody: t.title, channelId: 'scadenze', actionTypeId: 'rem', autoCancel: true,
  schedule: { at: new Date(remindAt(t)), allowWhileIdle: true }, extra: { id: t.id },
});

const nudgePayloads = (t, max) => nudgeTimes(t, Date.now(), max).map(({ id, at }) => ({
  id, title: t.title, body: t.due ? `Promemoria. Scade ${fmtDue(t.due, at)}` : 'Promemoria',
  largeBody: t.title, channelId: 'promemoria', actionTypeId: 'nudge', autoCancel: true,
  schedule: { at: new Date(at), allowWhileIdle: true }, extra: { id: t.id },
}));
// Android accetta 500 sveglie per app: con tanti promemoria ripetuti se ne programmano meno per ciascuno.
const nudgeMax = (todos) => Math.max(2, Math.min(30, Math.floor(300 / Math.max(1, todos.filter((t) => t.nudge?.repeat && !t.done).length))));

export async function init(onAction) {
  await LN.createChannel({ id: 'scadenze', name: 'Scadenze', description: 'Avviso quando un todo scade', importance: 4, visibility: 1, vibration: true });
  await LN.createChannel({ id: 'promemoria', name: 'Promemoria', description: 'Le notifiche chieste con "Inviami una notifica"', importance: 4, visibility: 1, vibration: true });
  await LN.createChannel({ id: 'fissati', name: 'Todo fissati', description: 'Todo sempre visibili tra le notifiche, senza suono', importance: 2, visibility: 1 });
  await LN.registerActionTypes({ types: [
    { id: 'pin', actions: [{ id: 'done', title: 'Fatto' }, { id: 'unpin', title: 'Togli' }] },
    { id: 'rem', actions: [{ id: 'done', title: 'Fatto' }, { id: 'snooze', title: 'Tra 10 minuti' }] },
    { id: 'nudge', actions: [{ id: 'done', title: 'Fatto' }, { id: 'later', title: 'Tra 10 minuti' }] },
  ] });
  await LN.addListener('localNotificationActionPerformed', (e) =>
    onAction(e.notification?.extra?.id, e.actionId));
}

export const state = async () => (await LN.checkPermissions()).display;
export const ask = async () => (await LN.requestPermissions()).display;

// BootReceiver.java rilegge questa lista per rimettere i todo fissati dopo un riavvio.
const savePins = (todos) => Preferences.set({
  key: 'pins', value: JSON.stringify(todos.filter((t) => t.pinned && !t.done).map(pinPayload)),
});

export async function sync(t, todos) {
  await savePins(todos);
  if (t.pinned && !t.done) await LN.schedule({ notifications: [pinPayload(t)] });
  else await LN.removeDeliveredNotificationsById({ ids: [pinId(t)] });
  const at = remindAt(t);
  if (at != null && at > Date.now()) {
    // Un ricorrente appena fatto può avere ancora in vista l'avviso di prima.
    await LN.removeDeliveredNotificationsById({ ids: [remId(t)] });
    await LN.schedule({ notifications: [remPayload(t)] });
  }
  else {
    await LN.cancel({ notifications: [{ id: remId(t) }] });
    if (at == null) await LN.removeDeliveredNotificationsById({ ids: [remId(t)] });
  }
  // Si riparte da capo: il promemoria può essere cambiato o tolto.
  await LN.cancel({ notifications: nudgeIds(t).map((id) => ({ id })) });
  const nudges = nudgePayloads(t, nudgeMax(todos));
  if (nudges.length) await LN.schedule({ notifications: nudges });
}

// Email condivise con l'app: ShareActivity.java le lascia qui, una per chiave.
export async function inbox() {
  const { keys } = await Preferences.keys();
  return Promise.all(keys.filter((k) => k.startsWith('inbox-')).map(async (key) => ({
    id: key.slice(6), data: JSON.parse((await Preferences.get({ key })).value), done: () => Preferences.remove({ key }),
  })));
}

// All'avvio e al ritorno in primo piano: riallinea il sistema ai dati.
export async function reconcile(todos) {
  await savePins(todos);
  const shown = new Set((await LN.getDeliveredNotifications()).notifications.map((n) => n.id));
  const now = Date.now();
  const list = todos.filter((t) => t.pinned && !t.done && !shown.has(pinId(t))).map(pinPayload)
    .concat(todos.filter((t) => remindAt(t) > now).map(remPayload), todos.flatMap((t) => nudgePayloads(t, nudgeMax(todos))));
  if (list.length) await LN.schedule({ notifications: list });
}
