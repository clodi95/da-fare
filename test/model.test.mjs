import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/model.js';
import { serverUrl } from '../src/seafile.js';
import * as C from '../src/colors.js';
import * as D from '../src/device.js';
import * as Q from '../src/search.js';
import { decode, kindOf } from '../src/peek.js';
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
test('rotelle: tra n unità', () => {
  const d = (...a) => new Date(...a).getTime();
  assert.equal(M.dueIn(5, 0, now + 1), d(2026, 11, 29, 15, 6));
  assert.equal(M.dueIn(10, 1, now), d(2026, 11, 30, 1));
  assert.equal(M.dueIn(3, 2, now), d(2027, 0, 1, 15));
  assert.equal(M.dueIn(2, 3, now), d(2027, 0, 12, 15));
  assert.equal(M.dueIn(1, 4, d(2027, 0, 31, 9)), d(2027, 1, 28, 9));
  assert.equal(M.dueIn(1, 5, d(2028, 1, 29, 9)), d(2029, 1, 28, 9));
  assert.equal(M.dueIn(12, 4, now), M.dueIn(1, 5, now));
  assert.equal(M.dueIn(1, 2, d(2027, 2, 27, 9)), d(2027, 2, 28, 9)); // ora legale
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

import * as F from '../src/folders.js';
test('dossier e subdossier', () => {
  const fs = [{ id: 'l', name: 'Lavoro', parent: null }, { id: 'k', name: 'Caldaia', parent: 'c' }, { id: 'c', name: 'casa', parent: null }];
  assert.deepEqual(F.tree(fs).map((f) => f.id), ['c', 'k', 'l']);
  assert.equal(F.pathOf(fs, 'k'), 'casa › Caldaia');
  assert.equal(F.pathOf(fs, 'sparito'), '');
  const ts = [{ folder: 'c' }, { folder: 'k' }, { folder: 'l' }, {}];
  assert.deepEqual([null, 'c', 'k', 'l'].map((id) => F.inFolder(ts, fs, id).length), [4, 2, 1, 1]);
  assert.ok(F.same(fs, 'CASA', null));
  assert.ok(!F.same(fs, 'Caldaia', null));
});

import { pack, unpack } from '../src/backup.js';
test('mese a settimane intere, da lunedì', () => {
  const g = M.monthGrid(2027, 2); // marzo 2027, con il cambio dell'ora
  assert.equal(g.length % 7, 0);
  assert.equal(new Date(g[0]).getDay(), 1);
  assert.equal(g.filter((d) => new Date(d).getMonth() === 2).length, 31);
  assert.ok(g.every((d) => new Date(d).getHours() === 0));
  assert.equal(M.monthGrid(2027, 1).length, 28);
});
const json = (o) => new Blob([typeof o === 'string' ? o : JSON.stringify(o)]);
test('copia dei dati: andata e ritorno, e file non fidati', async () => {
  const img = { id: 'i', full: new Blob(['grande'], { type: 'image/webp' }), thumb: new Blob(['p'], { type: 'image/webp' }) };
  const t = T({ due: now, repeat: { n: 2, unit: 3, from: now }, images: ['i'], folder: 's', steps: M.addStep(M.addStep([], 'step', 'a', null, now), 'goal', 'b', 'a', now, true) });
  const who = { id: 'w', name: 'Anna', phones: ['079 1'], emails: [], note: '' };
  const fs = [{ id: 'f', name: 'Casa', parent: null, person: 'w' }, { id: 's', name: 'Tetto', parent: 'f', dirs: [{ id: 'd1', name: 'Contratti', parent: null }, { id: 'd2', name: '2026', parent: 'd1' }], person: null }];
  const meta = { id: 'x', name: 'Città.pdf', type: 'application/pdf', size: 5, addedAt: now, todo: t.id, title: 'a', folder: 's', dir: 'd2' };
  const copy = pack([t], fs, [img], [{ ...meta, blob: new Blob([new Uint8Array([0, 255, 10, 13, 128])], { type: 'application/pdf' }) }], [who]);
  const back = await unpack(copy);
  assert.deepEqual([back.todos, back.folders, back.people], [[t], fs, [who]]);
  assert.equal(await back.images[0].full.text(), 'grande');
  const { blob, ...m } = back.files[0];
  assert.deepEqual(m, meta);
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [0, 255, 10, 13, 128]);
  await assert.rejects(unpack(copy.slice(0, copy.size - 1)), /incompleta/);
  await assert.rejects(unpack(json({})), /non è una copia/);
  await assert.rejects(unpack(json('non json')), /non è una copia/);
  await assert.rejects(unpack(json('da-fare 3 2\n{}')), /più nuova/);
  // formato 1, di chi ha salvato la copia con la 1.6 o la 1.7
  const old = await unpack(json({ app: 'da-fare', format: 1, todos: [t], folders: fs, images: [{ id: 'i', full: 'data:image/webp;base64,YWI=', thumb: 'data:image/webp;base64,YQ==' }] }));
  assert.deepEqual([old.todos, old.files, await old.images[0].full.text()], [[t], [], 'ab']);
  const bad = await unpack(json({ app: 'da-fare', format: 1, folders: [{ id: 'x', name: 'X', parent: 'boh' }], images: [{ id: 'j', full: 'javascript:1', thumb: '' }],
    todos: [null, { id: 'a' }, { id: 'b', title: 'ok', nid: 'x', folder: 'boh', images: ['j'], mail: { link: 'javascript:alert(1)', text: 3 } }] }));
  assert.equal(bad.todos.length, 1);
  assert.equal(bad.todos[0].mail.link, null);
  assert.deepEqual([bad.todos[0].images, bad.todos[0].folder, bad.folders[0].parent, bad.images], [[], null, null, []]);
  assert.ok(Number.isInteger(bad.todos[0].nid));
});
import { cleanName, ext, fmtSize } from '../src/files.js';
test('file: nomi, dimensioni e dossier', () => {
  assert.equal(cleanName('../../etc/pass:wd.PDF'), '_.._etc_pass_wd.PDF');
  assert.equal(cleanName('a\u202efdp.exe'), 'afdp.exe');
  assert.equal(cleanName(''), 'file');
  assert.equal(cleanName('è'.repeat(200) + '.pdf').length, 64);
  assert.deepEqual([ext('a.pdf'), ext('senza'), fmtSize(10), fmtSize(2048), fmtSize(1.5 * 2 ** 20)], ['PDF', 'FILE', '10 byte', '2 KB', '1,5 MB']);
  const fs = [{ id: 'f', parent: null }, { id: 's', parent: 'f' }], t = T({ folder: 's' });
  const files = [{ id: 1, todo: t.id, folder: null }, { id: 2, todo: 'eliminato', folder: 'f' }, { id: 3, todo: null }];
  const ids = (id) => F.filesIn(files.map((x) => ({ ...x, addedAt: 0 })), [t], fs, id).map((x) => x.id);
  assert.deepEqual([ids('f'), ids('s'), ids(F.NONE)], [[1, 2], [1], [3]]);
});

test('cartelle dei file', () => {
  const dirs = [{ id: 'a', name: 'Contratti', parent: null }, { id: 'b', name: 'anno 10', parent: 'a' }, { id: 'c', name: 'anno 9', parent: 'a' }, { id: 'e', name: 'Bollette', parent: null }], fs = [{ id: 'f', parent: null, dirs }];
  assert.deepEqual(F.dirTree(dirs).map((d) => [d.id, d.level]), [['e', 0], ['a', 0], ['c', 1], ['b', 1]]);
  assert.deepEqual([F.dirPath(dirs, 'b'), F.dirPath(dirs, null), [...F.dirsUnder(dirs, 'a')]], [['Contratti', 'anno 10'], [], ['a', 'b', 'c']]);
  assert.deepEqual([{ folder: 'f', dir: 'b' }, { folder: 'f', dir: 'via' }, { folder: null, dir: 'b' }, { folder: 'f' }].map((f) => F.dirOf(f, fs, [])), ['b', null, null, null]);
  // dati rovinati: cicli, genitori che non ci sono, nomi vuoti
  assert.deepEqual(F.cleanDirs([{ id: 'x', name: 'X', parent: 'y' }, { id: 'y', name: 'Y', parent: 'x' }, { id: 'z', name: 'Z', parent: 'boh' }, { id: 'v', name: ' ' }, null, { id: 3, name: 'n' }]).map((d) => [d.id, d.parent]), [['x', null], ['y', 'x'], ['z', null]]);
  assert.deepEqual(F.cleanDirs('no'), []);
});

import * as N from '../src/arrivals.js';
test('regole: eccezioni', () => {
  const a = { pkg: 'p', title: 'Negozio', text: 'Tutto è scontato' }, all = { pkg: 'p', words: '', hide: true };
  assert.ok(N.matches(all, a));
  assert.ok(!N.matches({ ...all, except: 'saldi, E SCONTATO' }, a));
  assert.ok(N.matches({ ...all, except: 'saldi' }, a));
  assert.ok(!N.matches({ pkg: null, words: 'negozio', except: 'scontato' }, a));
  assert.ok(!N.matches({ pkg: null, words: '', except: 'saldi' }, a)); // senza app né parole non vale per tutto
  assert.equal(N.ruleText({ words: 'a', except: 'b, c' }), 'Se contiene “a”, tranne se contiene “b” o “c”');
});
test('notifiche: titolo e regole', () => {
  const a = { id: '1', pkg: 'p', app: 'Posta', title: 'Banca', text: 'Fattura è pronta\nciao' };
  assert.equal(N.titleOf(a), 'Banca: Fattura è pronta');
  assert.equal(N.titleOf({ ...a, title: 'Posta' }), 'Fattura è pronta');
  assert.equal(N.titleOf({ app: 'Posta' }), 'Notifica di Posta');
  assert.equal(N.titleOf({ app: 'Posta', title: 'x'.repeat(400) }).length, 200);
  assert.equal(N.toTodo(a).mail.text, 'Banca\nFattura è pronta\nciao');
  assert.ok(N.matches({ pkg: null, words: 'E PRONTA' }, a));
  assert.ok(N.matches({ pkg: 'p', words: '' }, a));
  assert.ok(N.matches({ pkg: 'p', words: 'altro, banca' }, a));
  assert.ok(!N.matches({ pkg: 'q', words: 'banca' }, a));
  assert.ok(!N.matches({ pkg: null, words: ' , ' }, a));
});

test('ricorrenti', () => {
  const at = (s) => new Date(s).getTime();
  const t = (due, n, unit) => T({ due: at(due), repeat: { n, unit, from: at(due) } });
  const next = (x, now) => new Date(M.nextDue(x, at(now))).toString();
  assert.equal(next(t('2027-01-31T09:00', 1, 4), '2027-01-31T10:00'), new Date('2027-02-28T09:00').toString());
  const feb = { ...t('2027-01-31T09:00', 1, 4), due: at('2027-02-28T09:00') };
  assert.equal(next(feb, '2027-02-28T10:00'), new Date('2027-03-31T09:00').toString());
  assert.equal(next(t('2027-03-27T09:00', 1, 2), '2027-03-27T10:00'), new Date('2027-03-28T09:00').toString()); // ora legale
  assert.equal(next(t('2027-01-05T09:00', 1, 3), '2027-01-01T09:00'), new Date('2027-01-12T09:00').toString()); // fatto in anticipo
  assert.equal(next(t('2027-01-01T09:00', 2, 3), '2027-02-20T09:00'), new Date('2027-02-26T09:00').toString()); // in ritardo
  const d = M.applyAction({ ...t('2027-01-01T09:00', 1, 2), snooze: 5, steps: [] }, 'done', at('2027-01-01T12:00'));
  assert.deepEqual([d.done, d.snooze, d.due, d.steps.length], [false, null, at('2027-01-02T09:00'), 1]);
  assert.equal(M.lastStep(d), null);
  assert.deepEqual([M.fmtRepeat({ n: 1, unit: 3 }), M.fmtRepeat({ n: 3, unit: 4 })], ['Ogni settimana', 'Ogni 3 mesi']);
  assert.equal(M.laterDues(t('2027-01-01T09:00', 1, 2), at('2027-01-10T00:00')).length, 8);
});
import * as P from '../src/people.js';
test('rubrica: unione e vCard', () => {
  const anna = { id: '1', name: 'Anna Bianchi', phones: ['079 123 45 67'], emails: [], note: 'x' };
  assert.deepEqual(P.merge([anna], [{ name: 'Anna Bianchi', phones: ['+41791234567'] }]), []);
  assert.deepEqual(P.merge([anna], [{ name: 'Anna B', phones: ['+41791234567', '091 1'], emails: ['A@b.ch'] }])[0], { ...anna, phones: ['079 123 45 67', '091 1'], emails: ['A@b.ch'] });
  assert.notEqual(P.merge([anna], [{ name: 'Carlo Bianco', phones: ['079 123 45 67'] }])[0].id, '1'); // numero di famiglia
  assert.equal(P.merge([], [{ name: 'Marco', phones: ['1'] }, { name: 'Marco', phones: ['2'] }]).length, 2);
  const [a, b, c] = P.parseVcards('BEGIN:VCARD\nVERSION:2.1\nFN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Nic=C3=\n=B2 Rossi\nTEL;CELL:1\nEND:VCARD\nBEGIN:VCARD\nVERSION:4.0\nN:Verdi\\, jr;Ugo;;;\nTEL;VALUE=uri:tel:+41 1\nEMAIL:u@x.\n ch\nPHOTO:data:xx\nEND:VCARD\nBEGIN:VCARD\nORG:Ditta;Uff\nTEL:3\nEND:VCARD');
  assert.deepEqual([a.name, b.name, b.phones, b.emails, c.name], ['Nicò Rossi', 'Ugo Verdi, jr', ['+41 1'], ['u@x.ch'], 'Ditta']);
  // immagini: dal file, e il legame con il contatto del telefono
  const pics = P.parseVcards('BEGIN:VCARD\nFN:A\nPHOTO;ENCODING=BASE64;JPEG:AAEC\n AwQF\nTEL:1\nEND:VCARD\nBEGIN:VCARD\nFN:B\nPHOTO;TYPE=JPEG;ENCODING=b:AAEC\nEND:VCARD\nBEGIN:VCARD\nFN:C\nPHOTO:data:image/png;base64,AAEC\nEND:VCARD\nBEGIN:VCARD\nFN:D\nPHOTO;VALUE=URI:https://x.ch/a.jpg\nEND:VCARD');
  assert.deepEqual(pics.map((p) => p.photo), ['AAECAwQF', 'AAEC', 'AAEC', undefined]);
  assert.equal(P.merge([anna], [{ name: anna.name, photo: 'AAEC' }])[0].photo, 'AAEC');
  assert.deepEqual([P.merge([{ ...anna, own: true }], [{ name: anna.name, photo: 'AAEC' }]), P.merge([{ ...anna, img: {} }], [{ name: anna.name, photo: 'AAEC' }])], [[], []]); // quella scelta a mano resta
  assert.deepEqual(P.merge([anna], [{ name: anna.name, key: 'k' }])[0].tel, { key: 'k' });
  assert.equal(P.find([anna], 'BIAN').length + P.find([anna], '1234').length, 2);
});
test('indirizzo del server Seafile', () => {
  for (const [a, b] of [[' cloud.example.com ', 'https://cloud.example.com'], ['http://192.168.1.5:8000/', 'http://192.168.1.5:8000'], ['https://example.com/seafile/library/ab-1/Casa/', 'https://example.com/seafile'], ['https://example.com/accounts/login/?next=/', 'https://example.com'], ['ftp://x', null], ['https://a:b@x.ch', null], ['', null], ['https://', null]]) assert.equal(serverUrl(a), b, a);
});
test('ricerca nei file', () => {
  const lib = Q.build('l', 'Lib', [
    { p: '/', n: ['Città', 'Fattura.pdf', 'rifattura.PDF', 'a\nb'], s: [-1, 10, 2000, 1], m: [5, 100, 200, 1], d: {} },
    { p: '/Città/', n: ['nota fattura 2025.docx', 'foto (1).jpg', 'archivio.tar.gz'], s: [30, 40, 50], m: [300, 400, 500], d: {} }]);
  const other = Q.build('m', 'Altra', [{ p: '/', n: ['Fattura luce.txt'], s: [1], m: [50], d: {} }, { p: '/vuota/', n: [], s: [], m: [], d: {} }]), empty = Q.build('n', 'Vuota', []);
  const find = (t, f, n) => Q.search([lib, other, empty], Q.parse(t), f, n).items.map((x) => x.name);
  assert.equal(lib.files, 5);
  assert.deepEqual(find('fattura'), ['Fattura.pdf', 'Fattura luce.txt', 'nota fattura 2025.docx', 'rifattura.PDF']);
  assert.deepEqual(find('CITTA'), ['Città', 'archivio.tar.gz', 'foto (1).jpg', 'nota fattura 2025.docx']); // anche nel percorso, senza accenti
  assert.deepEqual(find('2025 fattura'), ['nota fattura 2025.docx']);
  assert.deepEqual(find('"nota fattura"'), ['nota fattura 2025.docx']); assert.deepEqual(find('"fattura nota"'), []);
  assert.deepEqual(find('fattura -nota -luce', { sort: 'name' }), ['Fattura.pdf', 'rifattura.PDF']);
  assert.deepEqual(find('*.pdf', { sort: 'time' }), ['rifattura.PDF', 'Fattura.pdf']); assert.deepEqual(find('f?ttura.*'), ['Fattura.pdf']); assert.deepEqual(find('*(1)*'), ['foto (1).jpg']);
  const tree = Q.build('p', 'B', [{ p: '/', n: ['a 10.txt', 'a 2.txt', 'Zeta', 'Zeta 2', 'zeta.txt'], s: [1, 1, -1, -1, 1], m: [1, 2, 3, 4, 5], d: {} }, { p: '/Zeta/', n: ['b.txt'], s: [1], m: [6], d: {} }, { p: '/Zeta 2/', n: ['a.txt'], s: [1], m: [7], d: {} }]);
  assert.deepEqual(Q.search([tree, other], Q.parse('*.txt'), { sort: 'path' }).items.map((x) => x.lib + x.path), ['m/Fattura luce.txt', 'p/a 2.txt', 'p/a 10.txt', 'p/Zeta/b.txt', 'p/Zeta 2/a.txt', 'p/zeta.txt']); // librerie, cartelle, numeri in ordine
  assert.deepEqual(find('est:docx,gz', { sort: 'size' }), ['archivio.tar.gz', 'nota fattura 2025.docx']);
  assert.deepEqual(find('', { kind: 'dir' }), ['Città']); assert.deepEqual(find('', { kind: 'img' }), ['foto (1).jpg']);
  assert.deepEqual(find('fattura', { lib: 'm' }), ['Fattura luce.txt']); assert.deepEqual(find('fattura', { from: 100, to: 200 }), ['Fattura.pdf']); assert.deepEqual(find('fattura', { min: 1000 }), ['rifattura.PDF']);
  assert.deepEqual(Q.search([lib, other], Q.parse('fattura'), {}, 2).total, 4); assert.equal(find('fattura', {}, 2).length, 2);
  const [hit] = Q.search([lib], Q.parse('nota')).items; assert.deepEqual([hit.path, hit.folder, hit.size, hit.dir], ['/Città/nota fattura 2025.docx', '/Città/', 30, false]);
  assert.equal(Q.active(Q.parse('  '), {}), false); assert.equal(Q.active(Q.parse('-'), {}), false);
  assert.deepEqual(Q.marks('Così è', ['cosi']), [['Così', true], [' è', false]]);
});
test('anteprima: tipo e lettere accentate', () => {
  assert.deepEqual(['a.PDF', 'b.jpeg', 'c.txt', 'd.docx', 'e'].map((name) => kindOf({ name })), ['pdf', 'image', 'text', 'doc', null]); assert.equal(kindOf({ name: 'x', type: 'text/x' }), 'text');
  const b = new TextEncoder().encode('perché'); assert.equal(decode(b), 'perché'); assert.equal(decode(b.slice(0, -1), true), 'perch'); assert.equal(decode(Uint8Array.of(0xe9, 0x20)), 'é ');
});
test('colori delle relazioni', () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ id: `f${i}`, parent: null })), got = C.missing(many);
  assert.equal(new Set(got.map((f) => C.css(f.color))).size, 40); assert.deepEqual(C.missing(got), []);
  const two = [{ id: 'a', parent: null, color: 3 }, { id: 'b', parent: null, color: 3 }, { id: 'c', parent: 'a' }], fix = C.missing(two);
  assert.deepEqual(fix.map((f) => f.id), ['b']); assert.notEqual(fix[0].color, 3); assert.equal(C.colorOf(two, 'c'), C.css(3)); assert.equal(C.colorOf(two, null), null);
  assert.deepEqual(C.pick([two[0], { ...two[1], color: 5 }], 'a', 5).map((f) => [f.id, f.color]), [['a', 5], ['b', 3]]);
});
test('file del telefono', () => {
  const root = '/storage/emulated/0', list = D.parse(`1\t5\t100\t${root}/A/b/c.txt\n2\t6\t90\t/storage/12-34/x.jpg\n3\t1\t80\t/data/no\n4\t2\t70\t${root}/z.pdf\n`, root);
  assert.deepEqual(list.map((f) => f.path), ['/A/b/c.txt', '/Scheda SD 12-34/x.jpg', '/z.pdf']);
  assert.deepEqual(list.map((f) => D.absolute(f.path, root)), [`${root}/A/b/c.txt`, '/storage/12-34/x.jpg', `${root}/z.pdf`]);
  const dirs = D.group(list); assert.deepEqual(dirs.get('/').n.toSorted(), ['A', 'Scheda SD 12-34', 'z.pdf']); assert.deepEqual(dirs.get('/A/').s, [-1]);
  assert.equal(Q.build('t', 'T', [...dirs.values()]).files, 3);
});

