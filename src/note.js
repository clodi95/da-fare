// Note in Markdown: dal testo ai nodi della pagina, e i comandi per scriverle.
// I nodi si creano uno per uno dai pezzi riconosciuti da marked: l'HTML scritto in una nota resta testo, non si esegue mai.
import { lexer } from 'marked';
import { bodyOf } from './embed.js';
export const isNote = ({ name = '', type = '' }) => type === 'text/markdown' || /\.(md|markdown)$/i.test(name);
const safe = (href) => (/^(https?:|mailto:|tel:|geo:)/i.test(href ?? '') ? href : null);
const plainOf = (s) => (/&[#\w]+;/.test(s) ? new DOMParser().parseFromString(`x${s.replace(/</g, '&lt;')}`, 'text/html').documentElement.textContent.slice(1) : s);
const TASK = /^((?:[ \t]|>)*(?:[-*+]|\d{1,9}[.)])[ \t]+\[)([ xX])(?=\][ \t]+\S)/;
// Le righe con una casella, fuori dai blocchi di codice.
function taskLines(text) {
  const out = [];
  let fence = null;
  text.split('\n').forEach((line, i) => {
    const f = /^[\s>]*(?:(?:[-*+]|\d+[.)])\s+)?(`{3,}|~{3,})/.exec(line)?.[1];
    if (f && (!fence || (f[0] === fence[0] && f.length >= fence.length && /^[\s>]*[`~]+\s*$/.test(line)))) fence = fence ? null : f;
    else if (!fence && TASK.test(line)) out.push(i);
  });
  return out;
}
export function toggleTask(text, n) {
  const i = taskLines(text)[n], lines = text.split('\n');
  if (i === undefined) return text;
  lines[i] = lines[i].replace(TASK, (_, a, x) => a + (x === ' ' ? 'x' : ' '));
  return lines.join('\n');
}
// onTask(n): si è toccata la casella numero n. Senza, le caselle si vedono e basta.
export function draw(text, onTask) {
  const root = document.createElement('div'), boxes = [];
  root.className = 'md';
  const make = (tag, kids, attrs) => { const n = Object.assign(document.createElement(tag), attrs); add(n, kids); return n; };
  const add = (to, list) => { for (const t of list ?? []) { const n = node(t); if (n) to.append(n); } };
  const node = (t) => {
    switch (t.type) {
      case 'space': case 'def': return null;
      case 'heading': return make(`h${Math.min(6, t.depth + 1)}`, t.tokens, { className: `h${t.depth}` }); // il titolo della finestra è già h2
      case 'paragraph': return make('p', t.tokens);
      case 'strong': case 'em': case 'del': case 'blockquote': return make(t.type, t.tokens);
      case 'codespan': return make('code', [], { textContent: t.text });
      case 'code': { const pre = document.createElement('pre'); pre.append(make('code', [], { textContent: t.text })); return pre; }
      case 'hr': case 'br': return document.createElement(t.type);
      case 'link': { const href = safe(t.href); return href ? make('a', t.tokens, { href, target: '_blank', rel: 'noreferrer' }) : make('span', t.tokens); }
      case 'image': { const href = safe(t.href), label = t.text || t.href; return make(href ? 'a' : 'span', [], { textContent: `🖼 ${label}`, ...(href && { href, target: '_blank', rel: 'noreferrer' }) }); } // niente immagini caricate da fuori
      case 'list': return make(t.ordered ? 'ol' : 'ul', t.items, t.ordered && t.start > 1 ? { start: t.start } : {});
      case 'list_item': {
        const li = make('li', t.tokens?.filter((x) => x.type !== 'checkbox'));
        if (!t.task) return li;
        const box = Object.assign(document.createElement('input'), { type: 'checkbox', className: 'tick', checked: !!t.checked, disabled: true });
        box.setAttribute('aria-label', t.text.split('\n')[0]);
        li.className = 'task';
        const line = li.firstChild?.nodeName === 'P' ? li.firstChild : li;
        line.prepend(box);
        return li;
      }
      case 'table': {
        const wrap = document.createElement('div'), table = document.createElement('table');
        wrap.className = 'scroll';
        const row = (cells, tag) => { const tr = document.createElement('tr'); tr.append(...cells.map((c, i) => { const n = make(tag, c.tokens); if (t.align[i]) n.style.textAlign = t.align[i]; return n; })); return tr; };
        table.append(row(t.header, 'th'), ...t.rows.map((r) => row(r, 'td')));
        wrap.append(table);
        return wrap;
      }
      case 'text': if (t.tokens) { const s = document.createDocumentFragment(); add(s, t.tokens); return s; } return document.createTextNode(plainOf(t.text));
      case 'escape': return document.createTextNode(t.text);
      default: return document.createTextNode(t.raw ?? ''); // html compreso
    }
  };
  add(root, lexer(bodyOf(text), { gfm: true, breaks: true }));
  // Le caselle nell'ordine in cui si vedono. Si possono toccare solo se corrispondono una a una alle righe del testo.
  boxes.push(...root.querySelectorAll('li.task input'));
  if (onTask && boxes.length === taskLines(text).length) boxes.forEach((b, n) => { b.disabled = false; b.onchange = () => onTask(n); });
  if (!root.firstChild) root.append(make('p', [], { className: 'empty-note', textContent: 'La nota è vuota.' }));
  return root;
}

