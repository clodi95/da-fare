package app.dafare.immagini;

import android.graphics.*;
import android.view.MotionEvent;
import android.view.View;

/** Un colore qualsiasi: il quadrato per chiaro e vivo, la striscia per la tinta. */
final class Picker extends View {

    private final Ui ui;
    private final float[] hsv = new float[3];
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    private boolean strip;

    Picker(Ui ui, int color) {
        super(ui.c);
        this.ui = ui;
        Color.colorToHSV(color, hsv);
        setContentDescription("Scegli il colore");
    }

    int color() {
        return Color.HSVToColor(hsv);
    }

    @Override
    protected void onMeasure(int w, int h) {
        setMeasuredDimension(MeasureSpec.getSize(w), ui.dp(290));
    }

    private RectF square() {
        return new RectF(ui.dp(24), ui.dp(14), getWidth() - ui.dp(24), ui.dp(214));
    }

    private RectF hue() {
        return new RectF(ui.dp(24), ui.dp(240), getWidth() - ui.dp(24), ui.dp(268));
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        RectF s = square(), h = hue();
        if (e.getActionMasked() == MotionEvent.ACTION_DOWN) {
            strip = e.getY() > (s.bottom + h.top) / 2;
            getParent().requestDisallowInterceptTouchEvent(true);
        }
        float x = Math.max(0, Math.min(1, (e.getX() - s.left) / s.width()));
        if (strip) hsv[0] = x * 359.9f; else {
            hsv[1] = x;
            hsv[2] = 1 - Math.max(0, Math.min(1, (e.getY() - s.top) / s.height()));
        }
        invalidate();
        return true;
    }

    @Override
    protected void onDraw(Canvas c) {
        RectF s = square(), h = hue();
        float r = ui.dp(10);
        p.setStyle(Paint.Style.FILL);
        p.setShader(new ComposeShader(new LinearGradient(0, s.top, 0, s.bottom, -1, 0xff000000, Shader.TileMode.CLAMP),
            new LinearGradient(s.left, 0, s.right, 0, -1, Color.HSVToColor(new float[] { hsv[0], 1, 1 }), Shader.TileMode.CLAMP), PorterDuff.Mode.MULTIPLY));
        c.drawRoundRect(s, r, r, p);
        p.setShader(new LinearGradient(h.left, 0, h.right, 0, new int[] { 0xffff0000, 0xffffff00, 0xff00ff00, 0xff00ffff, 0xff0000ff, 0xffff00ff, 0xffff0000 }, null, Shader.TileMode.CLAMP));
        c.drawRoundRect(h, r, r, p);
        p.setShader(null);
        knob(c, s.left + hsv[1] * s.width(), s.top + (1 - hsv[2]) * s.height(), color());
        knob(c, h.left + hsv[0] / 360 * h.width(), h.centerY(), Color.HSVToColor(new float[] { hsv[0], 1, 1 }));
    }

    private void knob(Canvas c, float x, float y, int color) {
        p.setColor(color);
        c.drawCircle(x, y, ui.dp(13), p);
        p.setStyle(Paint.Style.STROKE);
        p.setColor(0x66000000);
        p.setStrokeWidth(ui.dp(4));
        c.drawCircle(x, y, ui.dp(13), p);
        p.setColor(-1);
        p.setStrokeWidth(ui.dp(2.5f));
        c.drawCircle(x, y, ui.dp(13), p);
        p.setStyle(Paint.Style.FILL);
    }
}
