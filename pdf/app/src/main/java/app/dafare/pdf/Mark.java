package app.dafare.pdf;

import android.content.Context;
import android.graphics.*;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import java.net.URLDecoder;
import java.net.URLEncoder;

/**
 * Un'annotazione. Come la pagina, non cambia mai: modificarla è crearne un'altra. Le posizioni sono in frazioni della pagina
 * com'è nel file, y verso il basso; i disegni sono in punti, uguali sullo schermo e nel PDF.
 */
final class Mark {

    static final int HIGH = 0, UNDER = 1, STRIKE = 2, TEXT = 3;
    static final float PAD = 5, EDGE = 1.5f; // margine interno e spessore del bordo della casella, in punti

    final int kind, color, border, fill; // border e fill: 0 = nessuno
    final float size; // del carattere, in punti
    final int rot; // rotazione della pagina quando la casella è stata scritta: in quel verso il testo è dritto
    final int origin; // posto tra le annotazioni del file, -1 se è nuova o cambiata
    final String text;
    final float[] at; // casella: l, t, r, b. Testo segnato: per ogni riga alto sx, alto dx, basso sx, basso dx
    private StaticLayout laid;
    private float laidFor;

    Mark(int kind, int color, int border, int fill, float size, int rot, int origin, String text, float[] at) {
        this.kind = kind;
        this.color = color;
        this.border = border;
        this.fill = fill;
        this.size = size;
        this.rot = rot;
        this.origin = origin;
        this.text = text;
        this.at = at;
    }

    static Mark line(int kind, int color, float[] quads) {
        return new Mark(kind, color, 0, 0, 0, 0, -1, "", quads);
    }

    Mark color(int c) {
        return new Mark(kind, c, border, fill, size, rot, -1, text, at);
    }

    Mark border(int c) {
        return new Mark(kind, color, c, fill, size, rot, -1, text, at);
    }

    Mark fill(int c) {
        return new Mark(kind, color, border, c, size, rot, -1, text, at);
    }

    Mark size(float s) {
        return new Mark(kind, color, border, fill, s, rot, -1, text, at);
    }

    Mark text(String t) {
        return new Mark(kind, color, border, fill, size, rot, -1, t, at);
    }

    /* ---------- righe ---------- */

    /** La fascia tra due altezze di una riga, da 0 (fondo) a 1 (cima): x e y degli angoli in giro, in punti. */
    static float[] band(float[] q, int i, float lo, float hi, float pw, float ph) {
        float[] o = new float[8];
        for (int k = 0; k < 2; k++) {
            float s = k == 0 ? pw : ph, tl = q[i + k] * s, tr = q[i + 2 + k] * s, bl = q[i + 4 + k] * s, br = q[i + 6 + k] * s;
            o[k] = bl + (tl - bl) * lo;
            o[2 + k] = br + (tr - br) * lo;
            o[4 + k] = br + (tr - br) * hi;
            o[6 + k] = bl + (tl - bl) * hi;
        }
        return o;
    }

    float low() {
        return kind == UNDER ? .07f : kind == STRIKE ? .44f : 0;
    }

    float top() {
        return kind == UNDER ? .14f : kind == STRIKE ? .51f : 1;
    }

    /* ---------- casella ---------- */

    private static Typeface face;

    static synchronized Typeface face(Context c) {
        if (face == null) face = c.getResources().getFont(R.font.testo);
        return face;
    }

    /** Da punti della pagina com'è nel file a quelli della pagina girata nel verso in cui la casella è dritta. */
    static Matrix upright(int rot, float pw, float ph) {
        Matrix m = new Matrix();
        boolean lying = rot % 180 != 0;
        m.postTranslate(-pw / 2, -ph / 2);
        m.postRotate(rot);
        m.postTranslate((lying ? ph : pw) / 2, (lying ? pw : ph) / 2);
        return m;
    }

    /** La casella vista dritta, in punti. */
    RectF frame(float pw, float ph) {
        RectF r = new RectF(at[0] * pw, at[1] * ph, at[2] * pw, at[3] * ph);
        upright(rot, pw, ph).mapRect(r);
        return r;
    }

    /** La stessa casella in un altro posto: alta almeno quanto il testo, e dentro la pagina. */
    Mark framed(RectF want, float pw, float ph) {
        boolean lying = rot % 180 != 0;
        float w = lying ? ph : pw, h = lying ? pw : ph;
        RectF r = new RectF(want);
        r.right = Math.max(r.right, r.left + size + 2 * PAD);
        if (r.width() > w) r.right = r.left + w;
        r.bottom = Math.max(r.bottom, r.top + layout(r.width()).getHeight() + 2 * PAD);
        r.offset(Math.max(0, -r.left) + Math.min(0, w - Math.max(r.right, r.width())), 0);
        r.offset(0, r.top < 0 || r.height() > h ? -r.top : Math.min(0, h - r.bottom));
        Matrix back = new Matrix();
        upright(rot, pw, ph).invert(back);
        back.mapRect(r);
        return new Mark(kind, color, border, fill, size, rot, -1, text, new float[] { r.left / pw, r.top / ph, r.right / pw, r.bottom / ph });
    }

