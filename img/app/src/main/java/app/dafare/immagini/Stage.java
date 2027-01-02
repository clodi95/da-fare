package app.dafare.immagini;

import android.animation.ValueAnimator;
import android.graphics.*;
import android.view.MotionEvent;
import android.view.View;
import android.view.animation.DecelerateInterpolator;
import java.util.*;

/** L'immagine sullo schermo, e i gesti. Le modifiche sono una matrice data alla scheda grafica: nessun pixel si ricalcola mentre si tocca. */
final class Stage extends View {

    static final int LOOK = -1, CROP = 0, TURN = 1, DRAW = 2, HIDE = 3, TEXT = 4, READ = 5, SIZE = 6;

    interface Owner {
        /** Mentre il dito si muove. */
        void live(Edit e);

        /** Il gesto è finito: una voce da annullare. */
        void done(Edit e);

        /** Scrivere una casella nuova in (x, y), o cambiare quella scelta (at). */
        void write(int at, double x, double y);

        /** È cambiata la cosa scelta, o il testo scelto. */
        void chosen();

        /** Si è ingrandito oltre i pixel dell'anteprima. */
        void blurry();
    }

    private final Ui ui;
    private final Owner owner;
    private Bitmap base, sharp; // anteprima leggibile dall'app, e quella più definita che arriva ingrandendo
    private float k; // anteprima / originale
    private Ink ink;
    private Edit e;
    private int mode = LOOK;

    // la vista: punto dell'originale al centro, gradi, scala x e y, poi riquadro (centro, lati)
    private double[] now, from, goal;
    private ValueAnimator move;
    private float zoom = 1, panX, panY;
    private final Matrix m = new Matrix(), back = new Matrix();
    private final Paint image = new Paint(Paint.FILTER_BITMAP_FLAG), line = new Paint(Paint.ANTI_ALIAS_FLAG), flat = new Paint();
    private final RectF frame = new RectF(), whole = new RectF();
    private final Path poly = new Path();

    // pennarello
    int color;
    double brush;
    private Stroke stroke;
    private boolean sizing, asked;
    private float lastX, lastY;

    // cose scelte
    int picked = -1;
    private Item live;
    Item model; // com'è una zona nuova: tipo e colore
    List<Ocr.Word> words;
    int wordA = -1, wordB = -1;

    // il gesto in corso
    private static final int NO = 0, PINCH = 1, GRIP = 2, INK = 3, PAN = 4, REFRAME = 5, NEW = 6, MOVE = 7, WORDS = 8, OVER = 9;
    private int act;
    private int side; // lati presi: 1 sinistra, 2 destra, 4 sopra, 8 sotto; 0 tutto
    private float x0, y0, midX, midY, dist;
    private boolean moved;
    private Edit start;
    private Item startItem;
    private double[] box; // riquadro nel verso in cui si vede: l, t, r, b

