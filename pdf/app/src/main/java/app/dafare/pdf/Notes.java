package app.dafare.pdf;

import android.content.Context;
import android.graphics.*;
import android.os.ParcelFileDescriptor;
import android.text.StaticLayout;
import android.text.TextPaint;
import com.tom_roush.pdfbox.cos.*;
import com.tom_roush.pdfbox.pdmodel.PDDocument;
import com.tom_roush.pdfbox.pdmodel.PDPage;
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle;
import com.tom_roush.pdfbox.pdmodel.encryption.AccessPermission;
import com.tom_roush.pdfbox.text.PDFTextStripper;
import com.tom_roush.pdfbox.text.TextPosition;
import com.tom_roush.pdfbox.util.Matrix;
import java.io.*;
import java.util.*;

/**
 * Le annotazioni nel PDF: quelle previste dal formato (Highlight, Underline, StrikeOut, FreeText), con il loro disegno,
 * così si vedono e si gestiscono anche con altri programmi.
 */
final class Notes {

    private static final COSName QUADS = COSName.getPDFName("QuadPoints"), OURS = COSName.getPDFName("DaFare"), POPUP = COSName.getPDFName("Popup"), REPLY = COSName.getPDFName("IRT"), ALPHA = COSName.getPDFName("CA");
    private static final String[] KINDS = { "Highlight", "Underline", "StrikeOut", "FreeText" };

    static boolean allowed(PDDocument d) {
        AccessPermission may = d.getCurrentAccessPermission();
        return !d.isEncrypted() || may.isOwnerPermission() || may.canModify() || may.canModifyAnnotations();
    }

    /* ---------- leggere ---------- */

    /** Dal punto del PDF, rispetto all'angolo della parte visibile, alle frazioni della pagina come si vede. */
    static float[] frac(PDRectangle b, int rot, float x, float y) {
        float u = x / b.getWidth(), v = y / b.getHeight();
        switch (rot) {
            case 90:
                return new float[] { v, u };
            case 180:
                return new float[] { 1 - u, v };
            case 270:
                return new float[] { 1 - v, 1 - u };
            default:
                return new float[] { u, 1 - v };
        }
    }

    private static int turned(PDPage p) {
        return Math.floorMod(p.getRotation(), 360);
    }

    private static COSArray list(PDPage p) {
        COSBase a = p.getCOSObject().getDictionaryObject(COSName.ANNOTS);
        return a instanceof COSArray ? (COSArray) a : new COSArray();
    }

    /** Quelle che l'app sa ridisegnare uguali, e quindi cambiare: testo segnato da chiunque, caselle solo sue. */
    static List<Mark> read(PDPage page) {
        List<Mark> out = new ArrayList<>();
        COSArray all = list(page);
        PDRectangle box = page.getCropBox();
        int rot = turned(page);
        for (int i = 0; i < all.size(); i++) {
            if (!(all.getObject(i) instanceof COSDictionary)) continue;
            try {
                Mark m = one((COSDictionary) all.getObject(i), i, box, rot);
                if (m != null) out.add(m);
            } catch (RuntimeException ignored) {} // scritta male: resta com'è
        }
        return out;
    }