test('notifiche: quale regola vale', () => {
  const a = { pkg: 'x', title: 'Posta', text: 'Fattura e sconti' }, all = { id: 1, pkg: 'x', words: '' }, hideAll = { id: 2, pkg: 'x', words: '', hide: true }, bill = { id: 3, pkg: null, words: 'fattura' }, ads = { id: 4, pkg: 'x', words: 'sconti', hide: true };
  assert.equal(N.ruleFor([all, hideAll], a).id, 2);
  assert.equal(N.ruleFor([hideAll, bill], a).id, 3);
  assert.equal(N.ruleFor([all, bill, ads], a).id, 4);
  assert.equal(N.ruleFor([ads], { pkg: 'y', text: 'sconti' }), undefined);
});

import * as R from '../src/bulk.js';
const mk_ = (...n) => n.map((name, i) => ({ key: `${i}`, dir: '/', name, time: Date.UTC(2026, 0, 10 - i, 12) }));
const names_ = (items, rule, taken, max) => R.plan(items, rule, taken, max).map((x) => x.name);
test('rinomina in massa: regole', () => {
  assert.deepEqual(names_(mk_('IMG_1.jpg', 'foto.a.b.png', 'x'), { mode: 'replace', find: 'img_', to: '$& ' }), ['$& 1.jpg', 'foto.a.b.png', 'x']);
  assert.deepEqual(names_(mk_('a.jpg', 'b.jpg'), { mode: 'replace', find: '', to: 'x' }), ['a.jpg', 'b.jpg']);
  assert.deepEqual(names_(mk_('a.jpg'), { mode: 'replace', find: 'a', to: '' }), ['a.jpg']); // mai un nome vuoto
  assert.deepEqual(names_(mk_('f10.jpg', 'f9.jpg'), { mode: 'number', base: 'Mare', start: 1, order: 'name' }), ['Mare 1.jpg', 'Mare 2.jpg']);
  assert.deepEqual(R.plan(mk_('f10.jpg', 'f9.jpg'), { mode: 'number', base: '', start: 99, order: 'time' }).map((x) => [x.item.name, x.name]), [['f9.jpg', '099.jpg'], ['f10.jpg', '100.jpg']]);
  assert.deepEqual(names_(mk_('a.jpg', '2026-01-09 b.jpg'), { mode: 'date' }), ['2026-01-10 a.jpg', '2026-01-09 b.jpg']);
  assert.deepEqual(names_(mk_('perché NO_sì.TXT'), { mode: 'case', letters: 'title' }), ['Perché No_Sì.TXT']);
  assert.deepEqual(names_(mk_('a.jpg'), { mode: 'add', before: '../', after: ':' }), ['_a_.jpg']);
});
test('rinomina in massa: doppioni e scambi', () => {
  assert.deepEqual(names_(mk_('a1.t', 'a2.t', 'b.t'), { mode: 'replace', find: '1', to: '2' }), ['a2 (2).t', 'a2.t', 'b.t']);
  assert.deepEqual(names_(mk_('x1.t'), { mode: 'replace', find: '1', to: '' }, () => ['X.t', 'x (2).t', 'x1.t']), ['x (3).t']);
  // 1,2,3 -> 2,3,4: si parte dal fondo, e i nomi non si aggiungono "(2)"
  for (const [items, name] of [[mk_('1.t', '2.t', '3.t'), (i) => `${+i + 2}.t`], [mk_('a.t', 'b.t', 'c.t'), (i) => `${'bca'[i]}.t`]]) {
    const disk = new Map(items.map((x) => [x.key, x.name]));
    for (const s of R.steps(items.map((item) => ({ item, name: name(item.key) })))) { assert.ok(![...disk].some(([k, n]) => n === s.to && k !== s.key), s.to); disk.set(s.key, s.to); }
    assert.deepEqual([...disk.values()], items.map((x) => name(x.key)));
  }
});

