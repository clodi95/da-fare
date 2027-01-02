package app.dafare.immagini;

import android.graphics.Matrix;
import java.io.*;

/**
 * Lo stato dell'immagine: un riquadro (centro, lati, inclinazione) sull'originale, la scala finale, i tratti, le zone nascoste e le caselle di testo.
 * Non cambia mai: ogni modifica ne crea uno nuovo, così annullare è immediato e l'originale si ricalcola una volta sola, salvando.
 */
final class Edit {

    static final Stroke[] CLEAN = {};
    static final Item[] NONE = {};

    final int W, H; // l'originale, già dritto
    final double cx, cy; // centro del riquadro, in pixel dell'originale
    final double bw, bh; // lati voluti, nel verso in cui si vede
    final int turns; // quarti di giro in senso orario; non si riduce a 0-3, così l'animazione gira dalla parte giusta
    final double fine; // gradi in più, da -45 a 45
    final double sx, sy; // pixel finali per pixel dell'originale
    final Stroke[] ink;
    final Item[] items; // dal più in basso al più in alto
    final Meta info; // data, luogo, descrizione...
    final double w, h; // lati veri: quelli voluti, ristretti quanto basta perché inclinando non entrino angoli vuoti
    final double cos, sin;

    Edit(int W, int H, double cx, double cy, double bw, double bh, int turns, double fine, double sx, double sy, Stroke[] ink, Item[] items, Meta info) {
        this.W = W;
        this.H = H;
        this.cx = cx;
        this.cy = cy;
        this.bw = bw;
        this.bh = bh;
        this.turns = turns;
        this.fine = fine;
        this.sx = sx;
        this.sy = sy;
        this.ink = ink;
        this.items = items;
        this.info = info;
        int q = Math.floorMod(turns, 4);
        double a = Math.toRadians(fine), c = fine == 0 ? 1 : Math.cos(a), s = fine == 0 ? 0 : Math.sin(a);
        cos = q == 0 ? c : q == 1 ? -s : q == 2 ? -c : s; // esatti sui quarti di giro: i pixel restano al loro posto
        sin = q == 0 ? s : q == 1 ? c : q == 2 ? -s : -c;
        double k = Math.min(Math.min(cx, W - cx) / reachX(bw, bh), Math.min(cy, H - cy) / reachY(bw, bh));
        k = k > 1 - 1e-9 ? 1 : k;
        w = bw * k;
        h = bh * k;
    }

    static Edit of(int W, int H) {
        return new Edit(W, H, W / 2.0, H / 2.0, W, H, 0, 0, 1, 1, CLEAN, NONE, Meta.NONE);
    }

    /** Quanto un riquadro arriva lontano dal centro, sugli assi dell'originale. */
    double reachX(double w, double h) {
        return (w * Math.abs(cos) + h * Math.abs(sin)) / 2;
    }

    double reachY(double w, double h) {
        return (w * Math.abs(sin) + h * Math.abs(cos)) / 2;
    }

    int outW() {
        return (int) Math.max(1, Math.round(w * sx));
    }

    int outH() {
        return (int) Math.max(1, Math.round(h * sy));
    }

    double angle() {
        return turns * 90 + fine;
    }

    Edit turn(int by) {
        boolean odd = (by & 1) != 0;
        return new Edit(W, H, cx, cy, odd ? bh : bw, odd ? bw : bh, turns + by, fine, odd ? sy : sx, odd ? sx : sy, ink, items, info);
    }

    Edit tilt(double deg) {
        return new Edit(W, H, cx, cy, bw, bh, turns, Math.max(-45, Math.min(45, deg)), sx, sy, ink, items, info);
    }

    /** Un angolo qualsiasi, scritto a mano: quarti di giro più il resto. */
    Edit angle(double deg) {
        int t = (int) Math.round(deg / 90);
        Edit e = turn(t - turns);
        return e.tilt(deg - t * 90);
    }

    Edit frame(double cx, double cy, double w, double h) {
        return new Edit(W, H, cx, cy, w, h, turns, fine, sx, sy, ink, items, info);
    }

    Edit whole() {
        boolean odd = (turns & 1) != 0;
        return frame(W / 2.0, H / 2.0, odd ? H : W, odd ? W : H);
    }

    Edit scale(double sx, double sy) {
        return new Edit(W, H, cx, cy, bw, bh, turns, fine, sx, sy, ink, items, info);
    }

    Edit ink(Stroke[] ink) {
        return new Edit(W, H, cx, cy, bw, bh, turns, fine, sx, sy, ink, items, info);
    }

    Edit plus(Stroke s) {
        Stroke[] l = java.util.Arrays.copyOf(ink, ink.length + 1);
        l[ink.length] = s;
        return ink(l);
    }

    Edit items(Item[] items) {
        return new Edit(W, H, cx, cy, bw, bh, turns, fine, sx, sy, ink, items, info);
    }

    Edit info(Meta info) {
        return new Edit(W, H, cx, cy, bw, bh, turns, fine, sx, sy, ink, items, info);
    }

    /** Con una cosa cambiata, aggiunta (at = -1) o tolta (i = null). */
    Edit put(int at, Item i) {
        java.util.List<Item> l = new java.util.ArrayList<>(java.util.Arrays.asList(items));
        if (at < 0) l.add(i); else if (i == null) l.remove(at); else l.set(at, i);
        return items(l.toArray(NONE));
    }

    /** Il riquadro sta dentro l'originale? */
    boolean fits(double cx, double cy, double w, double h) {
        double x = reachX(w, h) - 1e-6, y = reachY(w, h) - 1e-6;
        return cx >= x && cx <= W - x && cy >= y && cy <= H - y;
    }

    /** Da pixel dell'originale a pixel finali. */
    Matrix matrix() {
        double x = outW() / w, y = outH() / h;
        Matrix m = new Matrix();
        m.setValues(new float[] {
            (float) (x * cos), (float) (-x * sin), (float) (x * (w / 2 - cos * cx + sin * cy)),
            (float) (y * sin), (float) (y * cos), (float) (y * (h / 2 - sin * cx - cos * cy)), 0, 0, 1,
        });
        return m;
    }

    /** Si vede la stessa immagine? */
    boolean looks(Edit e) {
        return e.cx == cx && e.cy == cy && e.w == w && e.h == h && e.bw == bw && e.bh == bh && e.turns == turns && e.fine == fine && e.sx == sx && e.sy == sy && java.util.Arrays.equals(e.ink, ink) && java.util.Arrays.equals(e.items, items);
    }

    boolean same(Edit e) {
        return looks(e) && e.info == info;
    }

    /* ---------- se Android chiude l'app ---------- */

    void write(DataOutputStream o) throws IOException {
        for (double d : new double[] { W, H, cx, cy, bw, bh, turns, fine, sx, sy, ink.length, items.length }) o.writeDouble(d);
        for (Stroke s : ink) s.write(o);
        for (Item i : items) i.write(o);
        info.save(o);
    }

    static Edit read(DataInputStream i) throws IOException {
        double[] d = new double[12];
        for (int k = 0; k < d.length; k++) d[k] = i.readDouble();
        Stroke[] ink = new Stroke[(int) d[10]];
        for (int k = 0; k < ink.length; k++) ink[k] = Stroke.read(i);
        Item[] items = new Item[(int) d[11]];
        for (int k = 0; k < items.length; k++) items[k] = Item.read(i);
        return new Edit((int) d[0], (int) d[1], d[2], d[3], d[4], d[5], (int) d[6], d[7], d[8], d[9], ink, items, Meta.load(i));
    }
}