    Stage(Ui ui, Owner owner) {
        super(ui.c);
        this.ui = ui;
        this.owner = owner;
        line.setStyle(Paint.Style.STROKE);
        setContentDescription("Immagine");
        addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> edges());
    }

    /* ---------- cosa si vede ---------- */

    void open(Bitmap b, Edit edit) {
        base = b;
        sharp = null;
        asked = false;
        k = (float) b.getWidth() / edit.W;
        whole.set(0, 0, edit.W, edit.H);
        ink = new Ink(edit.W, edit.H, k);
        e = edit;
        now = null;
        prepare(edit);
        ink.show(edit.ink);
        show(edit, false);
    }

    /** L'anteprima più definita: anche i tratti si ridisegnano più fini. */
    void sharpen(Bitmap b) {
        sharp = b;
        ink = new Ink(e.W, e.H, (float) b.getWidth() / e.W);
        ink.show(e.ink);
        invalidate();
    }

    boolean ready() {
        return base != null;
    }

    private void prepare(Edit edit) {
        for (Item i : edit.items) veil(i);
    }

    private Item veil(Item i) {
        if (i.kind == Item.BLUR && i.cells == null) i.cells = Item.veil(i, base, k, Math.max(e.W, e.H));
        return i;
    }

    void show(Edit edit, boolean animate) {
        boolean still = e != null && edit.cx == e.cx && edit.cy == e.cy && edit.w == e.w && edit.h == e.h && edit.turns == e.turns && edit.fine == e.fine && edit.sx == e.sx && edit.sy == e.sy;
        e = edit;
        prepare(edit);
        if (ink != null && stroke == null) ink.show(edit.ink);
        if (picked >= edit.items.length) picked = -1;
        if (!still && mode != CROP) center();
        aim(animate);
    }

    void mode(int to) {
        boolean framing = mode == CROP || mode == TURN || to == CROP || to == TURN;
        mode = to;
        picked = -1;
        live = null;
        wordA = wordB = -1;
        act = NO;
        if (framing) center();
        aim(true);
        edges();
    }

    int mode() {
        return mode;
    }

    void brushing(boolean on) {
        sizing = on;
        invalidate();
    }

    private void center() {
        zoom = 1;
        panX = panY = 0;
    }

    private double[] target() {
        double edge = ui.dp(mode == CROP || mode == TURN ? 30 : 12), vw = Math.max(1, getWidth() - 2 * edge), vh = Math.max(1, getHeight() - 2 * edge);
        double w = e.w, h = e.h, ax = e.cx, ay = e.cy;
        if (mode == CROP) { // tutta l'immagine, ferma mentre si tirano i bordi
            w = 2 * (e.W * Math.abs(e.cos) + e.H * Math.abs(e.sin)) / 2;
            h = 2 * (e.W * Math.abs(e.sin) + e.H * Math.abs(e.cos)) / 2;
            ax = e.W / 2.0;
            ay = e.H / 2.0;
        }
        double z = Math.min(vw / (w * e.sx), vh / (h * e.sy));
        if (mode != CROP && mode != TURN) z = Math.min(z, ui.dp(8)); // un'immagine minuscola non diventa quattro quadratoni
        return new double[] { ax, ay, e.angle(), z * e.sx, z * e.sy, e.cx, e.cy, e.w, e.h };
    }

    private void aim(boolean animate) {
        if (e == null || getWidth() == 0) return;
        if (move != null) move.cancel();
        goal = target();
        if (now == null || !animate || Arrays.equals(now, goal)) {
            now = goal;
            invalidate();
            return;
        }
        from = now.clone();
        move = ValueAnimator.ofFloat(0, 1).setDuration(170);
        move.setInterpolator(new DecelerateInterpolator());
        move.addUpdateListener((a) -> {
            float t = (float) a.getAnimatedValue();
            double[] n = new double[from.length];
            for (int i = 0; i < n.length; i++) n[i] = t == 1 ? goal[i] : from[i] + (goal[i] - from[i]) * t;
            now = n;
            invalidate();
        });
        move.start();
    }

    @Override
    protected void onSizeChanged(int w, int h, int ow, int oh) {
        aim(ow > 0);
    }

    /** Dove si tirano i bordi, il gesto "indietro" di Android non deve partire. */
    private void edges() {
        setSystemGestureExclusionRects(mode == CROP || mode == TURN ? List.of(new Rect(0, 0, getWidth(), getHeight())) : List.of());
    }

    private double zx() {
        return now[3] * zoom;
    }

    private double zy() {
        return now[4] * zoom;
    }

    private void place() {
        float ox = getWidth() / 2f + panX, oy = getHeight() / 2f + panY;
        m.reset();
        m.postTranslate((float) -now[0], (float) -now[1]);
        m.postRotate((float) now[2]);
        m.postScale((float) zx(), (float) zy());
        m.postTranslate(ox, oy);
        float[] c = { (float) now[5], (float) now[6] };
        m.mapPoints(c);
        float w = (float) (now[7] * zx() / 2), h = (float) (now[8] * zy() / 2);
        frame.set(c[0] - w, c[1] - h, c[0] + w, c[1] + h);
    }

    /* ---------- disegno ---------- */

    @Override
    protected void onDraw(Canvas c) {
        if (now == null || base == null) return;
        place();
        boolean framing = mode == CROP || mode == TURN;
        c.save();
        if (!framing) c.clipRect(frame);
        c.concat(m);
        Bitmap b = sharp != null ? sharp : base;
        if (b.hasAlpha()) {
            flat.setColor(ui.panel);
            c.drawRect(whole, flat);
        }
        c.drawBitmap(b, null, whole, image);
        for (int i = 0; i < e.items.length; i++) if (e.items[i].hides()) shown(i).draw(c);
        if (live != null && picked < 0 && live.hides()) live.draw(c);
        ink.onto(c);
        for (int i = 0; i < e.items.length; i++) if (!e.items[i].hides()) shown(i).draw(c);
        c.restore();
        if (framing) frame(c);
        Item s = live != null ? live : picked >= 0 ? e.items[picked] : null;
        if (s != null) outline(c, s);
        if (mode == READ && words != null) marked(c);
        if (sizing || stroke != null && stroke.color == 0) ring(c);
        if (!asked && sharp == null && k < 1 && Math.max(zx(), zy()) > k * 1.35) {
            asked = true;
            post(owner::blurry);
        }
    }

    private Item shown(int i) {
        return i == picked && live != null ? live : e.items[i];
    }

    private void frame(Canvas c) {
        flat.setColor(ui.dark ? 0xb010161d : 0xb0e8edf3);
        c.drawRect(0, 0, getWidth(), frame.top, flat);
        c.drawRect(0, frame.bottom, getWidth(), getHeight(), flat);
        c.drawRect(0, frame.top, frame.left, frame.bottom, flat);
        c.drawRect(frame.right, frame.top, getWidth(), frame.bottom, flat);
        line.setColor(0x66ffffff);
        line.setStrokeWidth(ui.dp(1));
        for (int i = 1; i < 3; i++) {
            float x = frame.left + frame.width() * i / 3, y = frame.top + frame.height() * i / 3;
            c.drawLine(x, frame.top, x, frame.bottom, line);
            c.drawLine(frame.left, y, frame.right, y, line);
        }
        line.setColor(0x66000000);
        line.setStrokeWidth(ui.dp(3));
        c.drawRect(frame, line);
        line.setColor(-1);
        line.setStrokeWidth(ui.dp(1.5f));
        c.drawRect(frame, line);
        if (mode != CROP) return;
        float n = Math.min(ui.dp(22), Math.min(frame.width(), frame.height()) / 3), o = ui.dp(1.5f);
        line.setStrokeWidth(ui.dp(4));
        for (int i = 0; i < 4; i++) {
            float x = i % 2 == 0 ? frame.left - o : frame.right + o, y = i < 2 ? frame.top - o : frame.bottom + o, dx = i % 2 == 0 ? n : -n, dy = i < 2 ? n : -n;
            c.drawLine(x, y, x + dx, y, line);
            c.drawLine(x, y, x, y + dy, line);
        }
        float mx = frame.centerX(), my = frame.centerY();
        c.drawLine(mx - n / 2, frame.top - o, mx + n / 2, frame.top - o, line);
        c.drawLine(mx - n / 2, frame.bottom + o, mx + n / 2, frame.bottom + o, line);
        c.drawLine(frame.left - o, my - n / 2, frame.left - o, my + n / 2, line);
        c.drawLine(frame.right + o, my - n / 2, frame.right + o, my + n / 2, line);
    }

    /** Gli angoli sullo schermo: alto sx, alto dx, basso sx, basso dx. */
    private float[] corners(Item i) {
        float[] p = new float[8];
        for (int n = 0; n < 4; n++) {
            double[] q = i.back(n % 2 == 0 ? -i.w / 2 : i.w / 2, n < 2 ? -i.h / 2 : i.h / 2);
            p[2 * n] = (float) q[0];
            p[2 * n + 1] = (float) q[1];
        }
        m.mapPoints(p);
        return p;
    }

    private void outline(Canvas c, Item i) {
        float[] p = corners(i);
        poly.rewind();
        poly.moveTo(p[0], p[1]);
        poly.lineTo(p[2], p[3]);
        poly.lineTo(p[6], p[7]);
        poly.lineTo(p[4], p[5]);
        poly.close();
        line.setColor(ui.accent);
        line.setStrokeWidth(ui.dp(2));
        c.drawPath(poly, line);
        if (picked < 0) return;
        for (int n = 0; n < 8; n += 2) {
            flat.setAntiAlias(true);
            flat.setColor(-1);
            c.drawCircle(p[n], p[n + 1], ui.dp(8), flat);
            flat.setColor(ui.accent);
            c.drawCircle(p[n], p[n + 1], ui.dp(6), flat);
            flat.setAntiAlias(false);
        }
    }

    private void marked(Canvas c) {
        int a = Math.min(wordA, wordB), b = Math.max(wordA, wordB);
        c.save();
        c.concat(m);
        flat.setAntiAlias(true);
        for (int i = 0; i < words.size(); i++) {
            float[] p = words.get(i).at;
            poly.rewind();
            poly.moveTo(p[0], p[1]);
            for (int n = 2; n < 8; n += 2) poly.lineTo(p[n], p[n + 1]);
            poly.close();
            flat.setColor(a >= 0 && i >= a && i <= b ? 0x802b6bff : 0x2e2b6bff);
            c.drawPath(poly, flat);
        }
        flat.setAntiAlias(false);
        c.restore();
    }

    /** Quanto è grande la punta, sull'immagine: al centro mentre si sceglie, sotto il dito mentre si cancella. */
    private void ring(Canvas c) {
        float x = sizing ? getWidth() / 2f : lastX, y = sizing ? getHeight() / 2f : lastY, rx = (float) (brush * zx() / 2), ry = (float) (brush * zy() / 2);
        RectF r = new RectF(x - rx, y - ry, x + rx, y + ry);
        if (color != 0 && stroke == null) {
            flat.setAntiAlias(true);
            flat.setColor(color);
            c.drawOval(r, flat);
            flat.setAntiAlias(false);
        }
        line.setColor(0x99000000);
        line.setStrokeWidth(ui.dp(3));
        c.drawOval(r, line);
        line.setColor(-1);
        line.setStrokeWidth(ui.dp(1.5f));
        c.drawOval(r, line);
    }

    /* ---------- gesti ---------- */

    private double[] source(float x, float y) {
        m.invert(back);
        float[] p = { x, y };
        back.mapPoints(p);
        return new double[] { p[0], p[1] };
    }

    @Override
    public boolean onTouchEvent(MotionEvent v) {
        if (now == null || base == null) return false;
        float x = v.getX(), y = v.getY();
        switch (v.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                if (move != null) move.end();
                place();
                x0 = lastX = x;
                y0 = lastY = y;
                moved = false;
                start = e;
                down(x, y);
                if (act == INK) requestUnbufferedDispatch(v); // i punti arrivano appena letti, senza aspettare il fotogramma
                invalidate();
                return true;
            case MotionEvent.ACTION_POINTER_DOWN:
                if (v.getPointerCount() == 2 && act != OVER) second(v);
                return true;
            case MotionEvent.ACTION_MOVE:
                if (act == PINCH) pinch(v); else if (act == INK) ink(v); else if (act != NO && act != OVER) {
                    if (!moved && Math.hypot(x - x0, y - y0) < ui.dp(act == GRIP && mode == CROP ? 2 : 7)) return true;
                    moved = true;
                    drag(x, y);
                    lastX = x;
                    lastY = y;
                }
                return true;
            case MotionEvent.ACTION_POINTER_UP:
                if (act == PINCH) {
                    if (mode == TURN) finish();
                    act = OVER; // il dito che resta non disegna
                }
                return true;
            case MotionEvent.ACTION_UP:
                up(x, y);
                return true;
            case MotionEvent.ACTION_CANCEL:
                abort();
                act = NO;
                return true;
            default:
                return true;
        }
    }

    private void down(float x, float y) {
        act = zoom > 1 ? PAN : MOVE;
        side = 0;
        live = null;
        if (mode == TURN) {
            act = REFRAME;
            start = e = e.frame(e.cx, e.cy, e.w, e.h);
        } else if (mode == CROP) {
            act = NO;
            float near = ui.dp(28), l = Math.abs(x - frame.left), r = Math.abs(x - frame.right), t = Math.abs(y - frame.top), b = Math.abs(y - frame.bottom);
            if (x > frame.left - near && x < frame.right + near && y > frame.top - near && y < frame.bottom + near) {
                act = GRIP;
                // In un riquadro piccolo il centro resta per spostarlo.
                float nx = Math.min(near, Math.max(ui.dp(10), frame.width() / 3)), ny = Math.min(near, Math.max(ui.dp(10), frame.height() / 3));
                if (l < r ? l < near && (x < frame.left || l < nx) : r < near && (x > frame.right || r < nx)) side |= l < r ? 1 : 2;
                if (t < b ? t < near && (y < frame.top || t < ny) : b < near && (y > frame.bottom || b < ny)) side |= t < b ? 4 : 8;
                double qx = e.cos * e.cx - e.sin * e.cy, qy = e.sin * e.cx + e.cos * e.cy;
                box = new double[] { qx - e.w / 2, qy - e.h / 2, qx + e.w / 2, qy + e.h / 2 };
            } else if (zoom > 1) act = PAN;
        } else if (mode == DRAW) {
            act = INK;
            stroke = new Stroke(color, (float) brush);
            point(x, y);
        } else if (mode == HIDE || mode == TEXT) {
            act = mode == HIDE ? NEW : PAN;
            if (picked >= 0) {
                float[] p = corners(e.items[picked]);
                float best = ui.dp(26);
                boolean in = hit(e.items[picked], x, y, 0);
                float tall = (float) Math.hypot(p[4] - p[0], p[5] - p[1]), wide = (float) Math.hypot(p[2] - p[0], p[3] - p[1]);
                for (int n = 0; n < 4; n++) {
                    float d = (float) Math.hypot(x - p[2 * n], y - p[2 * n + 1]);
                    if (d < best && (!in || d < ui.dp(12) || Math.min(tall, wide) > ui.dp(64))) {
                        best = d;
                        side = (n % 2 == 0 ? 1 : 2) | (n < 2 ? 4 : 8);
                        act = GRIP;
                    }
                }
            }
            int at = act == GRIP ? picked : find(x, y);
            if (at >= 0) {
                if (act != GRIP) act = MOVE;
                startItem = e.items[at];
                if (at != picked && act == MOVE) side = -1 - at; // si sceglie appena si muove, o alzando il dito
            }
        } else if (mode == READ) act = words != null && !words.isEmpty() && nearest(x, y, ui.dp(24)) >= 0 ? WORDS : PAN;
    }

    private boolean hit(Item i, float x, float y, float near) {
        double[] p = source(x, y), l = i.local(p[0], p[1]);
        return Math.abs(l[0]) <= i.w / 2 + near / zx() && Math.abs(l[1]) <= i.h / 2 + near / zy();
    }

    /** La zona o la casella sotto il dito, tra quelle dello strumento. */
    private int find(float x, float y) {
        if (picked >= 0 && hit(e.items[picked], x, y, ui.dp(6))) return picked;
        for (int i = e.items.length - 1; i >= 0; i--) if ((mode == LOOK || e.items[i].hides() == (mode == HIDE)) && hit(e.items[i], x, y, ui.dp(6))) return i;
        return -1;
    }

    private void second(MotionEvent v) {
        if (act == INK && stroke != null) {
            // Il secondo dito vuol dire ingrandire: il segno appena cominciato non conta.
            RectF b = stroke.box();
            if (Math.hypot(b.width(), b.height()) * zx() > ui.dp(40) + stroke.size * 1.5 * zx()) {
                finish();
                act = OVER;
                return;
            }
        }
        if (mode != TURN) abort();
        act = PINCH;
        measure(v);
    }

    private void measure(MotionEvent v) {
        midX = (v.getX(0) + v.getX(1)) / 2;
        midY = (v.getY(0) + v.getY(1)) / 2;
        dist = (float) Math.max(ui.dp(20), Math.hypot(v.getX(0) - v.getX(1), v.getY(0) - v.getY(1)));
    }

    private void pinch(MotionEvent v) {
        if (v.getPointerCount() < 2) return;
        float ox = midX, oy = midY, od = dist;
        measure(v);
        float f = dist / od;
        if (mode == TURN) {
            reframe(midX - ox, midY - oy, f);
            return;
        }
        float most = (float) Math.max(4, ui.dp(10) / Math.min(now[3], now[4])), z = Math.max(1, Math.min(most, zoom * f));
        f = z / zoom;
        float cx = getWidth() / 2f, cy = getHeight() / 2f;
        panX = midX - cx - (ox - cx - panX) * f;
        panY = midY - cy - (oy - cy - panY) * f;
        zoom = z;
        hold();
        invalidate();
    }

    /** L'immagine ingrandita non esce dallo schermo. */
    private void hold() {
        double w = now[7], h = now[8];
        if (mode == CROP) {
            w = e.W * Math.abs(e.cos) + e.H * Math.abs(e.sin);
            h = e.W * Math.abs(e.sin) + e.H * Math.abs(e.cos);
        }
        float x = (float) Math.max(0, (w * zx() - getWidth()) / 2 + ui.dp(30)), y = (float) Math.max(0, (h * zy() - getHeight()) / 2 + ui.dp(30));
        if (zoom == 1) x = y = 0;
        panX = Math.max(-x, Math.min(x, panX));
        panY = Math.max(-y, Math.min(y, panY));
    }

    private void reframe(float dx, float dy, float f) {
        double w = Math.max(8, e.w / f), h = w * e.h / e.w, x = e.reachX(w, h), y = e.reachY(w, h), s = Math.min(1, Math.min(e.W / 2.0 / x, e.H / 2.0 / y));
        w *= s;
        h *= s;
        x *= s;
        y *= s;
        double ux = dx / now[3], uy = dy / now[4];
        double cx = e.cx - (e.cos * ux + e.sin * uy), cy = e.cy - (-e.sin * ux + e.cos * uy);
        e = e.frame(Math.max(x, Math.min(e.W - x, cx)), Math.max(y, Math.min(e.H - y, cy)), w, h);
        moved = true;
        aim(false);
        owner.live(e);
    }

    private void drag(float x, float y) {
        if (act == PAN || act == MOVE && side == 0 && startItem == null) {
            panX += x - lastX;
            panY += y - lastY;
            hold();
            invalidate();
        } else if (act == REFRAME) reframe(x - lastX, y - lastY, 1);
        else if (act == GRIP && mode == CROP) crop(x - x0, y - y0);
        else if (act == NEW) {
            if (picked >= 0) pick(-1);
            live = veil(zone(x0, y0, x, y));
            invalidate();
        } else if (act == WORDS) {
            if (wordA < 0 || lastX == x0 && lastY == y0) wordA = nearest(x0, y0, Float.MAX_VALUE);
            wordB = nearest(x, y, Float.MAX_VALUE);
            owner.chosen();
            invalidate();
        } else if (startItem != null) {
            if (side < 0) {
                pick(-1 - side);
                side = 0;
            }
            live = veil(act == MOVE ? moved(x, y) : pulled(x, y));
            invalidate();
        }
    }

    /** La zona tra due punti dello schermo, dritta come si vede. */
    private Item zone(float x0, float y0, float x1, float y1) {
        double[] c = source((x0 + x1) / 2, (y0 + y1) / 2);
        return new Item(model.kind, model.color, 0, 0, c[0], c[1], Math.max(2, Math.abs(x1 - x0) / zx()), Math.max(2, Math.abs(y1 - y0) / zy()), -e.angle(), 0, "");
    }

    private Item moved(float x, float y) {
        double[] a = source(x0, y0), b = source(x, y);
        // Il centro resta sull'immagine: una casella trascinata fuori non si ritroverebbe più.
        return carry(startItem, Math.max(0, Math.min(e.W, startItem.cx + b[0] - a[0])), Math.max(0, Math.min(e.H, startItem.cy + b[1] - a[1])), startItem.w, startItem.h);
    }

    private static Item carry(Item i, double cx, double cy, double w, double h) {
        return i.at(cx, cy, w, h);
    }

    private Item pulled(float x, float y) {
        Item i = startItem;
        double[] a = source(x0, y0), b = source(x, y), p = i.local(a[0], a[1]), q = i.local(b[0], b[1]);
        double dx = q[0] - p[0], dy = q[1] - p[1], l = -i.w / 2, r = -l, t = -i.h / 2, d = -t, least = i.kind == Item.TEXT ? i.size * 1.8 : 4;
        if ((side & 1) != 0) l = Math.min(r - least, l + dx); else r = Math.max(l + least, r + dx);
        if (i.kind == Item.TEXT) { // conta la larghezza: l'altezza la decide il testo
            double[] c = i.back((l + r) / 2, 0);
            return i.at(c[0], c[1], r - l, i.h).snug();
        }
        if ((side & 4) != 0) t = Math.min(d - least, t + dy); else d = Math.max(t + least, d + dy);
        double[] c = i.back((l + r) / 2, (t + d) / 2);
        return i.at(c[0], c[1], r - l, d - t);
    }

    private void crop(float px, float py) {
        double dx = px / zx(), dy = py / zy();
        if (side == 0) {
            double x = e.reachX(start.w, start.h), y = e.reachY(start.w, start.h);
            e = start.frame(Math.max(x, Math.min(e.W - x, start.cx + e.cos * dx + e.sin * dy)), Math.max(y, Math.min(e.H - y, start.cy - e.sin * dx + e.cos * dy)), start.w, start.h);
        } else {
            double qx = e.cos * start.cx - e.sin * start.cy, qy = e.sin * start.cx + e.cos * start.cy;
            double l = qx - start.w / 2, t = qy - start.h / 2, r = qx + start.w / 2, b = qy + start.h / 2, leastX = Math.min(start.w, Math.max(4, ui.dp(20) / zx())), leastY = Math.min(start.h, Math.max(4, ui.dp(20) / zy()));
            if ((side & 1) != 0) l = Math.min(r - leastX, l + dx);
            if ((side & 2) != 0) r = Math.max(l + leastX, r + dx);
            if ((side & 4) != 0) t = Math.min(b - leastY, t + dy);
            if ((side & 8) != 0) b = Math.max(t + leastY, b + dy);
            toward(l, box[1], r, box[3]); // un asse alla volta: contro un bordo si scivola lungo l'altro
            toward(box[0], t, box[2], b);
            e = framed(box);
        }
        aim(false);
        owner.live(e);
    }

    private Edit framed(double[] q) {
        double x = (q[0] + q[2]) / 2, y = (q[1] + q[3]) / 2;
        return e.frame(e.cos * x + e.sin * y, -e.sin * x + e.cos * y, q[2] - q[0], q[3] - q[1]);
    }

    private void toward(double l, double t, double r, double b) {
        double[] want = { l, t, r, b }, was = box.clone();
        double lo = 0, hi = 1;
        for (int i = 0; i < 24; i++) {
            double f = i == 0 ? 1 : (lo + hi) / 2;
            double[] q = new double[4];
            for (int n = 0; n < 4; n++) q[n] = was[n] + (want[n] - was[n]) * f;
            double x = (q[0] + q[2]) / 2, y = (q[1] + q[3]) / 2;
            if (e.fits(e.cos * x + e.sin * y, -e.sin * x + e.cos * y, q[2] - q[0], q[3] - q[1])) {
                box = q;
                lo = f;
                if (i == 0) return;
            } else hi = f;
        }
    }

    /** Un'immagine dritta si taglia su pixel interi: salvando non si ricalcola niente. */
    static Edit snap(Edit e) {
        double qx = e.cos * e.cx - e.sin * e.cy, qy = e.sin * e.cx + e.cos * e.cy;
        if (e.fine != 0) return e;
        double l = Math.rint(qx - e.w / 2), t = Math.rint(qy - e.h / 2), r = Math.max(l + 1, Math.rint(qx + e.w / 2)), b = Math.max(t + 1, Math.rint(qy + e.h / 2));
        double x = (l + r) / 2, y = (t + b) / 2;
        return e.frame(e.cos * x + e.sin * y, -e.sin * x + e.cos * y, r - l, b - t);
    }

    private void ink(MotionEvent v) {
        for (int i = 0; i < v.getHistorySize(); i++) point(v.getHistoricalX(i), v.getHistoricalY(i));
        point(v.getX(), v.getY());
        invalidate();
    }

    private void point(float x, float y) {
        if (stroke == null || stroke.n > 0 && Math.hypot(x - lastX, y - lastY) < 1.5) return;
        lastX = x;
        lastY = y;
        double[] p = source(x, y);
        stroke.add((float) p[0], (float) p[1]);
        ink.draw(stroke, stroke.n - 1);
    }

    private void up(float x, float y) {
        int was = act;
        if (was == NO || was == OVER || was == PINCH) {
            act = NO;
            return;
        }
        if (was == INK || moved) {
            finish();
            return;
        }
        act = NO;
        if (mode == READ && was == WORDS) {
            int w = nearest(x, y, Float.MAX_VALUE);
            boolean same = wordA == w && wordB == w;
            wordA = wordB = same ? -1 : w;
            owner.chosen();
        } else if (mode == READ && words != null) {
            wordA = wordB = -1;
            owner.chosen();
        } else if (mode == HIDE || mode == TEXT) {
            int at = find(x, y);
            if (at >= 0 && at == picked && mode == TEXT) owner.write(at, 0, 0);
            else if (at >= 0) pick(at);
            else if (picked >= 0) pick(-1);
            else if (mode == TEXT && frame.contains(x, y)) {
                double[] p = source(x, y);
                owner.write(-1, p[0], p[1]);
            }
        }
        startItem = null;
        invalidate();
    }

    /** Il gesto è finito bene. */
    private void finish() {
        int was = act;
        act = NO;
        startItem = null;
        if (was == INK) {
            Stroke s = stroke;
            stroke = null;
            if (s == null) return;
            Edit n = e.plus(s);
            ink.end(s, n.ink);
            e = n;
            owner.done(n);
        } else if (live != null) {
            Item i = live;
            live = null;
            boolean fresh = picked < 0;
            if (fresh && Math.min(i.w * zx(), i.h * zy()) < ui.dp(6)) return;
            e = e.put(picked, i);
            if (fresh) picked = e.items.length - 1;
            owner.done(e);
            owner.chosen();
        } else if (mode == CROP && was == GRIP) {
            e = snap(e);
            aim(false);
            owner.done(e);
        } else if (mode == TURN) {
            e = snap(e);
            aim(true);
            owner.done(e);
        }
        invalidate();
    }

    /** Il gesto non vale più: si torna a com'era. */
    private void abort() {
        if (stroke != null) {
            ink.drop(stroke);
            stroke = null;
        }
        live = null;
        startItem = null;
        if (e != start && start != null) {
            e = start;
            aim(false);
            owner.live(e);
        }
        invalidate();
    }

    void pick(int at) {
        if (at == picked) return;
        picked = at;
        live = null;
        owner.chosen();
        invalidate();
    }

    /** La parola più vicina, o -1 se è più lontana di far (pixel dello schermo). */
    private int nearest(float x, float y, float far) {
        int at = -1;
        double best = far;
        double[] p = source(x, y);
        for (int i = 0; i < words.size(); i++) {
            float[] q = words.get(i).at;
            // Distanza dal parallelogramma, nelle sue coordinate.
            double ux = q[2] - q[0], uy = q[3] - q[1], vx = q[6] - q[0], vy = q[7] - q[1], lu = Math.max(1e-3, Math.hypot(ux, uy)), lv = Math.max(1e-3, Math.hypot(vx, vy));
            double a = ((p[0] - q[0]) * ux + (p[1] - q[1]) * uy) / lu, b = ((p[0] - q[0]) * vx + (p[1] - q[1]) * vy) / lv;
            double d = Math.hypot(Math.max(0, Math.max(-a, a - lu)), 2 * Math.max(0, Math.max(-b, b - lv))) * zx(); // prima la riga giusta, poi la parola
            if (d < best) {
                best = d;
                at = i;
            }
        }
        return at;
    }
}
