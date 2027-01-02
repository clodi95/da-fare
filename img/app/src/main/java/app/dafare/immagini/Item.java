package app.dafare.immagini;

import android.content.Context;
import android.graphics.*;
import android.text.*;
import java.io.*;

/** Una zona nascosta (sfocata o coperta) o una casella di testo, in pixel dell'originale. Non cambia mai: modificarla è crearne un'altra. */
final class Item {

    static final int BLUR = 0, COVER = 1, TEXT = 2;
    private static final float BODY = 64; // il testo si impagina a questa misura, e poi si ingrandisce: va a capo uguale a ogni risoluzione

    final int kind, color, border, fill; // border e fill: 0 = nessuno
    final double cx, cy, w, h;
    final double tilt; // gradi, in senso orario sull'originale: è dritta nel verso in cui è stata messa
    final double size; // del carattere
    final String text;
    Bitmap cells; // la sfocatura, calcolata una volta (Stage.veil)
    private StaticLayout laid;

    Item(int kind, int color, int border, int fill, double cx, double cy, double w, double h, double tilt, double size, String text) {
        this.kind = kind;
        this.color = color;
        this.border = border;
        this.fill = fill;
        this.cx = cx;
        this.cy = cy;
        this.w = w;
        this.h = h;
        this.tilt = tilt;
        this.size = size;
        this.text = text;
    }

    Item at(double cx, double cy, double w, double h) {
        return new Item(kind, color, border, fill, cx, cy, w, h, tilt, size, text);
    }

    Item kind(int k) {
        return new Item(k, color, border, fill, cx, cy, w, h, tilt, size, text);
    }

    Item colors(int color, int border, int fill) {
        return new Item(kind, color, border, fill, cx, cy, w, h, tilt, size, text);
    }

    boolean hides() {
        return kind != TEXT;
    }

    /* ---------- casella di testo ---------- */

    private static Typeface face;

    static synchronized void face(Context c) {
        if (face == null) face = c.getResources().getFont(R.font.testo);
    }

    double pad() {
        return size * .36;
    }