import * as O from '../src/origin.js';
import { build as lib_ } from '../src/search.js';
test('provenienza: al suo posto, spostato, vecchio, conteso', () => {
  const libs = [lib_('L', 'Casa', [{ p: '/', n: ['a.txt', 'b.txt', 'dir'], s: [5, 7, -1], m: [1, 2, 0], d: {} }, { p: '/dir/', n: ['c.txt', 'x.txt'], s: [9, 9], m: [3, 4], d: {} }])];
  const f = (id, size, path, more) => ({ id, size, name: `${id}.txt`, ...(path && { src: { repo: 'L', path, size, time: null, ...more } }) });
  const r = O.look([f('ok', 5, '/a.txt'), f('mosso', 9, '/via.txt', { time: 4 }), f('c', 9), f('perso', 77, '/z'), f('altrove', 5, null), { ...f('q', 5, '/q'), src: { repo: 'K', path: '/q' } }], libs);
  assert.deepEqual([...r.seen], [['ok', 1]]);
  assert.deepEqual(r.lost.map((l) => [l.f.id, l.list.map((c) => c.path)]), [['mosso', ['/dir/x.txt', '/dir/c.txt']], ['c', ['/dir/c.txt', '/dir/x.txt']]]);
  assert.equal(O.clean({ repo: 'L', path: 'x' }), null);
});

