package app.dafare.immagini;

import android.graphics.*;
import java.io.*;
import java.util.function.BooleanSupplier;

/** Dall'originale all'immagine finita, alla massima risoluzione. Si decodifica solo la parte che serve, già rimpicciolita se si riduce. */
final class Out {

    private static final int BAND = 1024;

    static Bitmap render(ImageDecoder.Source from, Edit e) throws IOException {
        int ow = e.outW(), oh = e.outH();
        double k = Math.min(1, Math.max(e.sx, e.sy));
        int tw = (int) Math.max(1, Math.round(e.W * k)), th = (int) Math.max(1, Math.round(e.H * k));
        double kx = (double) tw / e.W, ky = (double) th / e.H, rx = e.reachX(e.w, e.h), ry = e.reachY(e.w, e.h);
        Rect part = new Rect((int) Math.max(0, Math.floor((e.cx - rx) * kx + .01)), (int) Math.max(0, Math.floor((e.cy - ry) * ky + .01)),
            (int) Math.min(tw, Math.ceil((e.cx + rx) * kx - .01)), (int) Math.min(th, Math.ceil((e.cy + ry) * ky - .01)));
        if (part.width() < 1) part.right = part.left + 1;
        if (part.height() < 1) part.bottom = part.top + 1;
        Bitmap src = ImageDecoder.decodeBitmap(from, (d, info, s) -> {
            d.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            d.setMutableRequired(true);
            d.setOnPartialImageListener((x) -> true);
            if (tw != e.W || th != e.H) d.setTargetSize(tw, th);
            if (part.width() != tw || part.height() != th) d.setCrop(part);
        });
        boolean straight = e.fine == 0 && Math.floorMod(e.turns, 4) == 0 && src.getWidth() == ow && src.getHeight() == oh && src.getConfig() == Bitmap.Config.ARGB_8888;
        Matrix m = e.matrix(), put = new Matrix(m);
        put.preScale((float) (1 / kx), (float) (1 / ky));
        put.preTranslate(part.left, part.top);
        Bitmap out = src;
        if (!straight) {
            ColorSpace s = src.getColorSpace();
            if (!(s instanceof ColorSpace.Rgb) || ((ColorSpace.Rgb) s).getTransferParameters() == null) s = ColorSpace.get(ColorSpace.Named.SRGB);
            out = Bitmap.createBitmap(ow, oh, Bitmap.Config.ARGB_8888, src.hasAlpha(), s);
            Paint p = new Paint();
            boolean exact = e.fine == 0 && e.sx == 1 && e.sy == 1;
            p.setFilterBitmap(!exact);
            new Canvas(out).drawBitmap(src, put, p);
        }
        marks(new Canvas(out), m, e, ow, oh);
        if (android.os.Build.VERSION.SDK_INT >= 34) Hdr.carry(src, out, put, m, e);
        if (out != src) src.recycle();
        return out;
    }

    private static void marks(Canvas c, Matrix m, Edit e, int ow, int oh) {
        c.save();
        c.concat(m);
        for (Item i : e.items) if (i.hides()) i.draw(c);
        c.restore();
        boolean rubbed = false;
        for (Stroke s : e.ink) rubbed |= s.color == 0;
        Paint pen = Stroke.paint();
        // La gomma cancella solo i tratti: servono a parte, a fasce per non raddoppiare la memoria.
        for (int y = 0; y < oh && e.ink.length > 0; y += rubbed ? BAND : oh) {
            c.save();
            if (rubbed) {
                c.clipRect(0, y, ow, Math.min(oh, y + BAND));
                c.saveLayer(0, y, ow, Math.min(oh, y + BAND), null);
            }
            c.concat(m);
            for (Stroke s : e.ink) {
                s.style(pen);
                if (!c.quickReject(s.box())) c.drawPath(s.path(), pen);
            }
            if (rubbed) c.restore();
            c.restore();
        }
        c.save();
        c.concat(m);
        for (Item i : e.items) if (!i.hides()) i.draw(c);
        c.restore();
    }

