// Dimensione della griglia: con due dita cresce e cala in modo continuo, alzandole si ferma al numero di colonne più vicino.
// Resta ferma sotto le dita la casella da cui si è partiti. Vale anche Ctrl+rotella (e il trackpad), e step(±1) per i tasti.
const MIN = 54; // px: caselle più piccole non si toccano bene
export const gapOf = (n) => (n > 3 ? 6 : 12);
export const sizeOf = (width, n) => (width - gapOf(n) * (n - 1)) / n;
export const most = (width) => { let n = 1; while (n < 12 && sizeOf(width, n + 1) >= MIN) n++; return n; };
// Le colonne più vicine alla grandezza voluta. Per cambiare serve un piccolo margine, così sul confine non trema.
export function nearest(width, size, now) {
  const far = (n) => Math.abs(Math.log(size / sizeOf(width, n)));
  let best = now;
  for (let n = 1; n <= most(width); n++) if (far(n) < far(best) - .03) best = n;
  return best;
}

export function resizable(scroller, list, { start, changed }) {
  let n = 0, size = 0, hold = null, settling = null, wheel = 0, quiet = 0;
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), width = () => list.clientWidth;
  const put = (k) => { n = k; list.style.setProperty('--n', k); list.style.setProperty('--gap', `${gapOf(k)}px`); list.dataset.n = k; };
  // Le caselle sullo schermo, senza misurarle tutte.
  const seen = () => {
    const all = list.children, view = scroller.getBoundingClientRect();
    let a = 0, b = all.length;
    while (a < b) { const m = (a + b) >> 1; if (all[m].getBoundingClientRect().bottom < view.top) a = m + 1; else b = m; }
    const out = [];
    for (let i = Math.max(0, a - n); i < all.length && out.length < 200; i++) { if (all[i].getBoundingClientRect().top > view.bottom) break; out.push(all[i]); }
    return out;
  };
  function grab(x, y) {
    settling?.cancel();
    settling = null;
    const near = (li) => { const r = li.getBoundingClientRect(); return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)); };
    const li = seen().reduce((a, b) => (!a || near(b) < near(a) ? b : a), null);
    if (!li) return false;
    const r = li.getBoundingClientRect();
    hold = { li, fy: Math.min(1, Math.max(0, (y - r.top) / r.height)) };
    size = sizeOf(width(), n);
    return true;
  }
  // Mette la casella tenuta sotto il punto (x, y), con la lista scalata per le misure intermedie.
  function place(x, y) {
    const s = size / sizeOf(width(), n), at = hold.li.offsetTop + hold.fy * hold.li.offsetHeight;
    list.style.transform = '';
    const top = () => list.getBoundingClientRect().top + at;
    scroller.scrollTop += top() - y;
    const rest = y - top(); // all'inizio e alla fine dell'elenco lo scorrimento non basta
    list.style.transformOrigin = `${x - list.getBoundingClientRect().left}px ${at}px`;
    list.style.transform = Math.abs(s - 1) < .001 && Math.abs(rest) < 1 ? '' : `translateY(${rest}px) scale(${s})`;
    return s;
  }
  function move(want, x, y) {
    const w = width();
    size = Math.min(sizeOf(w, 1) * 1.12, Math.max(sizeOf(w, most(w)) * .85, want));
    const k = nearest(w, size, n);
    if (k === n) return void place(x, y);
    const was = calm.matches ? [] : seen().map((li) => [li, li.getBoundingClientRect()]);
    put(k);
    for (const [li] of was) for (const a of li.getAnimations()) a.cancel();
    const s = place(x, y), now = was.map(([li]) => li.getBoundingClientRect());
    // Ogni casella scivola da dov'era al posto nuovo.
    was.forEach(([li, r], i) => li.animate([{ transformOrigin: '0 0', transform: `translate(${(r.left - now[i].left) / s}px, ${(r.top - now[i].top) / s}px) scale(${r.width / now[i].width})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 200, easing: 'ease-out' }));
  }
  function end() {
    if (!hold) return;
    hold = null;
    size = sizeOf(width(), n);
    quiet = Date.now() + 350;
    const from = list.style.transform;
    list.style.transform = '';
    if (from && !calm.matches) settling = list.animate([{ transform: from }, { transform: 'none' }], { duration: 180, easing: 'ease-out' });
    changed(n);
  }
  const two = (e) => { const [a, b] = e.touches; return { d: Math.max(20, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }; };
  let from = null;
  scroller.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 2) { from = null; return end(); }
    if (e.cancelable) e.preventDefault();
    const t = two(e);
    from = grab(t.x, t.y) ? { d: t.d, size } : null;
  }, { passive: false });
  scroller.addEventListener('touchmove', (e) => {
    if (!from || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    const t = two(e);
    move(from.size * t.d / from.d, t.x, t.y);
  }, { passive: false });
  for (const t of ['touchend', 'touchcancel']) scroller.addEventListener(t, () => { from = null; end(); });
  scroller.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    if (!hold && !grab(e.clientX, e.clientY)) return;
    move(size * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * .008), e.clientX, e.clientY);
    clearTimeout(wheel);
    wheel = setTimeout(end, 180);
  }, { passive: false });
  // Alzando le dita non si deve anche togliere una spunta.
  scroller.addEventListener('click', (e) => { if (Date.now() < quiet && e.target.closest('li')) { e.preventDefault(); e.stopPropagation(); } }, true);
  const fit = () => { if (width() && !hold) put(Math.min(most(width()), Math.max(1, start(width())))); };
  new ResizeObserver(() => { const w = width(); if (w && w !== fit.w) { fit.w = w; fit(); changed(n, true); } }).observe(list);
  return {
    fit,
    limits: () => ({ bigger: n > 1, smaller: n < most(width()) }),
    step(by) {
      const k = n - by, v = scroller.getBoundingClientRect(), x = v.left + v.width / 2, y = v.top + v.height / 2;
      if (k < 1 || k > most(width()) || !grab(x, y)) return;
      move(sizeOf(width(), k), x, y);
      end();
      quiet = 0;
    },
  };
}