test('originale: uguale, cambiato, da confrontare', () => {
  const src = { repo: 'L', path: '/a', size: 5, time: 10, id: null }, x = { size: 5, time: 10, id: 'h1' };
  assert.equal(O.compare(src, x), 'same');
  assert.equal(O.compare(src, { ...x, time: 11 }), 'maybe');
  assert.equal(O.compare({ ...src, time: null }, { ...x, time: 11 }), 'same');
  assert.equal(O.compare(src, { ...x, size: 6 }), 'changed');
  assert.equal(O.compare({ ...src, id: 'h1' }, { ...x, time: 99 }), 'same'); // ripristinato dal cestino
  assert.equal(O.compare({ ...src, id: 'h0' }, x), 'changed');
  assert.equal(O.clean({ ...src, skip: O.mark(x) }).skip, '5 10 h1');
  assert.ok(!('skip' in O.clean(src)));
});

import * as W from '../src/office.js';
import { readFile as file_ } from 'node:fs/promises';
const office_ = async (n) => { const b = new Blob([await file_(new URL(`./office/${n}`, import.meta.url))]); return W.read({ size: b.size, all: async () => b }); };
test('Word ed Excel, nuovi e vecchi', async () => {
  for (const n of ['lettera.docx', 'lettera.doc']) {
    const { blocks, cut } = await office_(n), flat = blocks.map((b) => (b.t === 'table' ? b.rows : b.runs.map((r) => r.s).join('')));
    assert.deepEqual(flat, ['Contratto di affitto', 'Parti', 'Il locatore Mario & figli affitta <tutto> perché sì.', 'uno', 'due', [['r0c0 è', 'r0c1 è', 'r0c2 è'], ['r1c0 è', 'r1c1 è', 'r1c2 è']], 'Dopo la tabella'], n);
    assert.equal(cut, false);
  }
  const { blocks } = await office_('lettera.docx'); assert.equal(blocks[0].h, 1); assert.equal(blocks[3].li, 0); assert.deepEqual(blocks[2].runs[1], { s: 'Mario & figli', b: true });
  for (const n of ['spese.xlsx', 'spese.xls']) {
    const { sheets } = await office_(n); assert.deepEqual(sheets.map((s) => s.name), ['Spese 2026', 'Altro']); // quello nascosto non si mostra
    const { rows } = await sheets[0].open(); assert.deepEqual(rows[1].map((c) => c.s), ['05/03/2026', 'Gas è & luce', '1.234,50 €', '25%', 'VERO', '2469'], n); assert.equal(rows[4][2].s, '0,3'); assert.equal(rows[4][0], null);
    assert.equal((await sheets[1].open()).rows[1][1].s, '02/01/2026 03:04');
  }
  await assert.rejects(W.read({ size: 4, all: async () => new Blob(['\0\0\0\0']) }), { code: 'format' });
  for (let i = 0; i < 300; i++) { // file rovinati: un errore, mai un blocco
    const b = new Uint8Array(await file_(new URL(`./office/${['lettera.docx', 'lettera.doc', 'spese.xls', 'spese.xlsx'][i % 4]}`, import.meta.url)));
    for (let k = 0; k < 12; k++) b[(i * 7919 + k * k * 104729) % b.length] = (i * 31 + k * 17) & 255;
    const r = await W.read({ size: b.length, all: async () => new Blob([b.subarray(0, i % 3 ? b.length : b.length - i * 9)]) }).catch((e) => e); if (r.sheets) for (const s of r.sheets) await s.open().catch(() => {});
  }
});
test('numeri come in Excel', () => {
  assert.deepEqual([W.show(1234.5), W.show(0.1 + 0.2), W.show(-5, 1), W.show(0.256, 10), W.show(46086.75, 22), W.show(0.5, 20), W.show(1.5, 200, '[h]:mm'), W.show(3, 200, '"n. "0'), W.show(1, 14, '', true), W.show(12, 201, '[$CHF] #,##0.00')],
    ['1234,5', '0,3', '-5', '25,60%', '05/03/2026 18:00', '12:00', '36:00', '3', '02/01/1904', '12,00 CHF']);
});

