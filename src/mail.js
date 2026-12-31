// Email (o altro testo) condivisa da un'altra app -> todo da confermare.
import { newTodo } from './model.js';

const LINK = /https:\/\/link\.fairemail\.net\/#\d+/g;
const PREFIX = /^\s*((re|r|fwd?|i|aw|wg)\s*:\s*)+/i;

export function fromShare({ subject, text, from }, id = crypto.randomUUID()) {
  let body = (text ?? '').replace(/\r/g, '').replace(/\u00a0/g, ' ').trim();
  // FairEmail chiude il testo con un link che riapre il messaggio.
  const link = body.match(LINK)?.at(-1) ?? null;
  let sender = from ?? null;
  if (link) {
    body = body.slice(0, body.lastIndexOf(link)).trim();
    // E lo apre con mittente, destinatario, data e oggetto, una riga ciascuno.
    const cut = body.search(/\n\s*\n/);
    const head = (cut < 0 ? body : body.slice(0, cut)).split('\n');
    if (head.length <= 6 && head.every((l) => /^[^:\n]{1,20}:/.test(l))) {
      if (!from || head[0].includes(from)) sender = head[0].replace(/^[^:]*:\s*/, '').trim() || sender;
      body = cut < 0 ? '' : body.slice(cut).trim();
    }
  }
  body = body.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  const title = ((subject ?? '').replace(PREFIX, '').trim() || body.split('\n')[0].trim() || 'Email senza oggetto')
    .replace(/\s+/g, ' ').slice(0, 300);
  return { ...newTodo({ title }), id, proposed: true, mail: { from: sender, text: body.slice(0, 4000), link } };
}
// Da dove viene il todo: un'altra app o un'email. null = testo condiviso senza mittente.
export const sourceOf = (m) => (m?.app ? `Notifica di ${m.app}` : m?.from ? `Email da ${senderName(m.from)}` : null);
export const senderName = (from) => (from ?? '').replace(/\s*<[^>]*>/, '').replace(/^"|"$/g, '').trim() || from;
