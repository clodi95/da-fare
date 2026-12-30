// Rotella a scorrimento: la voce al centro è quella scelta. Funziona anche con frecce e tocco sulla voce.
export function wheel(node, labels, onChange) {
  let value = 0;
  const items = labels.map((l, i) => {
    const d = document.createElement('div');
    d.textContent = l;
    d.onclick = () => node.scrollTo({ top: i * step(), behavior: 'smooth' });
    return d;
  });
  node.replaceChildren(...items);
  const step = () => items[0].offsetHeight || 1;
  const mark = () => {
    items.forEach((d, i) => d.classList.toggle('on', i === value));
    node.setAttribute('aria-valuenow', value);
    node.setAttribute('aria-valuetext', items[value].textContent);
  };
  node.setAttribute('role', 'spinbutton');
  node.setAttribute('aria-valuemin', 0);
  node.setAttribute('aria-valuemax', items.length - 1);
  node.tabIndex = 0;
  node.addEventListener('scroll', () => {
    const i = Math.max(0, Math.min(items.length - 1, Math.round(node.scrollTop / step())));
    if (i === value) return;
    value = i;
    mark();
    onChange();
  });
  node.addEventListener('keydown', (e) => {
    const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 }[e.key];
    if (!by) return;
    e.preventDefault();
    node.scrollTop = Math.max(0, Math.min(items.length - 1, value + by)) * step();
  });
  mark();
  return {
    get value() { return value; },
    // Senza avvisare: serve quando la data cambia da un'altra parte.
    set(i) { value = i; mark(); node.scrollTop = i * step(); },
    relabel(ls) { ls.forEach((l, i) => { items[i].textContent = l; }); mark(); },
  };
}