test('da una notifica al suo posto', () => {
  const none = { live: new Set(), installed: new Set(['w', 'f', 'p']), people: [] }, labels = (a, o) => N.waysTo({ id: '1', at: 5, ...a }, { ...none, ...o }).map((w) => w.label);
  const wa = { pkg: 'w', app: 'WhatsApp', title: 'Anna Bianchi (2 messaggi)', text: 'vedi http://a.ch/x).', place: { kind: 'wa' } }, anna = { name: 'anna bianchi', phones: ['+41 79 123 45 67', '079 123 45 67'] };
  assert.deepEqual(labels(wa), ['Apri il link (a.ch)', 'Apri l’app WhatsApp']);
  assert.deepEqual(labels(wa, { people: [anna] }), ['Apri la chat in WhatsApp', 'Apri il link (a.ch)', 'Apri l’app WhatsApp']);
  for (const people of [[anna, { ...anna }], [{ ...anna, phones: ['+41 79 123 45 67', '091 000 00 00'] }]]) assert.equal(N.numberFor('Anna Bianchi', people), null); // ambiguo: mai una chat sbagliata
  assert.equal(labels(wa, { live: new Set(['1']) })[0], 'Apri in WhatsApp');
  assert.equal(labels({ pkg: 'f', app: 'FairEmail', place: { kind: 'mail', link: 'message://email.faircode.eu/link/#7' } }, { live: new Set(['1']) })[0], 'Apri la mail in FairEmail');
  assert.deepEqual(labels({ pkg: 'f', app: 'FairEmail', place: { kind: 'mail', link: 'https://altro.ch' } }), ['Apri l’app FairEmail']);
  assert.deepEqual(labels({ pkg: 'via', app: 'Tolta', text: 'x' }), []);
  assert.equal(N.numberFor('+41 79 000 00 00', []), '+41 79 000 00 00');
});
test('gruppi e ordini delle notifiche', () => {
  const d = (g, h) => new Date(2026, 11, g, h).getTime(), L = [['a', 'Zeta', 'b', d(2, 9)], ['b', 'àlfa', 'C', d(3, 8)], ['c', 'Zeta', 'a', d(3, 9)], ['e', 'àlfa', 'd', d(2, 8)]].map(([id, app, title, at]) => ({ id, app, pkg: app, title, at }));
  const go = (v) => N.arrange(L, N.viewOf(v, { g1: '' })).map((x) => x.title).join('');
  assert.deepEqual([go({}), go({ g1: 'app' }), go({ g1: 'app', g2: 'day', s1: 'old' }), go({ g1: 'day', g2: 'app', s1: 'title' }), go({ s1: 'title', s2: 'recent' })], ['aCbd', 'Cdab', 'dCba', 'Cadb', 'abCd']); // come HistoryStore
  assert.deepEqual(N.viewOf({ g1: 'app', g2: 'app', s1: 'x', s2: 'old' }, { g1: 'day' }), { g1: 'app', g2: '', s1: 'recent', s2: 'old' });
});

