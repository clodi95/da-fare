// Ingrandire un'immagine: due dita per la misura, un dito per spostarla quando è grande, doppio tocco per entrare e uscire.
// Il punto sotto le dita resta fermo. Con il mouse: Ctrl+rotella e doppio clic; con la tastiera + e -.
const MAX = 8, TWICE = 2.5;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// Dove può stare l'immagine: se è più grande dello spazio lo copre, altrimenti resta al centro. at: inizio a misura normale.
export const keep = (pos, size, at, room) => (size <= room ? (room - size) / 2 - at : clamp(pos, room - size - at, -at));

export function zoomable(box, { image, changed = () => {} }) {
  let img = null, s = 1, x = 0, y = 0, base = null, from = null, tap = null, used = 0;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  function take() {
    const now = image();
    if (!now) return false;
    if (now !== img || s === 1) {
      img = now;
      img.style.transform = '';
      const b = box.getBoundingClientRect(), r = img.getBoundingClientRect();
      base = { left: r.left - b.left, top: r.top - b.top, w: r.width, h: r.height };
      s = 1; x = y = 0;
    }
    return base.w > 0;
  }
  function show(smooth) {
    const before = img.style.transform || 'none';
    img.style.transformOrigin = '0 0';
    img.style.transform = s === 1 && !x && !y ? '' : `translate(${x}px, ${y}px) scale(${s})`;
    box.style.touchAction = s > 1 ? 'none' : '';
    if (smooth && !calm.matches) img.animate([{ transform: before }, { transform: img.style.transform || 'none' }], { duration: 180, easing: 'ease-out' });
    if (s > 1.2) img.sharpen?.();
    changed(s);
  }
  const fit = () => { x = keep(x, base.w * s, base.left, box.clientWidth); y = keep(y, base.h * s, base.top, box.clientHeight); if (s === 1) x = y = 0; };
  // Porta la misura a k tenendo fermo il punto px, py (rispetto al riquadro).
  function to(k, px, py) {
    const ix = (px - base.left - x) / s, iy = (py - base.top - y) / s;
    s = k;
    x = px - base.left - ix * s;
    y = py - base.top - iy * s;
  }
  const at = (t) => { const b = box.getBoundingClientRect(); return [t.clientX - b.left, t.clientY - b.top]; };
  const mid = (e) => { const [a, b] = [...e.touches].slice(0, 2).map(at); return { d: Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1])), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; };
  const flip = (px, py) => { if (!take()) return; const k = s > 1 ? 1 : TWICE; to(k, px, py); fit(); show(true); };
  box.addEventListener('touchstart', (e) => {
    if (!image()) return;
    if (e.touches.length === 2 && take()) {
      e.preventDefault();
      from = { two: mid(e), s };
      tap = null;
      used = Date.now();
    } else if (e.touches.length === 1) {
      const p = at(e.touches[0]);
      from = s > 1 ? { one: p } : null;
      tap = { p, t: Date.now(), last: tap?.done && Date.now() - tap.done < 300 && Math.hypot(p[0] - tap.p[0], p[1] - tap.p[1]) < 40 };
    }
  }, { passive: false });
  box.addEventListener('touchmove', (e) => {
    if (tap && Math.hypot(at(e.touches[0])[0] - tap.p[0], at(e.touches[0])[1] - tap.p[1]) > 10) tap = null;
    if (!from || !img) return;
    if (e.cancelable) e.preventDefault();
    used = Date.now();
    if (from.two && e.touches.length >= 2) {
      const m = mid(e), k = clamp(from.s * m.d / from.two.d, .8, MAX * 1.2);
      x += m.x - (from.px ?? from.two.x);
      y += m.y - (from.py ?? from.two.y);
      from.px = m.x; from.py = m.y;
      to(k, m.x, m.y);
      if (s > 1) { const w = [x, y]; fit(); x = w[0] + (x - w[0]) * .6; y = w[1] + (y - w[1]) * .6; } // oltre il bordo fa resistenza
      show();
    } else if (from.one) {
      const p = at(e.touches[0]);
      x += p[0] - from.one[0];
      y += p[1] - from.one[1];
      from.one = p;
      fit();
      show();
    }
  }, { passive: false });
  const end = (e) => {
    if (from?.two) {
      used = Date.now();
      s = s < 1.08 ? 1 : Math.min(s, MAX);
      fit();
      show(true);
    }
    from = e.touches.length === 1 && s > 1 ? { one: at(e.touches[0]) } : null;
    if (!tap || e.touches.length || e.type === 'touchcancel' || Date.now() - tap.t > 250) { if (!e.touches.length) tap = null; return; }
    if (tap.last) { if (e.cancelable) e.preventDefault(); used = Date.now(); flip(...tap.p); tap = null; } else tap.done = Date.now();
  };
  box.addEventListener('touchend', end, { passive: false });
  box.addEventListener('touchcancel', end);
  let touched = 0;
  box.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') touched = Date.now(); });
  box.addEventListener('dblclick', (e) => { if (Date.now() - touched > 800) flip(...at(e)); });
  box.addEventListener('wheel', (e) => {
    if (!image() || (!e.ctrlKey && s === 1)) return;
    if (!take()) return;
    e.preventDefault();
    if (e.ctrlKey) { to(clamp(s * Math.exp(-clamp(e.deltaY, -60, 60) * .01), 1, MAX), ...at(e)); } else { x -= e.deltaX; y -= e.deltaY; }
    fit();
    show();
  }, { passive: false });
  return {
    // Vero mentre l'immagine è ingrandita o si è appena usato lo zoom: un dito di lato non cambia file.
    busy: () => s > 1 || Date.now() - used < 350,
    by(k) { if (!take()) return; to(clamp(s * k, 1, MAX), box.clientWidth / 2, box.clientHeight / 2); fit(); show(true); },
    reset() { if (img) img.style.transform = ''; img = null; s = 1; x = y = 0; from = tap = null; box.style.touchAction = ''; },
  };
}