/* ---------- comandi: da (testo, inizio e fine della selezione) a { from, to, put, sel: [inizio, fine] } ---------- */
const PAIR = { bold: '**', italic: '*', strike: '~~', code: '`' };
const LINE = { title: [/^#{1,6} /, () => '## '], list: [/^\s*[-*+] (?!\[[ xX]\] )/, () => '- '], task: [/^\s*[-*+] \[[ xX]\] /, () => '- [ ] '], number: [/^\s*\d+[.)] /, (i) => `${i + 1}. `], quote: [/^> ?/, () => '> '] };
const ANY = /^(?:#{1,6} |\s*[-*+] \[[ xX]\] |\s*[-*+] |\s*\d+[.)] |> ?)/;
export function command(kind, text, a, b) {
  if (PAIR[kind]) {
    const m = PAIR[kind], s = text.slice(a, b), n = m.length, inside = s.startsWith(m) && s.endsWith(m) && s.length > 2 * n, around = text.slice(a - n, a) === m && text.slice(b, b + n) === m && !(kind === 'italic' && text.slice(a - 2, a) === '**');
    if (inside && !(kind === 'italic' && s.startsWith('**'))) return { from: a, to: b, put: s.slice(n, -n), sel: [a, b - 2 * n] };
    if (a >= n && around) return { from: a - n, to: b + n, put: s, sel: [a - n, b - n] };
    const lead = s.length - s.trimStart().length, tail = s.trim() ? s.length - s.trimEnd().length : 0, core = s.slice(lead, s.length - tail);
    return { from: a, to: b, put: s.slice(0, lead) + m + core + m + s.slice(s.length - tail), sel: [a + lead + n, a + lead + n + core.length] };
  }
  if (kind === 'link') {
    const s = text.slice(a, b), url = /^https?:\/\/\S+$/.test(s), put = url ? `[](${s})` : `[${s}](https://)`;
    return { from: a, to: b, put, sel: url ? [a + 1, a + 1] : s ? [a + s.length + 3, a + put.length - 1] : [a + 1, a + 1] };
  }
  const from = text.lastIndexOf('\n', a - 1) + 1, end = text.indexOf('\n', b > a && text[b - 1] === '\n' ? b - 1 : b), to = end < 0 ? text.length : end, [has, mark] = LINE[kind];
  const lines = text.slice(from, to).split('\n'), off = lines.every((l) => has.test(l) || (!l.trim() && lines.length > 1));
  let i = 0;
  const put = lines.map((l) => (off ? l.replace(has, '') : !l.trim() && lines.length > 1 ? l : mark(i++) + l.replace(ANY, ''))).join('\n'), grew = put.length - (to - from);
  return { from, to, put, sel: a === b ? [Math.max(from, a + grew), Math.max(from, a + grew)] : [from, from + put.length] };
}
// A capo dentro un elenco: la riga nuova continua l'elenco; su una voce vuota l'elenco finisce.
export function enter(text, a, b) {
  const from = text.lastIndexOf('\n', a - 1) + 1, line = text.slice(from, a), m = /^(\s*)(?:([-*+]) (\[[ xX]\] )?|(\d{1,9})([.)]) |(> ?))/.exec(line);
  if (!m) return null;
  if (!line.slice(m[0].length).trim()) return { from, to: b, put: '', sel: [from, from] };
  const next = `\n${m[1]}${m[2] ? `${m[2]} ${m[3] ? '[ ] ' : ''}` : m[4] ? `${+m[4] + 1}${m[5]} ` : m[6]}`;
  return { from: a, to: b, put: next, sel: [a + next.length, a + next.length] };
}
// Il nome di una nota senza nome: la sua prima riga.
export function titleOf(text, now = Date.now()) {
  const line = bodyOf(text).split('\n').map((l) => l.replace(ANY, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~#\\/:"<>|?]+/g, ' ').replace(/\s+/g, ' ').trim()).find(Boolean);
  return line ? [...line].slice(0, 50).join('').trim() : `Nota del ${new Date(now).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' })}`;
}
// Due tasti per passare dalla vista formattata al testo.
export function switcher(formatted, set) {
  const box = document.createElement('div');
  box.className = 'segments';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Come mostrare la nota');
  const show = (on) => { [...box.children].forEach((b, i) => b.setAttribute('aria-pressed', on === !i)); set(on); };
  box.append(...['Formattata', 'Testo'].map((t, i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.onclick = () => show(!i); return b; }));
  show(formatted);
  return { node: box, show };
}