    static TextPaint pen(float size, int color) {
        TextPaint p = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG | Paint.LINEAR_TEXT_FLAG);
        p.setTypeface(face);
        p.setTextSize(size);
        p.setColor(color);
        return p;
    }

    /** Larga quanto la riga più lunga, se ci sta. */
    float natural() {
        return (float) Math.ceil(Layout.getDesiredWidth(text, pen(size, color))) + 1 + 2 * PAD;
    }

    /** Il testo a capo in una casella larga w. */
    StaticLayout layout(float w) {
        if (laid == null || laidFor != w) {
            laid = StaticLayout.Builder.obtain(text, 0, text.length(), pen(size, color), Math.max(1, Math.round(w - 2 * PAD))).setIncludePad(false).build();
            laidFor = w;
        }
        return laid;
    }

    /* ---------- disegno ---------- */

    private static final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private static final Path path = new Path();
    private static final PorterDuffXfermode over = new PorterDuffXfermode(PorterDuff.Mode.MULTIPLY);

    /** Su una tela già in punti della pagina. Solo nel filo principale. */
    void draw(Canvas c, float pw, float ph) {
        paint.setStyle(Paint.Style.FILL);
        if (kind != TEXT) {
            path.rewind();
            for (int i = 0; i + 7 < at.length; i += 8) {
                float[] b = band(at, i, low(), top(), pw, ph);
                path.moveTo(b[0], b[1]);
                for (int k = 2; k < 8; k += 2) path.lineTo(b[k], b[k + 1]);
                path.close();
            }
            paint.setColor(color);
            paint.setXfermode(kind == HIGH ? over : null);
            c.drawPath(path, paint);
            paint.setXfermode(null);
            return;
        }
        RectF r = frame(pw, ph);
        Matrix back = new Matrix();
        upright(rot, pw, ph).invert(back);
        c.save();
        c.concat(back);
        if (fill != 0) {
            paint.setColor(fill);
            c.drawRect(r, paint);
        }
        if (border != 0) {
            paint.setColor(border);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(EDGE);
            c.drawRect(r.left + EDGE / 2, r.top + EDGE / 2, r.right - EDGE / 2, r.bottom - EDGE / 2, paint);
        }
        c.translate(r.left + PAD, r.top + PAD);
        layout(r.width()).draw(c);
        c.restore();
    }

    /** Il punto (in punti della pagina) è su questa annotazione, o a meno di near? */
    boolean hit(float x, float y, float near, float pw, float ph) {
        if (kind == TEXT) return x > at[0] * pw - near && x < at[2] * pw + near && y > at[1] * ph - near && y < at[3] * ph + near;
        for (int i = 0; i + 7 < at.length; i += 8) if (away(at[i + 4] * pw, at[i + 5] * ph, at[i + 6] * pw, at[i + 7] * ph, at[i] * pw, at[i + 1] * ph, x, y) <= near) return true;
        return false;
    }

    /** Distanza di (x, y) dal rettangolo con la base da a a b e l'angolo in alto t. */
    static float away(float ax, float ay, float bx, float by, float tx, float ty, float x, float y) {
        float w = (float) Math.hypot(bx - ax, by - ay), h = (float) Math.hypot(tx - ax, ty - ay);
        if (w == 0 || h == 0) return Float.MAX_VALUE;
        float u = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / w, v = ((x - ax) * (tx - ax) + (y - ay) * (ty - ay)) / h;
        return (float) Math.hypot(Math.max(0, Math.max(-u, u - w)), Math.max(0, Math.max(-v, v - h)));
    }

    /* ---------- da e verso il testo, per riprendere da dove si era ---------- */

    String pack() {
        try {
            StringBuilder s = new StringBuilder().append(kind).append(':').append(color).append(':').append(border).append(':').append(fill).append(':').append(size).append(':').append(rot).append(':').append(origin).append(':')
                .append(URLEncoder.encode(text, "UTF-8"));
            for (float f : at) s.append(':').append(f);
            return s.toString();
        } catch (java.io.UnsupportedEncodingException e) {
            throw new IllegalStateException(e);
        }
    }

    static Mark unpack(String s) {
        try {
            String[] f = s.split(":", -1);
            float[] at = new float[f.length - 8];
            for (int i = 0; i < at.length; i++) at[i] = Float.parseFloat(f[i + 8]);
            return new Mark(Integer.parseInt(f[0]), Integer.parseInt(f[1]), Integer.parseInt(f[2]), Integer.parseInt(f[3]), Float.parseFloat(f[4]), Integer.parseInt(f[5]), Integer.parseInt(f[6]), URLDecoder.decode(f[7], "UTF-8"), at);
        } catch (java.io.UnsupportedEncodingException e) {
            throw new IllegalStateException(e);
        }
    }
}
