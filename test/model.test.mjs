import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/model.js';
const now = new Date(2026, 11, 29, 15, 0).getTime();
const T = (o) => ({ ...M.newTodo({ title: 'x' }, now), ...o });

test('raggruppa per scadenza', () => {
  const at = (d, h) => new Date(2026, 11, d, h).getTime();
  const g = M.groupTodos([T({ due: at(29, 14) }), T({ due: at(29, 23) }), T({ due: at(30, 1) }), T({ due: at(31, 0) }), T({}), T({ proposed: true }), T({ done: true, due: at(29, 1) })], now);
  assert.deepEqual(Object.values(g).map((x) => x.length), [1, 1, 1, 1, 1, 1, 1]);
});
test('data senza ora, ora senza data', () => {
  assert.equal(M.parseDue('', '', now), null);
  assert.equal(M.parseDue('2027-01-02', '', now), new Date(2027, 0, 2, 9).getTime());
  assert.equal(M.parseDue('', '18:30', now), new Date(2026, 11, 29, 18, 30).getTime());
  assert.equal(M.parseDue('', '08:00', now), new Date(2026, 11, 30, 8).getTime());
});
test('azioni delle notifiche', () => {
  const t = T({ due: now, pinned: true });
  assert.equal(M.remindAt(M.applyAction(t, 'snooze', now)), now + 600e3);
  assert.equal(M.remindAt(M.applyAction(t, 'done', now)), null);
  assert.equal(M.applyAction(t, 'unpin').pinned, false);
  assert.equal(M.applyAction(t, 'tap'), t);
});
test('id Android entro 32 bit', () => {
  for (let i = 0; i < 1000; i++) assert.ok(M.remId(T({})) < 2 ** 31);
});
test('le scelte rapide sono sempre future', () => {
  for (let h = 0; h < 24 * 8; h++) for (const p of M.presets(now + h * 36e5)) assert.ok(p.due > now + h * 36e5);
});

import { fromShare, senderName } from '../src/mail.js';
test('email condivisa da FairEmail', () => {
  const t = fromShare({
    subject: 'Re: Fwd: Preventivo caldaia', from: 'anna@example.com',
    text: 'Da: Anna Bianchi <anna@example.com>\nA: io@example.com\nData: 29 dic 2026 18:00\nOggetto: Re: Fwd: Preventivo caldaia\n\nCiao,\nnota: serve risposta entro venerdì.\n\nhttps://link.fairemail.net/#123\n',
  });
  assert.equal(t.title, 'Preventivo caldaia');
  assert.equal(t.proposed, true);
  assert.deepEqual(t.mail, { from: 'Anna Bianchi <anna@example.com>', text: 'Ciao,\nnota: serve risposta entro venerdì.', link: 'https://link.fairemail.net/#123' });
  assert.equal(senderName(t.mail.from), 'Anna Bianchi');
});
test('testo condiviso da altre app', () => {
  const t = fromShare({ text: 'Nota: comprare viti\n\nseconda riga' });
  assert.equal(t.title, 'Nota: comprare viti');
  assert.equal(t.mail.link, null);
  assert.equal(fromShare({}).title, 'Email senza oggetto');
});

test('percorso: tappe e scopo cambiato', () => {
  let s = M.addStep([], 'step', ' Preventivo ricevuto ', null, now);
  assert.equal(M.lastStep({ steps: s }), 'Intermedio: Preventivo ricevuto');
  s = M.addStep(s, 'step', 'Scelta la ditta', null, now);
  s = M.addStep(s, 'goal', 'Cambiare caldaia', 'Riparare caldaia', now);
  assert.equal(M.lastStep({ steps: s }), 'Intermedio: scopo cambiato · 2 tappe');
  assert.equal(M.addStep(s, 'goal', 'Uguale', 'Uguale'), s);
  assert.equal(M.addStep(s, 'step', '  '), s);
  assert.equal(M.lastStep({}), null);
});
