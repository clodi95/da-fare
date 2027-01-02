package app.dafare.pdf;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.*;
import android.view.*;
import java.util.Objects;

/** Una pagina a tutto schermo: due dita per ingrandire, di lato per cambiare pagina. Con cut() si ritaglia. */
final class PageView extends View {

    interface Steps {
        /** false se non c'è un'altra pagina da quella parte. */
        boolean step(int by);
    }

    /** Chi annota: riceve il dito, in punti dello schermo. Con due dita si ingrandisce e si sposta sempre. */
    interface Pen {
        /** false: il gesto serve a muoversi nella pagina. */
        boolean down(float x, float y);

        void move(float x, float y);

        void up();

        void cancel();

        void tap(float x, float y);
    }

    private static final Paint smooth = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final Ui ui;
    private final Steps steps;
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Matrix m = new Matrix(), back = new Matrix();
    private final RectF box = new RectF(), seen = new RectF();
    private final Path shade = new Path();
    private Render render;
    private Doc.Page page;
    private Bitmap image, sharp;
    private RectF sharpAt;
    private float zoom = 1, tx, ty, slide;
    private ValueAnimator moving;
    private float[] cut; // l, t, r, b mentre si ritaglia, altrimenti null
    private int grip = 0; // lati presi: 1 sinistra, 2 alto, 4 destra, 8 basso
    private final float[] last = new float[2];
    private Pen pen;
    private Mark chosen, live; // quella scelta, e come diventa mentre la si muove
    private boolean drawing, two; // il dito annota; ci sono, o c'erano, due dita
    private float midX, midY;
    private final ScaleGestureDetector pinch;
    private final GestureDetector touch;
    private final Runnable sharpen = this::sharpen;

    PageView(Context c, Ui ui, Steps steps) {
        super(c);
        this.ui = ui;
        this.steps = steps;
        stroke.setStyle(Paint.Style.STROKE);
        pinch = new ScaleGestureDetector(c, new ScaleGestureDetector.SimpleOnScaleGestureListener() {
            @Override
            public boolean onScale(ScaleGestureDetector d) {
                zoomTo(zoom * d.getScaleFactor(), d.getFocusX(), d.getFocusY());
                return true;
            }
        });
        touch = new GestureDetector(c, new GestureDetector.SimpleOnGestureListener() {
            @Override
            public boolean onDown(MotionEvent e) {
                if (moving != null) moving.cancel();
                return true;
            }

            @Override
            public boolean onScroll(MotionEvent a, MotionEvent b, float dx, float dy) {
                if (pinch.isInProgress() || b.getPointerCount() > 1) return true;
                if (zoom > 1.01f) {
                    tx -= dx;
                    ty -= dy;
                    clamp();
                    later();
                } else slide -= dx;
                invalidate();
                return true;
            }

            @Override
            public boolean onFling(MotionEvent a, MotionEvent b, float vx, float vy) {
                if (zoom <= 1.01f && Math.abs(vx) > ui.dp(500) && Math.abs(vx) > Math.abs(vy) && vx * slide > 0) go(vx < 0 ? 1 : -1);
                return true;
            }

            @Override
            public boolean onSingleTapUp(MotionEvent e) {
                if (pen != null && !two) pen.tap(e.getX(), e.getY());
                return true;
            }

            @Override
            public boolean onDoubleTap(MotionEvent e) {
                if (pen != null) return true;
                float to = zoom > 1.01f ? 1 : 2.5f, from = zoom, x = e.getX(), y = e.getY();
                animate(0, 1, 180, (v) -> zoomTo(from + (to - from) * v, x, y));
                return true;
            }
        });
    }

    void show(Render r, Doc.Page p) {
        boolean same = render == r && page != null && page.src == p.src;
        if (!same) image = null;
        render = r;
        page = p;
        unsharp();
        zoom = 1;
        tx = ty = 0;
        load();
        invalidate();
    }

    /** Mostra già questa pagina, al più con altre annotazioni? */
    boolean shows(Render r, Doc.Page p) {
        return cut == null && page != null && render == r && image != null && page.src == p.src && page.rot == p.rot && Objects.equals(page.crop, p.crop);
    }

    /** La stessa pagina con altre annotazioni, senza perdere l'ingrandimento. r: se il file da disegnare è cambiato. */
    void update(Render r, Doc.Page p) {
        boolean other = render != r;
        render = r;
        page = p;
        if (other) {
            load();
            later();
        }
        invalidate();
    }

    void pen(Pen p) {
        pen = p;
        chosen = live = null;
        drawing = false;
        invalidate();
    }