    /** Le foto "Ultra HDR" portano una seconda immagine con la luce in più: segue le stesse modifiche. */
    @androidx.annotation.RequiresApi(34)
    private static final class Hdr {

        static void carry(Bitmap src, Bitmap out, Matrix put, Matrix m, Edit e) {
            Gainmap g = src.getGainmap();
            if (g == null) return;
            try {
                Bitmap in = g.getGainmapContents();
                boolean thin = in.getConfig() == Bitmap.Config.ALPHA_8;
                float q = (float) in.getWidth() / src.getWidth();
                Bitmap to = Bitmap.createBitmap(Math.max(1, Math.round(out.getWidth() * q)), Math.max(1, Math.round(out.getHeight() * q)), thin ? Bitmap.Config.ALPHA_8 : Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(to);
                float x = (float) to.getWidth() / out.getWidth(), y = (float) to.getHeight() / out.getHeight();
                Matrix all = new Matrix(put);
                all.postScale(x, y);
                all.preScale((float) src.getWidth() / in.getWidth(), (float) src.getHeight() / in.getHeight());
                if (!thin) c.drawColor(Color.BLACK);
                c.drawBitmap(in, all, new Paint(Paint.FILTER_BITMAP_FLAG));
                // Dove si è nascosto o scritto niente luce in più: lì si leggerebbe ancora la forma di quello che c'era.
                c.scale(x, y);
                c.concat(m);
                Paint p = new Paint();
                p.setBlendMode(thin ? BlendMode.DST_OUT : BlendMode.SRC_OVER);
                float edge = 2 / q;
                for (Item i : e.items) {
                    if (i.kind == Item.TEXT && i.fill == 0) continue;
                    c.save();
                    c.translate((float) i.cx, (float) i.cy);
                    c.rotate((float) i.tilt);
                    c.drawRect((float) (-i.w / 2) - edge, (float) (-i.h / 2) - edge, (float) (i.w / 2) + edge, (float) (i.h / 2) + edge, p);
                    c.restore();
                }
                Gainmap n = new Gainmap(to);
                float[] v = g.getRatioMin();
                n.setRatioMin(v[0], v[1], v[2]);
                v = g.getRatioMax();
                n.setRatioMax(v[0], v[1], v[2]);
                v = g.getGamma();
                n.setGamma(v[0], v[1], v[2]);
                v = g.getEpsilonSdr();
                n.setEpsilonSdr(v[0], v[1], v[2]);
                v = g.getEpsilonHdr();
                n.setEpsilonHdr(v[0], v[1], v[2]);
                n.setDisplayRatioForFullHdr(g.getDisplayRatioForFullHdr());
                n.setMinDisplayRatioForHdrTransition(g.getMinDisplayRatioForHdrTransition());
                out.setGainmap(n);
            } catch (RuntimeException | OutOfMemoryError x) {
                out.setGainmap(null); // resta una foto normale
            }
        }
    }

    /** Scrive il file. Se intanto non serve più (stop), si interrompe. */
    static void encode(Bitmap b, String type, int quality, Meta meta, File to, BooleanSupplier stop) throws IOException {
        boolean jpeg = type.equals("image/jpeg"), png = type.equals("image/png");
        if (jpeg && b.hasAlpha()) { // il JPEG non ha trasparenza: sotto ci va il bianco, non il nero
            Bitmap w = Bitmap.createBitmap(b.getWidth(), b.getHeight(), Bitmap.Config.ARGB_8888, false, b.getColorSpace() == null ? ColorSpace.get(ColorSpace.Named.SRGB) : b.getColorSpace());
            Canvas c = new Canvas(w);
            c.drawColor(Color.WHITE);
            c.drawBitmap(b, 0, 0, null);
            b = w;
        }
        Bitmap.CompressFormat f = jpeg ? Bitmap.CompressFormat.JPEG : png ? Bitmap.CompressFormat.PNG : android.os.Build.VERSION.SDK_INT >= 30 ? Bitmap.CompressFormat.WEBP_LOSSY : Bitmap.CompressFormat.WEBP;
        try (Insert o = new Insert(new BufferedOutputStream(new FileOutputStream(to), 1 << 16), jpeg, png ? meta.png() : null, meta, stop)) {
            if (!b.compress(f, quality, o)) throw new IOException("compress");
        }
        if (jpeg || png || meta.empty()) return;
        byte[] all = meta.webp(java.nio.file.Files.readAllBytes(to.toPath()), b.getWidth(), b.getHeight());
        java.nio.file.Files.write(to.toPath(), all);
    }