    private static Mark one(COSDictionary o, int i, PDRectangle box, int rot) {
        String type = o.getNameAsString(COSName.SUBTYPE);
        int kind = Arrays.asList(KINDS).indexOf(type);
        if (kind < 0 || (o.getInt(COSName.F, 0) & 0x22) != 0) return null; // nascosta
        float x0 = box.getLowerLeftX(), y0 = box.getLowerLeftY();
        if (kind == Mark.TEXT) {
            if (!(o.getDictionaryObject(OURS) instanceof COSDictionary) || !(o.getDictionaryObject(COSName.RECT) instanceof COSArray)) return null;
            COSDictionary d = (COSDictionary) o.getDictionaryObject(OURS);
            PDRectangle r = new PDRectangle((COSArray) o.getDictionaryObject(COSName.RECT));
            float[] a = frac(box, rot, r.getLowerLeftX() - x0, r.getLowerLeftY() - y0), b = frac(box, rot, r.getUpperRightX() - x0, r.getUpperRightY() - y0);
            return new Mark(kind, d.getInt("Testo", Color.BLACK), d.getInt("Bordo", 0), d.getInt("Sfondo", 0), Math.max(4, d.getFloat("Corpo", 12)), Math.floorMod(d.getInt("Giro", 0) - rot, 360), i, o.getString(COSName.CONTENTS, ""),
                new float[] { Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]) });
        }
        COSBase q = o.getDictionaryObject(QUADS);
        if (!(q instanceof COSArray) || ((COSArray) q).size() < 8 || ((COSArray) q).size() % 8 != 0) return null;
        float[] p = ((COSArray) q).toFloatArray(), at = new float[p.length];
        for (int k = 0; k < p.length; k += 8) {
            // Quasi tutti scrivono alto sx, alto dx, basso sx, basso dx; la norma invece dice in giro da basso sx.
            boolean around = Math.hypot(p[k + 4] - p[k + 2], p[k + 5] - p[k + 3]) < Math.hypot(p[k + 4] - p[k], p[k + 5] - p[k + 1]) - .01;
            int[] order = around ? new int[] { 6, 4, 0, 2 } : new int[] { 0, 2, 4, 6 };
            for (int j = 0; j < 4; j++) {
                float[] f = frac(box, rot, p[k + order[j]] - x0, p[k + order[j] + 1] - y0);
                at[k + j * 2] = f[0];
                at[k + j * 2 + 1] = f[1];
            }
        }
        int alpha = Math.round(255 * Math.max(0, Math.min(1, o.getFloat(ALPHA, 1))));
        return new Mark(kind, rgb(o.getDictionaryObject(COSName.C)) & 0xffffff | alpha << 24, 0, 0, 0, 0, i, "", at);
    }

    private static int rgb(COSBase b) {
        float[] c = b instanceof COSArray ? ((COSArray) b).toFloatArray() : new float[0];
        if (c.length == 1) return Color.rgb(part(c[0]), part(c[0]), part(c[0]));
        if (c.length == 3) return Color.rgb(part(c[0]), part(c[1]), part(c[2]));
        if (c.length == 4) return Color.rgb(part((1 - c[0]) * (1 - c[3])), part((1 - c[1]) * (1 - c[3])), part((1 - c[2]) * (1 - c[3])));
        return Color.BLACK;
    }

    private static int part(float f) {
        return Math.round(255 * Math.max(0, Math.min(1, f)));
    }

    /** Il PDF tenuto aperto mentre si annota: dove sono le parole, e cosa è già segnato. Da un filo solo, mai il principale. */
    static final class Look implements Closeable {

        private final PDDocument d;
        final boolean allowed;

        Look(Context c, ParcelFileDescriptor file, String password) throws IOException {
            d = Engine.load(c, file, password);
            allowed = allowed(d);
        }

        List<Mark> marks(int page) {
            return read(d.getPage(page));
        }

        List<Word> words(int page) {
            try {
                PDPage p = d.getPage(page);
                Words w = new Words(p.getCropBox(), turned(p));
                w.setStartPage(page + 1);
                w.setEndPage(page + 1);
                w.writeText(d, new Writer() {
                    @Override
                    public void write(char[] b, int from, int n) {}

                    @Override
                    public void flush() {}

                    @Override
                    public void close() {}
                });
                return w.found;
            } catch (IOException | RuntimeException e) {
                return new ArrayList<>(); // un font rovinato: si segna a mano libera
            }
        }

        @Override
        public void close() throws IOException {
            d.close();
        }
    }

    /** Le parole nell'ordine in cui il PDF le scrive, che nelle pagine a colonne è quello di lettura. */
    private static final class Words extends PDFTextStripper {

        final List<Word> found = new ArrayList<>();
        private final PDRectangle box;
        private final int rot;

        Words(PDRectangle box, int rot) throws IOException {
            this.box = box;
            this.rot = rot;
        }

        private final List<TextPosition> word = new ArrayList<>();
        private float endX, endY; // fin dove arriva la parola

        /** PDFBox raggruppa bene solo il testo orizzontale: qui contano la base e la distanza, in qualunque verso. */
        @Override
        protected void processTextPosition(TextPosition t) {
            String s = t.getUnicode();
            if (s == null || s.trim().isEmpty() || s.equals("\u00a0")) {
                close();
                return;
            }
            Matrix m = t.getTextMatrix();
            float x = m.getTranslateX(), y = m.getTranslateY();
            if (!word.isEmpty()) {
                Matrix o = word.get(0).getTextMatrix();
                float wx = o.getValue(0, 0), wy = o.getValue(0, 1), n = (float) Math.hypot(wx, wy), high = (float) Math.hypot(o.getValue(1, 0), o.getValue(1, 1));
                float dx = x - endX, dy = y - endY, ahead = (dx * wx + dy * wy) / n, aside = Math.abs(dx * wy - dy * wx) / n;
                float same = (m.getValue(0, 0) * wx + m.getValue(0, 1) * wy) / n / (float) Math.hypot(m.getValue(0, 0), m.getValue(0, 1));
                if (!(aside < high * .45f && ahead < high * .2f && ahead > -high * 1.2f && same > .99f)) close();
                else {
                    word.add(t);
                    if ((t.getEndX() - endX) * wx + (t.getEndY() - endY) * wy > 0) end(o, t, wx / n, wy / n);
                    return;
                }
            }
            word.add(t);
            endX = t.getEndX();
            endY = t.getEndY();
        }

        /** La fine resta sulla base della prima lettera, anche se l'ultima è un apice. */
        private void end(Matrix o, TextPosition t, float wx, float wy) {
            float far = (t.getEndX() - o.getTranslateX()) * wx + (t.getEndY() - o.getTranslateY()) * wy;
            endX = o.getTranslateX() + far * wx;
            endY = o.getTranslateY() + far * wy;
        }

        @Override
        public void processPage(PDPage page) throws IOException {
            super.processPage(page);
            close();
        }

        private void close() {
            if (word.isEmpty()) return;
            TextPosition a = word.get(0);
            Matrix m = a.getTextMatrix();
            float ux = m.getValue(1, 0), uy = m.getValue(1, 1); // un corpo, dalla base verso l'alto
            boolean ocr = a.getFont() != null && "GlyphLessFont".equals(a.getFont().getName());
            float below = ocr ? 0 : .24f, high = ocr ? 1 : 1.04f;
            float x0 = m.getTranslateX() - ux * below, y0 = m.getTranslateY() - uy * below, x1 = endX - ux * below, y1 = endY - uy * below;
            StringBuilder s = new StringBuilder();
            for (TextPosition t : word) s.append(t.getUnicode());
            word.clear();
            if (Math.hypot(ux, uy) < .5 || Math.hypot(x1 - x0, y1 - y0) < .2) return;
            float[] p = frac(box, rot, x0, y0), q = frac(box, rot, x1, y1), t = frac(box, rot, x0 + ux * high, y0 + uy * high);
            if (p[0] < -.02f || p[0] > 1.02f || p[1] < -.02f || p[1] > 1.02f) return; // fuori dalla parte che si vede
            found.add(new Word(s.toString(), p[0], p[1], q[0], q[1], t[0] - p[0], t[1] - p[1], false));
        }
    }

    /** Tutte quelle del file, per indice di pagina. Android disegna le pagine senza annotazioni: queste le disegna l'app. */
    static Map<Integer, List<Mark>> all(Context c, ParcelFileDescriptor file, String password) throws IOException {
        Map<Integer, List<Mark>> had = new HashMap<>();
        try (PDDocument d = Engine.load(c, file, password)) {
            int i = 0;
            for (PDPage p : d.getPages()) {
                List<Mark> l = read(p);
                if (!l.isEmpty()) had.put(i, l);
                i++;
            }
        }
        return had;
    }

    /* ---------- scrivere ---------- */

    private static void remove(PDPage page, List<Mark> dead) {
        COSArray all = list(page), left = new COSArray();
        Set<COSBase> out = Collections.newSetFromMap(new IdentityHashMap<>());
        for (Mark m : dead) {
            COSDictionary o = (COSDictionary) all.getObject(m.origin);
            out.add(o);
            if (o.getDictionaryObject(POPUP) != null) out.add(o.getDictionaryObject(POPUP));
        }
        for (int i = 0; i < all.size(); i++) { // anche i commenti in risposta
            COSBase o = all.getObject(i);
            boolean reply = o instanceof COSDictionary && ((COSDictionary) o).getDictionaryObject(REPLY) != null && out.contains(((COSDictionary) o).getDictionaryObject(REPLY));
            if (o != null && !out.contains(o) && !reply) left.add(all.get(i));
        }
        if (left.size() == 0) page.getCOSObject().removeItem(COSName.ANNOTS); else page.getCOSObject().setItem(COSName.ANNOTS, left);
    }

    /** lifted: le annotazioni del file sono tra quelle date, e quelle che non ci sono più vanno tolte. */
    static void write(Context c, PDDocument d, PDPage page, List<Mark> marks, boolean lifted) throws IOException {
        if (lifted) {
            List<Mark> dead = read(page);
            Set<Integer> alive = new HashSet<>();
            for (Mark m : marks) alive.add(m.origin);
            dead.removeIf((m) -> alive.contains(m.origin));
            if (!dead.isEmpty()) remove(page, dead);
        }
        COSArray all = new COSArray();
        all.addAll(list(page));
        int had = all.size();
        for (Mark m : marks) if (m.origin < 0) all.add(make(c, d, page, m));
        if (all.size() > had) page.getCOSObject().setItem(COSName.ANNOTS, all);
    }

    private static COSDictionary make(Context c, PDDocument d, PDPage page, Mark m) throws IOException {
        PDRectangle box = page.getCropBox();
        int rot = turned(page);
        boolean lying = rot % 180 != 0;
        float pw = lying ? box.getHeight() : box.getWidth(), ph = lying ? box.getWidth() : box.getHeight();
        COSDictionary o = new COSDictionary(), res = new COSDictionary();
        StringBuilder s = new StringBuilder("q\n");
        float[] span;
        if (m.kind == Mark.TEXT) {
            PointF a = Engine.at(box, rot, m.at[0], m.at[1]), b = Engine.at(box, rot, m.at[2], m.at[3]);
            span = new float[] { Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y) };
            box(c, m, box, rot, pw, ph, s);
            COSDictionary ours = new COSDictionary();
            ours.setInt("Testo", m.color);
            ours.setInt("Bordo", m.border);
            ours.setInt("Sfondo", m.fill);
            ours.setFloat("Corpo", m.size);
            ours.setInt("Giro", (rot + m.rot) % 360);
            o.setItem(OURS, ours);
            o.setString(COSName.CONTENTS, m.text);
            o.setString(COSName.DA, color(m.color) + " rg /Helv " + n(m.size) + " Tf");
            if (m.fill != 0) o.setItem(COSName.C, shade(m.fill));
            COSDictionary edge = new COSDictionary();
            edge.setFloat(COSName.W, m.border == 0 ? 0 : Mark.EDGE);
            o.setItem(COSName.BS, edge);
            if ((rot + m.rot) % 360 != 0) o.setInt(COSName.ROTATE, (360 - (rot + m.rot) % 360) % 360);
        } else {
            float[] q = new float[m.at.length];
            for (int i = 0; i < q.length; i += 2) {
                PointF p = Engine.at(box, rot, m.at[i], m.at[i + 1]);
                q[i] = p.x;
                q[i + 1] = p.y;
            }
            span = new float[] { Float.MAX_VALUE, Float.MAX_VALUE, -Float.MAX_VALUE, -Float.MAX_VALUE };
            for (int i = 0; i < q.length; i++) {
                span[i % 2] = Math.min(span[i % 2], q[i]);
                span[i % 2 + 2] = Math.max(span[i % 2 + 2], q[i]);
            }
            COSArray quads = new COSArray();
            quads.setFloatArray(q);
            o.setItem(QUADS, quads);
            o.setItem(COSName.C, shade(m.color));
            int alpha = m.color >>> 24;
            if (alpha < 255) o.setFloat(ALPHA, alpha / 255f);
            COSDictionary look = new COSDictionary(), looks = new COSDictionary();
            if (m.kind == Mark.HIGH) look.setName("BM", "Multiply");
            look.setFloat("ca", alpha / 255f);
            looks.setItem(COSName.getPDFName("G"), look);
            res.setItem(COSName.EXT_G_STATE, looks);
            s.append("/G gs ").append(color(m.color)).append(" rg\n");
            for (int i = 0; i < q.length; i += 8) {
                float[] b = Mark.band(q, i, m.low(), m.top(), 1, 1);
                for (int k = 0; k < 8; k += 2) s.append(n(b[k])).append(' ').append(n(b[k + 1])).append(k == 0 ? " m " : " l ");
                s.append("h\n");
            }
            s.append("f\n");
        }
        s.append("Q\n");
        COSArray rect = new COSArray();
        rect.setFloatArray(span);

        COSStream form = d.getDocument().createCOSStream();
        form.setItem(COSName.TYPE, COSName.XOBJECT);
        form.setItem(COSName.SUBTYPE, COSName.FORM);
        form.setItem(COSName.BBOX, rect);
        form.setItem(COSName.RESOURCES, res);
        if (m.kind == Mark.HIGH) { // senza gruppo alcuni programmi coprono il testo invece di lasciarlo vedere
            COSDictionary group = new COSDictionary();
            group.setItem(COSName.S, COSName.TRANSPARENCY);
            form.setItem(COSName.GROUP, group);
        }
        try (OutputStream out = form.createOutputStream(COSName.FLATE_DECODE)) {
            out.write(s.toString().getBytes("US-ASCII"));
        }
        COSDictionary looks = new COSDictionary();
        looks.setItem(COSName.N, form);
        o.setItem(COSName.TYPE, COSName.ANNOT);
        o.setName(COSName.SUBTYPE, KINDS[m.kind]);
        o.setItem(COSName.RECT, rect);
        o.setItem(COSName.P, page);
        o.setInt(COSName.F, 4); // si stampa
        o.setString(COSName.NM, UUID.randomUUID().toString());
        o.setDate(COSName.M, Calendar.getInstance());
        o.setItem(COSName.AP, looks);
        return o;
    }

    /** La casella come sullo schermo: le lettere diventano contorni, così si vedono uguali dappertutto e in ogni alfabeto. */
    private static void box(Context c, Mark m, PDRectangle box, int rot, float pw, float ph, StringBuilder s) {
        Mark.face(c);
        Mark fresh = m.text(m.text); // l'impaginazione non si divide con il filo principale
        RectF r = fresh.frame(pw, ph);
        android.graphics.Matrix back = new android.graphics.Matrix();
        Mark.upright(m.rot, pw, ph).invert(back);
        // Dai punti della casella dritta a quelli del PDF: il disegno poi resta nelle coordinate sue.
        float[] k = { 0, 0, 1, 0, 0, 1 };
        back.mapPoints(k);
        PointF[] e = new PointF[3];
        for (int i = 0; i < 3; i++) e[i] = Engine.at(box, rot, k[i * 2] / pw, k[i * 2 + 1] / ph);
        for (float v : new float[] { e[1].x - e[0].x, e[1].y - e[0].y, e[2].x - e[0].x, e[2].y - e[0].y }) s.append(Math.round(v)).append(' ');
        s.append(n(e[0].x)).append(' ').append(n(e[0].y)).append(" cm\n");
        if (m.fill != 0) s.append(color(m.fill)).append(" rg ").append(n(r.left)).append(' ').append(n(r.top)).append(' ').append(n(r.width())).append(' ').append(n(r.height())).append(" re f\n");
        if (m.border != 0) s.append(color(m.border)).append(" RG ").append(n(Mark.EDGE)).append(" w ").append(n(r.left + Mark.EDGE / 2)).append(' ').append(n(r.top + Mark.EDGE / 2)).append(' ')
            .append(n(r.width() - Mark.EDGE)).append(' ').append(n(r.height() - Mark.EDGE)).append(" re S\n");
        StaticLayout l = fresh.layout(r.width());
        float big = 16; // i contorni si prendono da lettere grandi, per non perdere dettagli
        TextPaint pen = Mark.pen(m.size * big, m.color);
        s.append(color(m.color)).append(" rg\n");
        Path line = new Path(), piece = new Path();
        PathMeasure walk = new PathMeasure();
        for (int i = 0; i < l.getLineCount(); i++) {
            pen.getTextPath(m.text, l.getLineStart(i), l.getLineVisibleEnd(i), 0, 0, line);
            if (line.isEmpty()) continue;
            float x = r.left + Mark.PAD + l.getLineLeft(i), y = r.top + Mark.PAD + l.getLineBaseline(i);
            walk.setPath(line, false);
            do {
                piece.rewind();
                if (!walk.getSegment(0, walk.getLength(), piece, true)) continue;
                float[] p = piece.approximate(.6f);
                for (int j = 0; j + 2 < p.length; j += 3) s.append(n(x + p[j + 1] / big)).append(' ').append(n(y + p[j + 2] / big)).append(j == 0 ? " m\n" : " l\n");
                s.append("h\n");
            } while (walk.nextContour());
            s.append("f\n");
        }
    }

    private static COSArray shade(int c) {
        COSArray a = new COSArray();
        a.setFloatArray(new float[] { Color.red(c) / 255f, Color.green(c) / 255f, Color.blue(c) / 255f });
        return a;
    }

    private static String color(int c) {
        return n(Color.red(c) / 255f) + ' ' + n(Color.green(c) / 255f) + ' ' + n(Color.blue(c) / 255f);
    }

    /** Tre cifre, senza String.format: con migliaia di numeri sarebbe lento. */
    static String n(float v) {
        long k = Math.round(v * 1000.0);
        String sign = k < 0 ? "-" : "";
        k = Math.abs(k);
        if (k % 1000 == 0) return sign + k / 1000;
        String f = String.valueOf(1000 + k % 1000).substring(1);
        int end = f.endsWith("00") ? 1 : f.endsWith("0") ? 2 : 3;
        return sign + k / 1000 + '.' + f.substring(0, end);
    }
}