    /* ---------- per chi annota ---------- */

    void edit(Mark chosen, Mark live) {
        this.chosen = chosen;
        this.live = live;
        invalidate();
    }

    float wide() {
        return render.wide(page.src);
    }

    float high() {
        return render.high(page.src);
    }

    /** Da punti dello schermo a punti della pagina com'è nel file. */
    float[] toPage(float x, float y) {
        place();
        float[] p = { x, y };
        back.mapPoints(p);
        return p;
    }

    float toScreen(float points) {
        place();
        return m.mapRadius(points);
    }

    RectF onScreen(Mark k) {
        place();
        RectF r = new RectF(k.at[0] * wide(), k.at[1] * high(), k.at[2] * wide(), k.at[3] * high());
        if (k.kind != Mark.TEXT) {
            r.set(k.at[0] * wide(), k.at[1] * high(), k.at[0] * wide(), k.at[1] * high());
            for (int i = 2; i < k.at.length; i += 2) r.union(k.at[i] * wide(), k.at[i + 1] * high());
        }
        m.mapRect(r);
        return r;
    }

    private int side() {
        // Una misura sola per telefono: passare da una pagina all'altra usa quelle già pronte.
        return Math.min(2400, Math.max(getResources().getDisplayMetrics().widthPixels, getResources().getDisplayMetrics().heightPixels));
    }

    private void load() {
        render.drop(this);
        Render r = render;
        int src = page.src;
        Bitmap had = r.cached(src, side());
        if (had != null) image = had;
        else r.want(this, src, side(), true, (b) -> {
            if (render != r || page.src != src) return;
            if (b != null) image = b;
            invalidate();
        });
    }

    /** Prepara una pagina vicina. */
    void ahead(int src) {
        if (render.cached(src, side()) == null) render.want(this, src, side(), true, (b) -> {});
    }

    void stop() {
        if (render != null) render.drop(this);
        removeCallbacks(sharpen);
        unsharp();
        image = null;
    }

    /* ---------- ritaglio ---------- */

    void cut(Doc.Crop from) {
        cut = from == null ? null : new float[] { from.l, from.t, from.r, from.b };
        zoom = 1;
        tx = ty = slide = 0;
        unsharp();
        invalidate();
    }

    Doc.Crop cut() {
        return new Doc.Crop(cut[0], cut[1], cut[2], cut[3]);
    }