    /** Aggiunge i dati della foto al loro posto mentre il file si scrive, senza riscriverlo dopo. */
    private static final class Insert extends FilterOutputStream {

        private final boolean jpeg;
        private final byte[] extra; // PNG
        private final Meta meta;
        private final BooleanSupplier stop;
        private ByteArrayOutputStream head = new ByteArrayOutputStream(1 << 16);

        Insert(OutputStream o, boolean jpeg, byte[] extra, Meta meta, BooleanSupplier stop) {
            super(o);
            this.jpeg = jpeg;
            this.extra = extra;
            this.meta = meta;
            this.stop = stop;
            if (!jpeg && extra == null) head = null;
        }

        @Override
        public void write(int b) throws IOException {
            write(new byte[] { (byte) b }, 0, 1);
        }

        @Override
        public void write(byte[] b, int at, int n) throws IOException {
            if (stop.getAsBoolean()) throw new InterruptedIOException();
            if (head == null) {
                out.write(b, at, n);
                return;
            }
            head.write(b, at, n);
            byte[] h = head.toByteArray();
            if (!jpeg) {
                if (h.length < 33) return;
                out.write(h, 0, 33);
                out.write(extra);
                out.write(h, 33, h.length - 33);
            } else {
                int i = 2;
                while (i + 4 <= h.length && (h[i + 1] & 255) != 0xda) i += 2 + ((h[i + 2] & 255) << 8 | h[i + 3] & 255);
                if (i + 4 > h.length) return; // l'inizio non è ancora tutto
                out.write(meta.jpeg(h));
            }
            head = null;
        }
    }

    /* ---------- PDF ---------- */

    /** Nei colori che un PDF si aspetta, senza trasparenza e senza luce in più. */
    static Bitmap plain(Bitmap b) {
        Bitmap w = Bitmap.createBitmap(b.getWidth(), b.getHeight(), Bitmap.Config.ARGB_8888, false);
        Canvas c = new Canvas(w);
        c.drawColor(Color.WHITE);
        c.drawBitmap(b, 0, 0, null);
        return w;
    }