test('APK installato e APK richiesto', async () => {
  const { APKS, outdated } = await import('../src/apk.js'), { readFile } = await import('node:fs/promises');
  const g = await readFile('android/app/build.gradle', 'utf8'), last = APKS.at(-1);
  assert.deepEqual([last.code, last.version], [+/versionCode (\d+)/.exec(g)[1], /versionName "(.+)"/.exec(g)[1]]);
  assert.equal(outdated({ build: String(last.code), version: last.version }), null);
  assert.equal(outdated(null), null);
  const o = outdated({ build: '16', version: '1.15' }, APKS.filter((a) => a.code < 21));
  assert.deepEqual([o.version, o.installed, o.missing.length, o.missing[0]], ['1.19', '1.15', 2, 'spostare e copiare i file del telefono']);
});

test('todo nati da notifiche prima della 1.22', () => {
  const t = { id: 't', createdAt: 1, mail: { app: 'Posta', text: 'Anna\nCiao' } }, n = { id: 'n', app: 'Posta', pkg: 'p', title: 'Anna', text: 'Ciao' }, apps = [{ pkg: 'p', name: 'Posta' }];
  assert.equal(N.guessSource(t, [n, { ...n }], apps).id, 'n'); // in arrivo e in cronologia è la stessa
  assert.deepEqual([N.guessSource(t, [n, { ...n, id: 'm' }], apps).id, N.guessSource(t, [], apps).pkg], ['t', 'p']);
  assert.equal(N.guessSource(t, [], [...apps, { pkg: 'q', name: 'Posta' }]), null);
  assert.equal(N.guessSource(t, [], []), null);
});

test('promemoria a parte dalla scadenza', () => {
  const t = T({ nid: 1e9, due: now + 5 * M.DAY, nudge: { at: now + M.HOUR, repeat: null, snooze: null, notified: null } });
  assert.deepEqual(M.nudgeTimes(t, now).map((x) => x.at), [now + M.HOUR]);
  assert.equal(M.remindAt(t), t.due); // la scadenza avvisa lo stesso
  assert.ok(M.nudgeIds(t).every((i) => i < 0 && i > -(2 ** 31)) && new Set(M.nudgeIds(t)).size === 33);
  assert.deepEqual([M.nextNudge({ ...t, done: true }, now), M.nextNudge({ ...t, proposed: true }, now), M.lastNudge(t, now), M.lastNudge(t, now + M.DAY)], [null, null, null, now + M.HOUR]);
  const later = M.applyAction({ ...t, nudge: { ...t.nudge, at: now } }, 'later', now);
  assert.deepEqual([later.nudge.snooze, later.snooze, M.nextNudge(later, now), M.lastNudge(later, now + M.HOUR)], [now + 10 * M.MIN, null, now + 10 * M.MIN, now + 10 * M.MIN]);
  // ripetuto: id stabili anche quando passa il tempo, e il 31 resta l'ultimo del mese
  const r = { ...t, nudge: { ...t.nudge, at: new Date(2027, 0, 31, 9).getTime(), repeat: { n: 1, unit: 4 } } }, a = M.nudgeTimes(r, now), b = M.nudgeTimes(r, a[1].at);
  assert.deepEqual([a.length, b[0], new Date(a[1].at).getDate(), new Date(a[2].at).getDate()], [30, a[2], 28, 31]);
  assert.equal(M.lastNudge(r, a[2].at + 1), a[2].at);
  // todo ricorrente: il promemoria singolo segue la scadenza, quello ripetuto no
  const w = { ...t, repeat: { n: 1, unit: 3, from: t.due }, nudge: { ...t.nudge, at: t.due - 2 * M.DAY } }, done = M.applyAction(w, 'done', now);
  assert.deepEqual([done.due - t.due, done.nudge.at - w.nudge.at], [7 * M.DAY, 7 * M.DAY]);
  assert.equal(M.applyAction({ ...w, nudge: { ...w.nudge, repeat: { n: 1, unit: 2 } } }, 'done', now).nudge.at, w.nudge.at);
});

