package app.dafare.pdf;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.*;
import android.view.View;

/** Una pagina nella griglia, disegnata in un colpo solo: niente viste annidate, così lo scorrimento resta fluido. */
final class PageCell extends View {

    private static final Paint smooth = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final Ui ui;
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), stroke = new Paint(Paint.ANTI_ALIAS_FLAG), type = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Matrix m = new Matrix();
    private final RectF box = new RectF();
    private final Path tick = new Path();
    private Render render;
    private Doc.Page page;
    private Bitmap image;
    private boolean broken, on, hasText;
    private String number = "";
    private float turned = 0; // gradi che mancano alla rotazione, mentre gira
    private ValueAnimator turning;

    PageCell(Context c, Ui ui) {
        super(c);
        this.ui = ui;
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setStrokeCap(Paint.Cap.ROUND);
        stroke.setStrokeJoin(Paint.Join.ROUND);
        type.setTypeface(ui.bold);
        type.setTextAlign(Paint.Align.CENTER);
        type.setTextSize(ui.dp(13));
    }

    void show(Render r, Doc.Page p, int at, int of, boolean chosen, boolean text, int side) {
        boolean same = render == r && page != null && page.src == p.src;
        if (same && page.rot != p.rot) turn(page.rot - p.rot);
        else if (!same) still();
        if (!same) {
            if (render != null) render.drop(this);
            image = null;
            broken = false;
        }
        render = r;
        page = p;
        on = chosen;
        hasText = text;
        number = String.valueOf(at + 1);
        setContentDescription("Pagina " + number + " di " + of + (chosen ? ", scelta" : ""));
        setSelected(chosen);
        // Di una pagina ritagliata si vede solo una parte: serve più dettaglio.
        int need = p.crop == null ? side : Math.min(1600, Math.round(side / Math.max(.2f, Math.max(p.crop.r - p.crop.l, p.crop.b - p.crop.t)) / 128) * 128 + 128);
        Bitmap had = r.cached(p.src, need);
        if (had != null) image = had;
        else {
            r.drop(this);
            r.want(this, p.src, need, false, (b) -> {
                if (render != r || page.src != p.src) return;
                broken = b == null && image == null;
                if (b != null) image = b;
                invalidate();
            });
        }
        invalidate();
    }

    void free() {
        if (render != null) render.drop(this);
        still();
        render = null;
        page = null;
        image = null;
    }

    private void still() {
        if (turning != null) turning.cancel();
        turned = 0;
    }

    private void turn(int by) {
        if (by > 180) by -= 360;
        if (by < -180) by += 360;
        if (turning != null) turning.cancel();
        turning = ValueAnimator.ofFloat(by, 0);
        turning.setDuration(160);
        turning.addUpdateListener((a) -> {
            turned = (float) a.getAnimatedValue();
            invalidate();
        });
        turning.start();
    }

    @Override
    protected void onMeasure(int w, int h) {
        int wide = MeasureSpec.getSize(w);
        setMeasuredDimension(wide, Math.round(wide * 1.3f) + ui.dp(26));
    }

    @Override
    protected void onDraw(Canvas c) {
        if (page == null) return;
        float pad = ui.dp(8), w = getWidth() - 2 * pad, h = getHeight() - ui.dp(26) - 2 * pad;
        if (on) {
            fill.setColor(ui.accent & 0xffffff | 0x38000000);
            c.drawRoundRect(ui.dp(2), ui.dp(2), getWidth() - ui.dp(2), getHeight() - ui.dp(2), ui.dp(12), ui.dp(12), fill);
        }
        float pw = render.wide(page.src), ph = render.high(page.src);
        Doc.Crop k = page.crop == null ? Doc.Crop.ALL : page.crop;
        float cw = pw * (k.r - k.l), ch = ph * (k.b - k.t), a = (float) Math.toRadians(page.rot + turned), cos = Math.abs((float) Math.cos(a)), sin = Math.abs((float) Math.sin(a));
        float s = Math.min(w / (cw * cos + ch * sin), h / (cw * sin + ch * cos));
        m.reset();
        m.postTranslate(-pw * (k.l + k.r) / 2, -ph * (k.t + k.b) / 2);
        m.postRotate(page.rot + turned);
        m.postScale(s, s);
        m.postTranslate(getWidth() / 2f, pad + h / 2);
        c.save();
        c.concat(m);
        box.set(pw * k.l, ph * k.t, pw * k.r, ph * k.b);
        fill.setColor(ui.dark ? 0xffd9dee4 : Color.WHITE);
        c.drawRect(box, fill);
        if (image != null) {
            c.clipRect(box);
            box.set(0, 0, pw, ph);
            c.drawBitmap(image, null, box, smooth);
            for (Mark n : page.marks) n.draw(c, pw, ph);
        }
        c.restore();
        if (broken) {
            type.setColor(0xff566474);
            c.drawText("Non si vede", getWidth() / 2f, pad + h / 2, type);
        }

        type.setColor(on ? ui.accent : ui.soft);
        c.drawText(hasText ? number + " · testo" : number, getWidth() / 2f, getHeight() - ui.dp(9), type);

        // Il cerchio per scegliere, in alto a sinistra.
        float r = ui.dp(12), x = ui.dp(20), y = ui.dp(20);
        fill.setColor(on ? ui.accent : 0xd9ffffff);
        c.drawCircle(x, y, r, fill);
        stroke.setStrokeWidth(ui.dp(2));
        stroke.setColor(on ? ui.accent : 0xff566474);
        c.drawCircle(x, y, r, stroke);
        if (on) {
            stroke.setColor(ui.onAccent);
            tick.rewind();
            tick.moveTo(x - r * .45f, y + r * .02f);
            tick.lineTo(x - r * .1f, y + r * .38f);
            tick.lineTo(x + r * .48f, y - r * .34f);
            c.drawPath(tick, stroke);
        }
    }

    /** Il punto toccato è sul cerchio? L'area è più grande del disegno. */
    boolean onTick(float x, float y) {
        return x < ui.dp(48) && y < ui.dp(48);
    }
}
