package app.dafare.immagini;

import android.graphics.*;
import java.util.BitSet;

/**
 * I tratti come si vedono sullo schermo, a riquadri piccoli: disegnando, alla scheda grafica si rimanda solo il riquadro
 * sotto il dito, e annullando si ridisegnano solo quelli toccati. I riquadri vuoti non esistono.
 */
final class Ink {

    static final int SIDE = 256;
    private final int cols, rows;
    private final float k; // pixel dello schermo per pixel dell'originale
    private final Bitmap[] tiles;
    private final Canvas[] on;
    private Stroke[] shown = Edit.CLEAN;
    private final Paint pen = Stroke.paint(), put = new Paint(Paint.FILTER_BITMAP_FLAG); // senza bordi sfumati: tra i riquadri non restano fessure
    private final Path piece = new Path();
    private final RectF box = new RectF(), to = new RectF();

    Ink(int W, int H, float k) {
        this.k = k;
        cols = (int) Math.ceil(W * k / SIDE);
        rows = (int) Math.ceil(H * k / SIDE);
        tiles = new Bitmap[cols * rows];
        on = new Canvas[cols * rows];
    }

    int count() {
        int n = 0;
        for (Bitmap b : tiles) if (b != null) n++;
        return n;
    }

    private void mark(BitSet in, float l, float t, float r, float b, float size) {
        float e = size / 2 * k + 2;
        int x0 = Math.max(0, (int) Math.floor((l * k - e) / SIDE)), x1 = Math.min(cols - 1, (int) Math.floor((r * k + e) / SIDE));
        int y0 = Math.max(0, (int) Math.floor((t * k - e) / SIDE)), y1 = Math.min(rows - 1, (int) Math.floor((b * k + e) / SIDE));
        for (int y = y0; y <= y1; y++) if (x1 >= x0) in.set(y * cols + x0, y * cols + x1 + 1);
    }

    private BitSet under(Stroke s) {
        BitSet in = new BitSet(tiles.length);
        for (int i = 0; i < s.n; i++) {
            int j = Math.max(0, i - 1);
            mark(in, Math.min(s.x(i), s.x(j)), Math.min(s.y(i), s.y(j)), Math.max(s.x(i), s.x(j)), Math.max(s.y(i), s.y(j)), s.size);
        }
        return in;
    }

    private void paint(Path path, Stroke s, BitSet in) {
        s.style(pen);
        for (int i = in.nextSetBit(0); i >= 0; i = in.nextSetBit(i + 1)) {
            if (tiles[i] == null) {
                if (s.color == 0) continue; // niente da cancellare
                tiles[i] = Bitmap.createBitmap(SIDE, SIDE, Bitmap.Config.ARGB_8888);
                on[i] = new Canvas(tiles[i]);
                on[i].translate(-(i % cols) * SIDE, -(i / cols) * SIDE);
                on[i].scale(k, k);
            }
            on[i].drawPath(path, pen);
        }
    }

    private void live(Stroke s) {
        piece.computeBounds(box, true);
        BitSet in = new BitSet(tiles.length);
        mark(in, box.left, box.top, box.right, box.bottom, s.size);
        paint(piece, s, in);
    }

    /** Il dito è arrivato al punto i. */
    void draw(Stroke s, int i) {
        s.piece(piece, i);
        live(s);
    }

    /** Dito alzato: il tratto è già tutto disegnato, e da ora fa parte dell'immagine. */
    void end(Stroke s, Stroke[] now) {
        if (s.n > 1) {
            s.tail(piece);
            live(s);
        }
        shown = now;
    }

    /** Il tratto in corso non vale: si rimette quello che c'era sotto. */
    void drop(Stroke s) {
        redo(under(s), shown);
    }

    /** Mostra questi tratti: dopo annulla o ripeti si ridisegna solo dove cambia qualcosa. */
    void show(Stroke[] now) {
        int same = 0;
        while (same < now.length && same < shown.length && now[same] == shown[same]) same++;
        if (same == now.length && same == shown.length) return;
        if (same == shown.length) {
            for (int i = same; i < now.length; i++) paint(now[i].path(), now[i], under(now[i]));
        } else {
            BitSet dirty = new BitSet(tiles.length);
            for (int i = same; i < shown.length; i++) dirty.or(under(shown[i]));
            for (int i = same; i < now.length; i++) dirty.or(under(now[i]));
            redo(dirty, now);
        }
        shown = now;
    }

    private void redo(BitSet dirty, Stroke[] now) {
        for (int i = dirty.nextSetBit(0); i >= 0; i = dirty.nextSetBit(i + 1)) if (tiles[i] != null) tiles[i].eraseColor(0);
        BitSet used = new BitSet(tiles.length);
        for (Stroke s : now) {
            BitSet in = under(s);
            in.and(dirty);
            if (in.isEmpty()) continue;
            paint(s.path(), s, in);
            used.or(in);
        }
        for (int i = dirty.nextSetBit(0); i >= 0; i = dirty.nextSetBit(i + 1)) if (!used.get(i)) {
            tiles[i] = null;
            on[i] = null;
        }
    }

    /** Su una tela già in pixel dell'originale. */
    void onto(Canvas c) {
        float s = SIDE / k;
        for (int i = 0; i < tiles.length; i++) {
            if (tiles[i] == null) continue;
            float x = i % cols * s, y = i / cols * s;
            to.set(x, y, x + s, y + s);
            c.drawBitmap(tiles[i], null, to, put);
        }
    }
}