test('dettagli di una foto: dimensioni ed EXIF', async () => {
  const { exifIn, sizeIn, shotText } = await import('../src/exif.js');
  // TIFF piccolo: modello, orientamento, scatto e luogo
  const b = Buffer.alloc(400), e = (at, tag, type, n, v) => { b.writeUInt16LE(tag, at); b.writeUInt16LE(type, at + 2); b.writeUInt32LE(n, at + 4); if (type === 3) b.writeUInt16LE(v, at + 8); else b.writeUInt32LE(v, at + 8); };
  b.write('II*\0', 0, 'latin1'); b.writeUInt32LE(8, 4); b.writeUInt16LE(5, 8);
  e(10, 0x10f, 2, 6, 200); e(22, 0x110, 2, 9, 210); e(34, 0x112, 3, 1, 6); e(46, 0x8769, 4, 1, 80); e(58, 0x8825, 4, 1, 140);
  b.writeUInt16LE(3, 80); e(82, 0x9003, 2, 20, 220); e(94, 0x829d, 5, 1, 240); e(106, 0x829a, 5, 1, 248);
  b.writeUInt16LE(4, 140); e(142, 1, 2, 2, 0x4e); e(154, 2, 5, 3, 260); e(166, 3, 2, 2, 0x57); e(178, 4, 5, 3, 284);
  b.write('Prova\0', 200); b.write('Prova X1\0', 210); b.write('2026:05:04 10:20:30\0', 220); [18, 10, 1, 120].forEach((v, i) => b.writeUInt32LE(v, 240 + 4 * i)); [45, 1, 30, 1, 0, 1, 9, 1, 15, 1, 0, 1].forEach((v, i) => b.writeUInt32LE(v, 260 + 4 * i));
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 1, 0x98]), Buffer.from('Exif\0\0', 'latin1'), b, Buffer.from([0xff, 0xc0, 0, 17, 8, 3, 0, 4, 0, 3, 0, 0, 0, 0, 0, 0, 0])]), u = new Uint8Array(jpg), x = exifIn(u);
  assert.deepEqual(sizeIn(u), [1024, 768]); assert.equal(x.camera, 'Prova X1'); assert.equal(x.turned, true); assert.equal(x.taken, new Date(2026, 4, 4, 10, 20).getTime()); assert.deepEqual(x.place, [45.5, -9.25]); assert.equal(shotText(x), 'f/1,8, 1/120 s');
  assert.deepEqual(exifIn(new Uint8Array(100)), {}); assert.doesNotThrow(() => exifIn(u.slice(0, 120))); assert.equal(sizeIn(new Uint8Array(100)), null);
});

test('tag dei file', async () => {
  const kept = new Map(); globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  const T = await import('../src/tags.js');
  assert.deepEqual(T.clean([' #Casa  nuova ', 'casa nuova', 'Più', 'piu', '', 3, '"a"']), ['a', 'Casa nuova', 'Più']);
  assert.deepEqual(T.edit(['Uno', 'due'], ['tre'], ['uno']), ['due', 'tre']);
  T.set([{ key: 'l/a/x.pdf', name: 'x.pdf', size: 5, time: 9, tags: ['Uno', 'due'] }, { key: 'l/b.txt', name: 'b.txt', size: 6, time: 9, tags: ['Uno'] }]);
  const lib = Q.build('l', 'L', [{ p: '/', n: ['a', 'b.txt', 'c.txt'], s: [-1, 6, 7], m: [1, 2, 3] }, { p: '/a/', n: ['x.pdf'], s: [5], m: [1] }]);
  const find = (q, f = {}) => Q.search([lib], Q.parse(q), { tagsOf: T.of, ...f }).items.map((x) => x.name);
  assert.deepEqual(find('#uno'), ['b.txt', 'x.pdf']); assert.deepEqual(find('#uno -tag:due'), ['b.txt']); assert.deepEqual(find('tag:"due" pdf'), ['x.pdf']);
  assert.deepEqual(find('', { tag: 'DUE' }), ['x.pdf']); assert.deepEqual(find('', { tag: '-' }), ['c.txt']); assert.deepEqual(find('', { tag: '*', sort: 'tag' }), ['x.pdf', 'b.txt']); assert.deepEqual(find('', { sort: 'tag' }).slice(0, 2), ['x.pdf', 'b.txt']);
  assert.ok(Q.active(Q.parse('#uno'), {})); assert.ok(!Q.active(Q.parse(''), { sort: 'tag' }));
  // eliminato e ripristinato; un altro file con lo stesso nome non eredita il tag
  T.gone('l/b.txt', true); assert.deepEqual(T.of('l/b.txt'), []); T.gone('l/b.txt', false); assert.deepEqual(T.of('l/b.txt'), ['Uno']);
  T.gone('l/b.txt', true); T.move('l/c.txt', 'l/b.txt'); T.gone('l/b.txt', false); assert.deepEqual(T.of('l/b.txt'), []);
  T.move('l/a/x.pdf', 'm/y.pdf'); assert.deepEqual([T.of('l/a/x.pdf'), T.of('m/y.pdf')], [[], ['due', 'Uno']]);
  // spostato fuori dall'app: si riconosce solo se non ci sono dubbi
  const [f] = T.asFiles(() => false); assert.equal(f.src.path, '/y.pdf');
  const at = (path, time = 9) => ({ repo: 'm', path, size: 5, time });
  assert.equal(T.match(f, [at('/q/y.pdf', 1), at('/z.pdf', 1)]).path, '/q/y.pdf'); assert.equal(T.match(f, [at('/q/y.pdf'), at('/r/y.pdf')]), null); assert.equal(T.match(f, [at('/q/z.pdf')]).path, '/q/z.pdf'); assert.equal(T.match(f, [at('/q/z.pdf', 1)]), null);
  const a = T.colorOf('Uno', () => []), b = T.colorOf('due', () => ['Uno']); assert.notEqual(a, b); assert.equal(T.colorOf('UNO', () => []), a); T.paint('uno', 5); assert.equal(T.colorOf('Uno', () => []), 5);
  // nella copia di backup
  const back = await unpack(pack([], [], [], [{ id: 'f', name: 'f.txt', type: 'text/plain', addedAt: 1, tags: ['Uno', 7, '#uno'], blob: new Blob(['x']) }], [], 1, T.dump(), { ...T.colors(), brutto: 'x' }));
  assert.deepEqual(back.tagColors, { uno: 5, due: b });
  assert.deepEqual(back.files[0].tags, ['Uno']); assert.deepEqual(back.tags['m/y.pdf'].t, ['due', 'Uno']); assert.deepEqual(T.read({ x: 1, 'a/b': { t: 'no' } }), {});
});

