package app.dafare.immagini;

import android.graphics.*;
import android.view.*;
import java.util.function.Consumer;

/** La rotella dei gradi: si trascina, e allo zero si ferma da sola. */
final class Dial extends View {

    private final Ui ui;
    private final Consumer<Double> live;
    private final Runnable done;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    private double value, free;
    private float last;

    Dial(Ui ui, Consumer<Double> live, Runnable done) {
        super(ui.c);
        this.ui = ui;
        this.live = live;
        this.done = done;
        setContentDescription("Gradi: trascina per inclinare");
        setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, ui.dp(52)));
        addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> setSystemGestureExclusionRects(java.util.List.of(new Rect(0, 0, r - l, b - t))));
    }

    void set(double v) {
        if (v == value) return;
        value = v;
        invalidate();
    }

    private float step() {
        return ui.dp(9);
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        float x = e.getX();
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                last = x;
                free = value;
                return true;
            case MotionEvent.ACTION_MOVE:
                free = Math.max(-45, Math.min(45, free - (x - last) / step()));
                last = x;
                double v = Math.abs(free) < .6 ? 0 : Math.rint(free * 10) / 10;
                if (v == value) return true;
                if (v == 0 || Math.floor(v) != Math.floor(value)) performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
                value = v;
                invalidate();
                live.accept(v);
                return true;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                done.run();
                return true;
            default:
                return true;
        }
    }

    @Override
    protected void onDraw(Canvas c) {
        float mid = getWidth() / 2f, h = getHeight();
        int from = (int) Math.max(-45, Math.floor(value - mid / step())), to = (int) Math.min(45, Math.ceil(value + mid / step()));
        for (int i = from; i <= to; i++) {
            float x = mid + (float) (i - value) * step(), far = Math.abs(x - mid) / mid, tall = ui.dp(i % 5 == 0 ? 18 : 10);
            p.setColor(i == 0 ? ui.accent : ui.soft);
            p.setAlpha((int) (255 * Math.max(.15f, 1 - far * far)));
            p.setStrokeWidth(ui.dp(i % 5 == 0 ? 2 : 1.3f));
            c.drawLine(x, h / 2 - tall / 2, x, h / 2 + tall / 2, p);
        }
        p.setColor(ui.ink);
        p.setStrokeWidth(ui.dp(3));
        c.drawLine(mid, h / 2 - ui.dp(17), mid, h / 2 + ui.dp(17), p);
    }
}