    /** Una pagina con l'immagine e sopra, invisibile, il testo riconosciuto: si cerca e si copia in tutti i lettori. */
    static void pdf(File jpeg, int w, int h, java.util.List<Ocr.Word> words, byte[] font, File to) throws IOException {
        double s = 842.0 / Math.max(w, h); // il lato lungo di un A4
        StringBuilder c = new StringBuilder();
        c.append("q ").append(num(w * s)).append(" 0 0 ").append(num(h * s)).append(" 0 0 cm /I Do Q\nBT 3 Tr\n");
        for (Ocr.Word o : words) {
            float[] p = o.at; // in giro dall'alto a sinistra
            double x = p[4] - p[6], y = p[5] - p[7], wide = Math.hypot(x, y) * s, high = Math.hypot(p[0] - p[6], p[1] - p[7]) * s;
            if (wide < .01 || high < .01) continue;
            double cos = x * s / wide, sin = -y * s / wide, up = high * .2; // la linea di base sta un po' sopra il fondo
            c.append("/F ").append(num(high)).append(" Tf ").append(num(100 * wide / (o.text.length() * .5 * high))).append(" Tz ");
            for (double v : new double[] { cos, sin, -sin, cos, p[6] * s - sin * up, (h - p[7]) * s + cos * up }) c.append(num(v)).append(' ');
            c.append("Tm <");
            String t = o.text + (o.after.equals(" ") ? " " : "");
            for (int i = 0; i < t.length(); i++) c.append(String.format("%04X", (int) t.charAt(i)));
            c.append("> Tj\n");
        }
        c.append("ET");
        byte[] map = new byte[1 << 17]; // ogni lettera usa lo stesso segno vuoto
        for (int i = 1; i < map.length; i += 2) map[i] = 1;
        String uni = "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n"
            + "1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n100 beginbfrange\n";
        StringBuilder u = new StringBuilder(uni);
        for (int i = 0; i < 256; i++) { // un intervallo non può passare da un byte alto all'altro, e al massimo 100 per volta
            if (i == 100) u.append("endbfrange\n100 beginbfrange\n");
            if (i == 200) u.append("endbfrange\n56 beginbfrange\n");
            u.append(String.format("<%02X00> <%02XFF> <%02X00>\n", i, i, i));
        }
        u.append("endbfrange\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend");
        try (Counter o = new Counter(new BufferedOutputStream(new FileOutputStream(to), 1 << 16))) {
            java.util.List<Long> at = new java.util.ArrayList<>();
            o.text("%PDF-1.5\n%\u00e2\u00e3\u00cf\u00d3\n");
            String[] plain = { "<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + num(w * s) + " " + num(h * s) + "] /Contents 4 0 R /Resources << /XObject << /I 5 0 R >> /Font << /F 6 0 R >> >> >>" };
            for (String x : plain) object(o, at, x);
            stream(o, at, "", c.toString().getBytes("ISO-8859-1"));
            at.add(o.n);
            o.text(at.size() + " 0 obj\n<< /Type /XObject /Subtype /Image /Width " + w + " /Height " + h + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + jpeg.length() + " >>\nstream\n");
            try (InputStream in = new FileInputStream(jpeg)) {
                Files.pour(in, o);
            }
            o.text("\nendstream\nendobj\n");
            object(o, at, "<< /Type /Font /Subtype /Type0 /BaseFont /GlyphLessFont /Encoding /Identity-H /DescendantFonts [7 0 R] /ToUnicode 10 0 R >>");
            object(o, at, "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /GlyphLessFont /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 8 0 R /DW 500 /CIDToGIDMap 9 0 R >>");
            object(o, at, "<< /Type /FontDescriptor /FontName /GlyphLessFont /Flags 5 /FontBBox [0 0 500 1000] /ItalicAngle 0 /Ascent 1000 /Descent -1 /CapHeight 1000 /StemV 80 /FontFile2 11 0 R >>");
            stream(o, at, "", map);
            stream(o, at, "", u.toString().getBytes("ISO-8859-1"));
            stream(o, at, " /Length1 " + font.length, font);
            long x = o.n;
            o.text("xref\n0 " + (at.size() + 1) + "\n0000000000 65535 f \n");
            for (long a : at) o.text(String.format("%010d 00000 n \n", a));
            o.text("trailer\n<< /Size " + (at.size() + 1) + " /Root 1 0 R >>\nstartxref\n" + x + "\n%%EOF\n");
        }
    }

    private static String num(double v) {
        return String.format(java.util.Locale.ROOT, "%.4f", v);
    }

    private static void object(Counter o, java.util.List<Long> at, String s) throws IOException {
        at.add(o.n);
        o.text(at.size() + " 0 obj\n" + s + "\nendobj\n");
    }

    private static void stream(Counter o, java.util.List<Long> at, String more, byte[] b) throws IOException {
        ByteArrayOutputStream z = new ByteArrayOutputStream();
        try (OutputStream d = new java.util.zip.DeflaterOutputStream(z)) {
            d.write(b);
        }
        at.add(o.n);
        o.text(at.size() + " 0 obj\n<< /Filter /FlateDecode /Length " + z.size() + more + " >>\nstream\n");
        o.write(z.toByteArray(), 0, z.size());
        o.text("\nendstream\nendobj\n");
    }

    private static final class Counter extends FilterOutputStream {

        long n;

        Counter(OutputStream o) {
            super(o);
        }

        @Override
        public void write(int b) throws IOException {
            out.write(b);
            n++;
        }

        @Override
        public void write(byte[] b, int at, int k) throws IOException {
            out.write(b, at, k);
            n += k;
        }

        void text(String s) throws IOException {
            byte[] b = s.getBytes("ISO-8859-1");
            write(b, 0, b.length);
        }
    }
}