test('note in Markdown', async () => {
  const W = await import('../src/note.js'), run = (k, t, a, b = a) => { const r = k === 'enter' ? W.enter(t, a, b) : W.command(k, t, a, b); return r && t.slice(0, r.from) + r.put + t.slice(r.to); };
  assert.equal(run('bold', 'a b c', 2, 3), 'a **b** c'); assert.equal(run('bold', 'a **b** c', 4, 5), 'a b c'); assert.equal(run('bold', 'a **b** c', 2, 7), 'a b c'); assert.equal(run('italic', '**b**', 2, 3), '***b***'); assert.equal(run('bold', 'a b ', 2, 4), 'a **b** ');
  assert.equal(run('list', 'x\ny', 0, 3), '- x\n- y'); assert.equal(run('list', '- x\n- y', 0, 7), 'x\ny'); assert.equal(run('task', '- x', 3), '- [ ] x'); assert.equal(run('number', 'x\n\ny', 0, 4), '1. x\n\n2. y'); assert.equal(run('title', '', 0), '## '); assert.equal(run('list', '- [ ] x', 4), '- x');
  assert.equal(run('link', 'https://a.it', 0, 12), '[](https://a.it)'); assert.equal(run('link', 'qui', 0, 3), '[qui](https://)');
  assert.equal(run('enter', '- [x] a', 7), '- [x] a\n- [ ] '); assert.equal(run('enter', '  9. a', 6), '  9. a\n  10. '); assert.equal(run('enter', '- a\n- ', 6), '- a\n'); assert.equal(run('enter', 'a', 1), null);
  const t = '- [ ] a\n```\n- [ ] b\n```\n1. [x] c\n> - [ ] d\n- [ ]\n'; assert.equal(W.toggleTask(t, 1), t.replace('[x] c', '[ ] c')); assert.equal(W.toggleTask(t, 2), t.replace('[ ] d', '[x] d')); assert.equal(W.toggleTask(t, 3), t);
  assert.equal(W.titleOf('\n## Spesa: *casa* [x](y)'), 'Spesa casa x'); assert.match(W.titleOf(' \n', 0), /^Nota del 1 gen 1970$/);
});

test('cartelle sincronizzate', async () => {
  const Y = await import('../src/sync.js'), { cleanDirs } = await import('../src/folders.js');
  const file = (id, dir, name, size, more = {}) => ({ id, dir, name, size, ...more }), e = (i, u, n, s, h) => ({ i, u, n, v: `${s} 0`, s, t: 1, h });
  const root = { id: 'R', name: 'Casa', parent: null, link: { repo: 'x', path: '/Casa/', solo: [], base: { 'A/': { i: 'A', u: 'R', n: 'A' }, 'a.txt': e('fa', 'R', 'a.txt', 3, 'ha'), 'A/b.txt': e('fb', 'A', 'b.txt', 4, 'hb') } } };
  const A = { id: 'A', name: 'A', parent: 'R' }, fa = file('fa', 'R', 'a.txt', 3), fb = file('fb', 'A', 'b.txt', 4), there = () => ({ dirs: new Set(['A/']), files: new Map([['a.txt', { size: 3, time: 1, id: 'ha' }], ['A/b.txt', { size: 4, time: 1, id: 'hb' }]]) });
  const P = (dirs, files) => Y.push(root, dirs, files).map((o) => `${o.k} ${o.rel ?? o.id}${o.in ? ' +' : ''}`), L = (edit, dirs = [root, A], files = [fa, fb]) => { const t = there(); edit(t); return Y.pull(root, dirs, files, t, (x) => x.size > 100); }, K = (r) => r.ops.map((o) => `${o.k} ${o.rel}${o.quiet ? ' ?' : ''}`);
  assert.equal(Y.rootOf([root, A], 'A'), root);
  // niente di cambiato
  assert.deepEqual([P([root, A], [fa, fb]), K(L(() => {}))], [[], []]);
  // cambiato qui
  assert.deepEqual(P([root, A, { id: 'N', name: 'N', parent: 'A' }], [{ ...fa, edited: 9 }, { ...fb, dir: 'R' }, file('fn', 'N', 'n', 1)]), ['mkdir N', 'mv A/b.txt', 'up fn', 'upd a.txt']);
  assert.deepEqual(P([root, { ...A, name: 'B' }], [fa, fb]), ['mvdir A/']); // i file dentro non contano come spostati
  assert.deepEqual(P([root], [fa]), ['del A/b.txt +', 'rmdir A/']);
  // cambiato di là
  assert.deepEqual(K(L((t) => { t.files.set('a.txt', { size: 5, time: 2, id: 'hz' }); t.files.set('c.txt', { size: 1, time: 2, id: 'hc' }); t.files.set('grande', { size: 101, time: 2, id: 'hg' }); t.dirs.add('V/'); })), ['rdir V/', 'radd c.txt', 'rupd a.txt']);
  const moved = (t) => { t.dirs = new Set(['C/']); t.files.delete('A/b.txt'); t.files.set('C/z.txt', { size: 4, time: 1, id: 'hb' }); };
  assert.deepEqual(K(L(moved)), ['rdir C/ ?', 'rmv C/z.txt', 'rrmdir A/']);
  // dai due lati: nessuno vince da solo, e quello che qui è nuovo non si perde
  const both = L((t) => t.files.set('a.txt', { size: 5, time: 2, id: 'hz' }), [root, A], [{ ...fa, edited: 9 }, fb]);
  assert.deepEqual([K(both), [...both.clash.keys()]], [[], ['fa']]);
  const lost = L((t) => t.files.delete('a.txt'), [root, A], [{ ...fa, edited: 9 }, fb]);
  assert.deepEqual([K(lost), lost.fix.length], [[], 1]);
  // stessa dimensione e altra data, senza id: lo dice il contenuto
  assert.equal(L((t) => t.files.set('a.txt', { size: 3, time: 2, id: null })).maybe.length, 1);
  // "solo qui" e "ignora": la stessa cosa non si chiede più
  const quiet = (dirs, files, t) => { const r = structuredClone(root), all = [r, ...dirs]; for (const o of Y.push(r, all, files)) Y.accept(r.link, o, { dirs: all, files, there: t }); for (const o of Y.pull(r, all, files, t).ops) Y.accept(r.link, o, { dirs: all, files, there: t }); return [Y.push(r, all, files).length, Y.pull(r, all, files, t).ops.length]; };
  const t2 = there(); moved(t2); t2.files.set('c.txt', { size: 1, time: 2, id: 'hc' });
  assert.deepEqual(quiet([A], [fa, fb], t2), [0, 0]);
  assert.deepEqual(quiet([{ id: 'N', name: 'N', parent: 'R' }], [{ ...fa, edited: 9 }, file('fn', 'N', 'n', 1)], there()), [0, 0]);
  assert.deepEqual(Object.keys(Y.reroute(root.link.base, 'A/', 'B/C/')), ['B/C/', 'a.txt', 'B/C/b.txt']);
  // nelle copie dei dati
  assert.deepEqual(cleanDirs([root, A]), [{ id: 'R', name: 'Casa', parent: null, link: root.link }, A]);
  assert.equal(cleanDirs([{ ...root, link: { repo: 'x', path: 'Casa' } }])[0].link, undefined);
});