    private boolean trim(MotionEvent e) {
        place();
        float[] p = { e.getX(), e.getY() };
        float pw = render.wide(page.src), ph = render.high(page.src);
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                grip = 0;
                float[] q = { cut[0] * pw, cut[1] * ph, cut[2] * pw, cut[3] * ph };
                m.mapPoints(q);
                // A schermo i lati sono scambiati se la pagina è girata: si cerca sullo schermo e si torna alla pagina.
                float reach = ui.dp(30), dl = Math.abs(p[0] - q[0]), dr = Math.abs(p[0] - q[2]), dt = Math.abs(p[1] - q[1]), db = Math.abs(p[1] - q[3]);
                boolean lying = page.rot % 180 != 0;
                boolean inX = p[0] > Math.min(q[0], q[2]) - reach && p[0] < Math.max(q[0], q[2]) + reach, inY = p[1] > Math.min(q[1], q[3]) - reach && p[1] < Math.max(q[1], q[3]) + reach;
                if (inY && Math.min(dl, dr) < reach) grip |= dl < dr ? lying ? 2 : 1 : lying ? 8 : 4;
                if (inX && Math.min(dt, db) < reach) grip |= dt < db ? lying ? 1 : 2 : lying ? 4 : 8;
                if (grip == 0 && inX && inY) grip = 15; // in mezzo: si sposta tutto
                back.mapPoints(last, p);
                return true;
            case MotionEvent.ACTION_MOVE:
                float[] n = new float[2];
                back.mapPoints(n, p);
                float dx = (n[0] - last[0]) / pw, dy = (n[1] - last[1]) / ph, min = .05f;
                last[0] = n[0];
                last[1] = n[1];
                if (grip == 15) {
                    dx = Math.max(-cut[0], Math.min(1 - cut[2], dx));
                    dy = Math.max(-cut[1], Math.min(1 - cut[3], dy));
                    cut[0] += dx;
                    cut[2] += dx;
                    cut[1] += dy;
                    cut[3] += dy;
                } else {
                    if ((grip & 1) != 0) cut[0] = Math.max(0, Math.min(cut[2] - min, cut[0] + dx));
                    if ((grip & 4) != 0) cut[2] = Math.min(1, Math.max(cut[0] + min, cut[2] + dx));
                    if ((grip & 2) != 0) cut[1] = Math.max(0, Math.min(cut[3] - min, cut[1] + dy));
                    if ((grip & 8) != 0) cut[3] = Math.min(1, Math.max(cut[1] + min, cut[3] + dy));
                }
                invalidate();
                return true;
            default:
                grip = 0;
                return true;
        }
    }

    /* ---------- disegno ---------- */

    /** m: da punti della pagina com'è nel file allo schermo. */
    private void place() {
        float pw = render.wide(page.src), ph = render.high(page.src), pad = ui.dp(cut != null ? 28 : 0);
        Doc.Crop k = cut != null || page.crop == null ? Doc.Crop.ALL : page.crop;
        float cw = pw * (k.r - k.l), ch = ph * (k.b - k.t);
        boolean lying = page.rot % 180 != 0;
        float s = Math.min((getWidth() - 2 * pad) / (lying ? ch : cw), (getHeight() - 2 * pad) / (lying ? cw : ch));
        box.set(pw * k.l, ph * k.t, pw * k.r, ph * k.b);
        m.reset();
        m.postTranslate(-box.centerX(), -box.centerY());
        m.postRotate(page.rot);
        m.postScale(s * zoom, s * zoom);
        m.postTranslate(getWidth() / 2f + tx + slide, getHeight() / 2f + ty);
        m.invert(back);
    }

    @Override
    protected void onDraw(Canvas c) {
        if (page == null || render == null) return;
        place();
        float pw = render.wide(page.src), ph = render.high(page.src);
        c.save();
        c.concat(m);
        fill.setColor(Color.WHITE);
        c.drawRect(box, fill);
        c.clipRect(box);
        seen.set(0, 0, pw, ph);
        if (image != null) c.drawBitmap(image, null, seen, smooth);
        if (sharp != null) {
            seen.set(sharpAt.left * pw, sharpAt.top * ph, sharpAt.right * pw, sharpAt.bottom * ph);
            c.drawBitmap(sharp, null, seen, smooth);
        }
        for (Mark k : page.marks) (k == chosen && live != null ? live : k).draw(c, pw, ph);
        if (live != null && chosen == null) live.draw(c, pw, ph);
        c.restore();
        if (chosen != null && pen != null) {
            RectF r = onScreen(live != null ? live : chosen);
            stroke.setColor(0xff2b4bd6);
            stroke.setStrokeWidth(ui.dp(1.5f));
            if (chosen.kind != Mark.TEXT) r.inset(-ui.dp(3), -ui.dp(3));
            c.drawRoundRect(r, ui.dp(2), ui.dp(2), stroke);
            if (chosen.kind == Mark.TEXT) for (int i = 0; i < 4; i++) knob(c, i % 2 == 0 ? r.left : r.right, i < 2 ? r.top : r.bottom, ui.dp(6), ui.dp(6));
        }
        if (cut == null) return;
        box.set(cut[0] * pw, cut[1] * ph, cut[2] * pw, cut[3] * ph);
        m.mapRect(box);
        seen.set(0, 0, pw, ph);
        m.mapRect(seen);
        shade.rewind();
        shade.setFillType(Path.FillType.EVEN_ODD);
        shade.addRect(seen, Path.Direction.CW);
        shade.addRect(box, Path.Direction.CW);
        fill.setColor(0x99101820);
        c.drawPath(shade, fill);
        stroke.setColor(0xff2b4bd6);
        stroke.setStrokeWidth(ui.dp(2));
        c.drawRect(box, stroke);
        for (int i = 0; i < 4; i++) {
            float x = i % 2 == 0 ? box.left : box.right, y = i < 2 ? box.top : box.bottom;
            knob(c, x, y, ui.dp(10), ui.dp(10));
            knob(c, i < 2 ? box.centerX() : x, i < 2 ? i == 0 ? box.top : box.bottom : box.centerY(), ui.dp(i < 2 ? 15 : 5), ui.dp(i < 2 ? 5 : 15));
        }
    }

    private void knob(Canvas c, float x, float y, float w, float h) {
        fill.setColor(Color.WHITE);
        float r = Math.min(w, h);
        c.drawRoundRect(x - w, y - h, x + w, y + h, r, r, fill);
        c.drawRoundRect(x - w, y - h, x + w, y + h, r, r, stroke);
    }

    /* ---------- ingrandimento ---------- */

    private void zoomTo(float to, float x, float y) {
        to = Math.max(1, Math.min(8, to));
        float k = to / zoom, cx = getWidth() / 2f, cy = getHeight() / 2f;
        tx = x - cx - (x - cx - tx) * k;
        ty = y - cy - (y - cy - ty) * k;
        zoom = to;
        slide = 0;
        clamp();
        later();
        invalidate();
    }

    private void clamp() {
        place();
        RectF r = new RectF(box);
        m.mapRect(r);
        float mx = Math.max(0, (r.width() - getWidth()) / 2), my = Math.max(0, (r.height() - getHeight()) / 2);
        tx = Math.max(-mx, Math.min(mx, tx));
        ty = Math.max(-my, Math.min(my, ty));
    }

    private void later() {
        removeCallbacks(sharpen);
        postDelayed(sharpen, 110);
    }

    private void unsharp() {
        sharp = null;
        sharpAt = null;
    }

    /** Ingrandendo si ridisegna nitida solo la parte che si vede. */
    private void sharpen() {
        if (page == null || cut != null || zoom < 1.15f || getWidth() == 0) {
            if (zoom < 1.15f) unsharp();
            return;
        }
        place();
        RectF r = new RectF(0, 0, getWidth(), getHeight());
        back.mapRect(r);
        if (!r.intersect(box)) return;
        float pw = render.wide(page.src), ph = render.high(page.src), s = m.mapRadius(1);
        int w = Math.round(r.width() * s), h = Math.round(r.height() * s);
        if (w < 1 || h < 1) return;
        RectF area = new RectF(r.left / pw, r.top / ph, r.right / pw, r.bottom / ph);
        Doc.Page p = page;
        render.drop(this);
        render.part(this, p.src, area, w, h, (b) -> {
            if (page != p || b == null || zoom < 1.15f) return;
            sharp = b;
            sharpAt = area;
            invalidate();
        });
    }

    /* ---------- gesti ---------- */

    private interface Tick {
        void at(float v);
    }

    private void animate(float from, float to, int ms, Tick t) {
        if (moving != null) moving.cancel();
        moving = ValueAnimator.ofFloat(from, to);
        moving.setDuration(ms);
        moving.addUpdateListener((a) -> t.at((float) a.getAnimatedValue()));
        moving.start();
    }

    void go(int by) {
        if (!steps.step(by)) {
            settle();
            return;
        }
        slide = by * getWidth() * .6f;
        settle();
    }

    private void settle() {
        if (slide != 0) animate(slide, 0, 180, (v) -> {
            slide = v;
            invalidate();
        });
    }

    /** true: il gesto è di chi annota, o di due dita che spostano la pagina. */
    private boolean write(MotionEvent e) {
        int n = e.getPointerCount(), what = e.getActionMasked();
        if (what == MotionEvent.ACTION_DOWN) {
            two = false;
            if (moving != null) moving.cancel();
            drawing = pen.down(e.getX(), e.getY());
            return drawing;
        }
        if (n > 1) {
            float x = 0, y = 0;
            int left = 0;
            for (int i = 0; i < n; i++) if (what != MotionEvent.ACTION_POINTER_UP || i != e.getActionIndex()) {
                x += e.getX(i);
                y += e.getY(i);
                left++;
            }
            x /= left;
            y /= left;
            if (!two) {
                two = true;
                pen.cancel();
                MotionEvent stop = MotionEvent.obtain(e);
                stop.setAction(MotionEvent.ACTION_CANCEL);
                touch.onTouchEvent(stop); // altrimenti il dito che resta sembrerebbe un tocco
                stop.recycle();
                if (slide != 0) settle();
            } else if (what == MotionEvent.ACTION_MOVE && zoom > 1.01f) {
                tx += x - midX;
                ty += y - midY;
                clamp();
                later();
                invalidate();
            }
            midX = x;
            midY = y;
            return true;
        }
        if (two) return true;
        if (!drawing) return false;
        if (what == MotionEvent.ACTION_MOVE) pen.move(e.getX(), e.getY());
        else if (what == MotionEvent.ACTION_UP) pen.up();
        else if (what == MotionEvent.ACTION_CANCEL) pen.cancel();
        return true;
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        if (page == null) return false;
        if (cut != null) return trim(e);
        pinch.onTouchEvent(e);
        if (pen != null && write(e)) return true;
        ValueAnimator was = moving;
        touch.onTouchEvent(e);
        if ((e.getActionMasked() == MotionEvent.ACTION_UP || e.getActionMasked() == MotionEvent.ACTION_CANCEL) && moving == was && slide != 0) {
            if (Math.abs(slide) > getWidth() / 4f) go(slide < 0 ? 1 : -1); else settle();
        }
        return true;
    }
}
