package app.dafare.immagini;

import android.graphics.*;
import java.io.*;
import java.util.Arrays;

/** Un tratto di pennarello o di gomma, in pixel dell'originale: salvando si ridisegna alla massima risoluzione. */
final class Stroke {

    final int color; // 0: gomma
    final float size;
    float[] p = new float[128];
    int n; // punti
    private Path path;

    Stroke(int color, float size) {
        this.color = color;
        this.size = size;
    }

    void add(float x, float y) {
        if (2 * n + 2 > p.length) p = Arrays.copyOf(p, p.length * 2);
        p[2 * n] = x;
        p[2 * n + 1] = y;
        n++;
    }

    float x(int i) {
        return p[2 * i];
    }

    float y(int i) {
        return p[2 * i + 1];
    }

    private float mx(int i) {
        return (x(i) + x(i + 1)) / 2;
    }

    private float my(int i) {
        return (y(i) + y(i + 1)) / 2;
    }

    /** Il pezzo che si aggiunge col punto i: una curva tra i punti di mezzo, così il segno non ha spigoli. */
    void piece(Path to, int i) {
        to.rewind();
        if (i == 0) {
            to.moveTo(x(0), y(0));
            to.lineTo(x(0), y(0));
        } else if (i == 1) {
            to.moveTo(x(0), y(0));
            to.lineTo(mx(0), my(0));
        } else {
            to.moveTo(mx(i - 2), my(i - 2));
            to.quadTo(x(i - 1), y(i - 1), mx(i - 1), my(i - 1));
        }
    }

    /** L'ultimo mezzo pezzo, a dito alzato. */
    void tail(Path to) {
        to.rewind();
        if (n < 2) return;
        to.moveTo(mx(n - 2), my(n - 2));
        to.lineTo(x(n - 1), y(n - 1));
    }

    /** Tutto il tratto finito. */
    Path path() {
        if (path != null) return path;
        Path t = new Path();
        t.moveTo(x(0), y(0));
        for (int i = 1; i < n; i++) if (i == 1) t.lineTo(mx(0), my(0)); else t.quadTo(x(i - 1), y(i - 1), mx(i - 1), my(i - 1));
        t.lineTo(x(n - 1), y(n - 1));
        return path = t;
    }

    void style(Paint q) {
        q.setStrokeWidth(size);
        q.setColor(color == 0 ? Color.BLACK : color);
        q.setBlendMode(color == 0 ? BlendMode.DST_OUT : BlendMode.SRC_OVER);
    }

    static Paint paint() {
        Paint q = new Paint(Paint.ANTI_ALIAS_FLAG);
        q.setStyle(Paint.Style.STROKE);
        q.setStrokeCap(Paint.Cap.ROUND);
        q.setStrokeJoin(Paint.Join.ROUND);
        return q;
    }

    /** Lo spazio che occupa. */
    RectF box() {
        float l = x(0), t = y(0), r = l, b = t;
        for (int i = 1; i < n; i++) {
            l = Math.min(l, x(i));
            r = Math.max(r, x(i));
            t = Math.min(t, y(i));
            b = Math.max(b, y(i));
        }
        float e = size / 2 + 1;
        return new RectF(l - e, t - e, r + e, b + e);
    }

    void write(DataOutputStream o) throws IOException {
        o.writeInt(color);
        o.writeFloat(size);
        o.writeInt(n);
        for (int i = 0; i < 2 * n; i++) o.writeFloat(p[i]);
    }

    static Stroke read(DataInputStream i) throws IOException {
        Stroke s = new Stroke(i.readInt(), i.readFloat());
        int n = i.readInt();
        for (int k = 0; k < n; k++) s.add(i.readFloat(), i.readFloat());
        return s;
    }
}
