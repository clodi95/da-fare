// Verso l'alto chiama up(), se sotto non c'è altro da scorrere.
// Trascinare verso il basso chiude una finestra, che segue il dito. Solo se ciò che si tocca è già in cima e can() lo permette.
const FAR = 110, FAST = .6; // px, px al ms
export function droppable(dialog, body, { can, close, up }) {
  let from = null, on = false, rise = 0, flat = false, dy = 0, last = null;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const back = () => { const was = dialog.style.transform; dialog.style.transform = ''; if (on && was && !calm.matches) dialog.animate([{ transform: was }, { transform: 'none' }], { duration: 160, easing: 'ease-out' }); from = null; on = false; dy = 0; };
  dialog.addEventListener('touchstart', (e) => {
    rise = 0;
    if (e.touches.length > 1) return back();
    const t = e.touches[0];
    from = e.target !== dialog && !e.target.closest('input') && can() && !(body.contains(e.target) && body.scrollTop > 0) ? [t.clientX, t.clientY] : null;
    flat = body.contains(e.target) && body.scrollHeight <= body.clientHeight + 2;
    last = [t.clientY, e.timeStamp, 0];
  }, { passive: true });
  dialog.addEventListener('touchmove', (e) => {
    if (!from) return;
    const t = e.touches[0], x = t.clientX - from[0], y = t.clientY - from[1];
    if (!on) {
      if (Math.hypot(x, y) < 8) { if (Math.abs(y) > Math.abs(x) && (y > 0 || flat) && e.cancelable) e.preventDefault(); return; } // prima che il browser lo prenda per uno scorrimento
      if (flat && -y > 1.5 * Math.abs(x) && e.cancelable) { e.preventDefault(); rise = -y; return; }
      if (y < 1.5 * Math.abs(x) || !e.cancelable) { from = null; return; }
      on = true;
    }
    if (e.cancelable) e.preventDefault();
    dy = Math.max(0, y);
    const ms = Math.max(1, e.timeStamp - last[1]);
    last = [t.clientY, e.timeStamp, (t.clientY - last[0]) / ms];
    dialog.style.transform = `translateY(${dy}px)`;
  }, { passive: false });
  dialog.addEventListener('touchend', (e) => {
    if (!on) { if (from && rise > 50) { e.preventDefault(); up(); } from = null; rise = 0; return; }
    if (e.cancelable) e.preventDefault(); // niente clic su ciò che stava sotto il dito
    const fast = last[2] > FAST && e.timeStamp - last[1] < 80 && dy > 30;
    if (dy < FAR && !fast) return back();
    const was = dialog.style.transform, end = () => { dialog.style.transform = ''; close(); };
    from = null; on = false; dy = 0;
    if (calm.matches) return end();
    dialog.animate([{ transform: was }, { transform: `translateY(${innerHeight}px)` }], { duration: 160, easing: 'ease-in' }).finished.then(end, end);
  }, { passive: false });
  dialog.addEventListener('touchcancel', back);
}