    private static TextPaint pen(int color) {
        TextPaint p = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG | Paint.LINEAR_TEXT_FLAG);
        p.setTypeface(face);
        p.setTextSize(BODY);
        p.setColor(color);
        return p;
    }

    private StaticLayout layout() {
        if (laid == null) laid = StaticLayout.Builder.obtain(text, 0, text.length(), pen(color), Math.max(1, (int) Math.round((w - 2 * pad()) * BODY / size))).setIncludePad(false).build();
        return laid;
    }

    /** Larga quanto la riga più lunga. */
    double natural() {
        return (Math.ceil(Layout.getDesiredWidth(text, pen(color))) + 2) * size / BODY + 2 * pad();
    }

    /** Alta quanto il testo, tenendo fermo il lato di sopra. */
    Item snug() {
        double high = layout().getHeight() * size / BODY + 2 * pad(), d = (high - h) / 2, a = Math.toRadians(tilt);
        Item i = at(cx - d * Math.sin(a), cy + d * Math.cos(a), w, high);
        i.laid = laid;
        return i;
    }

    /** Lo stesso angolo in alto a sinistra con un altro testo o un'altra misura. Se non andava a capo, non comincia a farlo. */
    Item written(String text, double size) {
        boolean free = Math.abs(w - natural()) < size * .05;
        Item n = new Item(kind, color, border, fill, cx, cy, w, h, tilt, size, text);
        double wide = free ? n.natural() : Math.max(w, size * 1.8), d = (wide - w) / 2, a = Math.toRadians(tilt);
        return n.at(cx + d * Math.cos(a), cy + d * Math.sin(a), wide, h).snug();
    }

    /* ---------- disegno ---------- */

    private static final Paint FLAT = new Paint(Paint.FILTER_BITMAP_FLAG);

    /** La tela è in pixel dell'originale. */
    void draw(Canvas c) {
        c.save();
        c.translate((float) cx, (float) cy);
        c.rotate((float) tilt);
        RectF r = new RectF((float) (-w / 2), (float) (-h / 2), (float) (w / 2), (float) (h / 2));
        if (kind == BLUR && cells != null) c.drawBitmap(cells, null, r, FLAT);
        else if (kind != TEXT) {
            Paint p = new Paint();
            p.setColor(kind == BLUR ? 0xff808080 : color | 0xff000000); // senza sfocatura pronta si copre: mai lasciare vedere sotto
            c.drawRect(r, p);
        } else {
            Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
            if (fill != 0) {
                p.setColor(fill);
                c.drawRect(r, p);
            }
            if (border != 0) {
                float e = (float) (size * .1);
                p.setColor(border);
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(e);
                r.inset(e / 2, e / 2);
                c.drawRect(r, p);
            }
            c.translate((float) (-w / 2 + pad()), (float) (-h / 2 + pad()));
            c.scale((float) (size / BODY), (float) (size / BODY));
            layout().draw(c);
        }
        c.restore();
    }

    /** Da pixel dell'originale a quelli della zona, col centro in (0, 0). */
    double[] local(double x, double y) {
        double a = Math.toRadians(-tilt), c = Math.cos(a), s = Math.sin(a), dx = x - cx, dy = y - cy;
        return new double[] { c * dx - s * dy, s * dx + c * dy };
    }

    /** E ritorno. */
    double[] back(double x, double y) {
        double a = Math.toRadians(tilt), c = Math.cos(a), s = Math.sin(a);
        return new double[] { cx + c * x - s * y, cy + s * x + c * y };
    }

    /**
     * Le medie di pochi riquadri grandi, prese dall'immagine rimpicciolita k volte: è tutto quello che resta della zona.
     * Nel file salvato i pixel di prima non ci sono più, e da queste non si possono ricavare.
     */
    static Bitmap veil(Item i, Bitmap from, float k, int longest) {
        double cell = Math.max(Math.min(i.w, i.h) / 3, longest * .015);
        int nx = (int) Math.max(1, Math.min(64, Math.ceil(i.w / cell))), ny = (int) Math.max(1, Math.min(64, Math.ceil(i.h / cell))), n = 8;
        Bitmap t = Bitmap.createBitmap(nx * n, ny * n, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(t);
        c.scale((float) (nx * n / i.w), (float) (ny * n / i.h));
        c.translate((float) (i.w / 2), (float) (i.h / 2));
        c.rotate((float) -i.tilt);
        c.translate((float) -i.cx, (float) -i.cy);
        c.scale(1 / k, 1 / k);
        c.drawBitmap(from, 0, 0, FLAT);
        int[] in = new int[nx * n * ny * n], out = new int[nx * ny];
        t.getPixels(in, 0, nx * n, 0, 0, nx * n, ny * n);
        for (int y = 0; y < ny; y++) for (int x = 0; x < nx; x++) {
            long a = 0, r = 0, g = 0, b = 0;
            for (int v = 0; v < n; v++) for (int u = 0; u < n; u++) {
                int q = in[(y * n + v) * nx * n + x * n + u], o = q >>> 24;
                a += o;
                r += o * (q >> 16 & 255);
                g += o * (q >> 8 & 255);
                b += o * (q & 255);
            }
            out[y * nx + x] = a == 0 ? 0xff808080 : Color.rgb((int) (r / a), (int) (g / a), (int) (b / a));
        }
        return Bitmap.createBitmap(out, nx, ny, Bitmap.Config.ARGB_8888);
    }

    void write(DataOutputStream o) throws IOException {
        for (int v : new int[] { kind, color, border, fill }) o.writeInt(v);
        for (double v : new double[] { cx, cy, w, h, tilt, size }) o.writeDouble(v);
        byte[] t = text.getBytes("UTF-8");
        o.writeInt(t.length);
        o.write(t);
    }

    static Item read(DataInputStream i) throws IOException {
        int[] v = { i.readInt(), i.readInt(), i.readInt(), i.readInt() };
        double[] d = new double[6];
        for (int k = 0; k < 6; k++) d[k] = i.readDouble();
        byte[] t = new byte[i.readInt()];
        i.readFully(t);
        return new Item(v[0], v[1], v[2], v[3], d[0], d[1], d[2], d[3], d[4], d[5], new String(t, "UTF-8"));
    }
}
