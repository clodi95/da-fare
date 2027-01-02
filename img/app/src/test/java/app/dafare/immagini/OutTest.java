package app.dafare.immagini;

import static org.junit.Assert.*;

import android.graphics.*;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.List;
import java.util.Random;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, application = android.app.Application.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class OutTest {

    static final File DIR = new File("build/prove");

    /** Ogni pixel ha un colore suo. */
    static Bitmap map(int w, int h) {
        int[] p = new int[w * h];
        for (int i = 0; i < p.length; i++) p[i] = 0xff000000 | i * 7919;
        return Bitmap.createBitmap(p, w, h, Bitmap.Config.ARGB_8888);
    }

    static ImageDecoder.Source png(Bitmap b) {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.PNG, 100, o);
        return ImageDecoder.createSource(ByteBuffer.wrap(o.toByteArray()));
    }

    @Test
    public void tagliaEGiraSenzaToccareIPixel() throws Exception {
        Bitmap b = map(101, 64);
        Edit e = Stage.snap(Edit.of(101, 64).frame(40.3, 30.2, 51.4, 33.1));
        int l = (int) (e.cx - e.w / 2), t = (int) (e.cy - e.h / 2), w = e.outW(), h = e.outH();
        for (int turn = 0; turn < 4; turn++) {
            Edit r = e.turn(turn);
            Bitmap o = Out.render(png(b), r);
            assertEquals(turn % 2 == 0 ? w : h, o.getWidth());
            assertEquals(turn % 2 == 0 ? h : w, o.getHeight());
            for (int y = 0; y < h; y += 5) for (int x = 0; x < w; x += 3) {
                int ox = turn == 0 ? x : turn == 1 ? h - 1 - y : turn == 2 ? w - 1 - x : y, oy = turn == 0 ? y : turn == 1 ? x : turn == 2 ? h - 1 - y : w - 1 - x;
                assertEquals("giro " + turn + " " + x + "," + y, b.getPixel(l + x, t + y), o.getPixel(ox, oy));
            }
        }
        assertTrue(e.turn(1).turn(-1).looks(e));
    }

    /** Inclinando non entrano angoli vuoti, a nessun angolo e con nessun taglio. */
    @Test
    public void inclinandoNienteAngoliVuoti() throws Exception {
        Bitmap b = Bitmap.createBitmap(300, 200, Bitmap.Config.ARGB_8888);
        b.eraseColor(0xff20c040);
        Random r = new Random(4);
        for (int i = 0; i < 25; i++) {
            Edit e = Edit.of(300, 200).frame(60 + r.nextInt(180), 50 + r.nextInt(100), 20 + r.nextInt(280), 20 + r.nextInt(180)).tilt(r.nextInt(900) / 10.0 - 45).turn(r.nextInt(4));
            assertTrue(e.fits(e.cx, e.cy, e.w, e.h));
            Bitmap o = Out.render(png(b), e);
            int w = o.getWidth(), h = o.getHeight();
            for (int[] p : new int[][] { { 0, 0 }, { w - 1, 0 }, { 0, h - 1 }, { w - 1, h - 1 } }) assertTrue("angolo " + e.fine, Color.alpha(o.getPixel(p[0], p[1])) > 100);
        }
        Edit e = Edit.of(300, 200);
        assertTrue("tornando a zero torna intera", e.tilt(20).tilt(0).looks(e));
        assertEquals(100, e.angle(100).angle(), 1e-9);
        assertEquals(1, e.angle(100).turns);
    }

    @Test
    public void ridimensiona() throws Exception {
        Edit e = Edit.of(400, 300);
        Bitmap o = Out.render(png(map(400, 300)), e.scale(.25, .25));
        assertEquals(100, o.getWidth());
        assertEquals(75, o.getHeight());
        o = Out.render(png(map(400, 300)), e.scale(2, .5).turn(1));
        assertEquals(150, o.getWidth());
        assertEquals(800, o.getHeight());
    }

    private static Stroke line(int color, float size, float... p) {
        Stroke s = new Stroke(color, size);
        for (int i = 0; i < p.length; i += 2) s.add(p[i], p[i + 1]);
        return s;
    }

    @Test
    public void laGommaCancellaSoloIDisegni() throws Exception {
        Bitmap b = Bitmap.createBitmap(300, 2300, Bitmap.Config.ARGB_8888); // più alta di una fascia
        b.eraseColor(0xff3060a0);
        Edit e = Edit.of(300, 2300).plus(line(0xffff0000, 40, 50, 100, 50, 1100, 50, 2200)).plus(line(0, 60, 20, 1100, 90, 1100)).plus(line(0xff00ff00, 20, 200, 50, 200, 60));
        Bitmap o = Out.render(png(b), e);
        assertEquals(0xffff0000, o.getPixel(50, 500));
        assertEquals(0xffff0000, o.getPixel(50, 1023));
        assertEquals(0xffff0000, o.getPixel(50, 1024));
        assertEquals(0xff3060a0, o.getPixel(50, 1100));
        assertEquals(0xff00ff00, o.getPixel(200, 55));
        // Lo stesso sullo schermo, anche dopo annulla e ripeti.
        Ink k = new Ink(300, 2300, 1);
        k.show(e.ink);
        int all = k.count();
        k.show(java.util.Arrays.copyOf(e.ink, 1));
        Bitmap s = Bitmap.createBitmap(300, 2300, Bitmap.Config.ARGB_8888);
        k.onto(new Canvas(s));
        assertEquals(0xffff0000, s.getPixel(50, 1100));
        k.show(e.ink);
        s.eraseColor(0);
        k.onto(new Canvas(s));
        assertEquals(0, s.getPixel(50, 1100));
        assertEquals(0xff00ff00, s.getPixel(200, 55));
        assertEquals(all, k.count());
        k.show(Edit.CLEAN);
        assertEquals("niente memoria per riquadri vuoti", 0, k.count());
    }

    /** Di due originali diversi solo dentro la zona restano al più poche medie: il dettaglio non c'è più. */
    @Test
    public void laZonaNascostaNonSiRecupera() throws Exception {
        Bitmap b = Bitmap.createBitmap(600, 400, Bitmap.Config.ARGB_8888);
        b.eraseColor(-1);
        Canvas c = new Canvas(b);
        Paint p = new Paint();
        p.setTextSize(40);
        c.drawText("AB 123 CD", 200, 215, p);
        for (int kind : new int[] { Item.BLUR, Item.COVER }) {
            Item i = new Item(kind, 0xff112233, 0, 0, 300, 200, 240, 60, 0, 0, "");
            Edit e = Edit.of(600, 400).put(-1, i);
            if (kind == Item.BLUR) {
                i.cells = Item.veil(i, b, 1, 600);
                assertTrue(i.cells.getWidth() <= 12 && i.cells.getHeight() <= 3);
            }
            Bitmap o = Out.render(png(b), e);
            int jump = 0;
            for (int y = 171; y < 229; y++) for (int x = 182; x < 418; x++) jump = Math.max(jump, Math.abs(Color.red(o.getPixel(x, y)) - Color.red(o.getPixel(x - 1, y))));
            assertTrue("bordi delle lettere " + jump, jump < 14);
            if (kind == Item.COVER) assertEquals(0xff112233, o.getPixel(300, 200));
            assertEquals(-1, o.getPixel(100, 200));
        }
        // Senza sfocatura pronta si copre, mai il contrario.
        assertEquals(0xff808080, Out.render(png(b), Edit.of(600, 400).put(-1, new Item(Item.BLUR, 0, 0, 0, 300, 200, 240, 60, 0, 0, ""))).getPixel(300, 200));
    }

    /** Una foto finta con data, luogo, fotocamera, descrizione, miniatura e dati del produttore. */
    static byte[] photo(Bitmap b) throws IOException {
        return photo(b, 6);
    }

    static byte[] photo(Bitmap b, int turned) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream(), j = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.JPEG, 95, j);
        ByteBuffer t = ByteBuffer.allocate(600).order(java.nio.ByteOrder.BIG_ENDIAN);
        t.put("MM\0*".getBytes("ISO-8859-1")).putInt(8);
        int[][] main = { { 0x10e, 2, 7, 200 }, { 0x10f, 2, 4, 0x53414d00 }, { 0x112, 3, 1, turned << 16 }, { 0x8769, 4, 1, 100 }, { 0x8825, 4, 1, 160 } };
        dir(t, 8, main, 400);
        dir(t, 100, new int[][] { { 0x829a, 5, 1, 300 }, { 0x9003, 2, 20, 220 }, { 0x927c, 7, 13, 250 } }, 0);
        dir(t, 160, new int[][] { { 1, 2, 2, 'N' << 24 }, { 2, 5, 3, 310 } }, 0);
        at(t, 200, "Prima\0\0");
        at(t, 220, "2026:12:31 23:59:01\0");
        at(t, 250, "SEGRETOMAKER\0");
        t.putInt(300, 1).putInt(304, 250);
        for (int i = 0; i < 3; i++) t.putInt(310 + 8 * i, 45 + i).putInt(314 + 8 * i, 1);
        dir(t, 400, new int[][] { { 0x201, 4, 1, 450 }, { 0x202, 4, 1, 20 } }, 0);
        at(t, 450, "SEGRETOMINIATURA....");
        o.write(j.toByteArray(), 0, 2);
        o.write(new byte[] { -1, (byte) 0xe1, (byte) (608 >> 8), (byte) 608 });
        o.write("Exif\0\0".getBytes("ISO-8859-1"));
        o.write(t.array());
        o.write(j.toByteArray(), 2, j.size() - 2);
        return o.toByteArray();
    }

    private static void at(ByteBuffer t, int at, String s) {
        for (int i = 0; i < s.length(); i++) t.put(at + i, (byte) s.charAt(i));
    }

    private static void dir(ByteBuffer t, int at, int[][] l, int next) {
        t.putShort(at, (short) l.length);
        for (int i = 0; i < l.length; i++) t.putShort(at + 2 + 12 * i, (short) l[i][0]).putShort(at + 4 + 12 * i, (short) l[i][1]).putInt(at + 6 + 12 * i, l[i][2]).putInt(at + 10 + 12 * i, l[i][3]);
        t.putInt(at + 2 + 12 * l.length, next);
    }

    private static boolean has(byte[] b, String s) {
        return new String(b, StandardCharsets.ISO_8859_1).contains(s);
    }

    @Test
    public void iDatiPassanoMaNonLaMiniatura() throws Exception {
        Bitmap b = map(64, 48);
        Meta m = Meta.of(photo(b));
        assertEquals("Prima", m.description);
        assertTrue(m.says(0), m.says(0).startsWith("31/12/2026, 23:59"));
        assertTrue(m.says(1).startsWith("presente"));
        assertEquals("SAM", m.says(2));
        assertEquals("1/250 s", m.says(4));
        DIR.mkdirs();
        String d = "Perché <è> & così\n\"riga 2\" żółć 😀";
        for (String type : new String[] { SaveBox.JPEG, SaveBox.PNG, SaveBox.WEBP }) {
            File f = new File(DIR, "dati." + type.substring(6));
            Out.encode(b, type, 90, m.describe(d), f, () -> false);
            byte[] all = Files.readAllBytes(f.toPath());
            assertFalse(type, has(all, "SEGRETO"));
            Meta back = Meta.of(all);
            assertEquals(type, d, back.description);
            assertEquals(type, "SAM", back.says(2));
            assertEquals("1/250 s", back.says(4));
            Bitmap o = ImageDecoder.decodeBitmap(ImageDecoder.createSource(f));
            assertEquals(64, o.getWidth());
            assertEquals("l'orientamento di prima non gira la nuova", 48, o.getHeight());
            Out.encode(b, type, 90, Meta.NONE, f = new File(DIR, "nudo." + type.substring(6)), () -> false);
            all = Files.readAllBytes(f.toPath());
            for (String s : new String[] { "Exif", "eXIf", "EXIF", "xpacket", "SAM" }) assertFalse(type + " " + s, has(all, s));
            assertTrue(Meta.of(all).empty());
        }
        assertNull(m.without(1).says(1));
        assertNotNull(m.without(1).says(0));
        for (int i = 0; i < Meta.NAMES.length; i++) m = m.without(i);
        assertTrue(m.describe("").empty());
    }

    /** Una foto HDR ha già un XMP e un indice delle sue due immagini. */
    @Test
    public void nelleFotoHdrSiCompletaQuelloCheCe() throws Exception {
        ByteArrayOutputStream j = new ByteArrayOutputStream();
        map(32, 32).compress(Bitmap.CompressFormat.JPEG, 90, j);
        byte[] plain = j.toByteArray();
        String x = "http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x=\"adobe:ns:meta/\"><rdf:RDF xmlns:rdf=\"http://www.w3.org/1999/02/22-rdf-syntax-ns#\"><rdf:Description hdrgm:Version=\"1.0\"/></rdf:RDF></x:xmpmeta>";
        ByteBuffer mpf = ByteBuffer.allocate(4 + 8 + 2 + 12 + 4 + 32).order(java.nio.ByteOrder.BIG_ENDIAN);
        mpf.put("MPF\0MM\0*".getBytes("ISO-8859-1")).putInt(8).putShort((short) 1).putShort((short) 0xb002).putShort((short) 7).putInt(32).putInt(26).putInt(0).putInt(0x030000).putInt(5000).putInt(0).putInt(0).putInt(0).putInt(300).putInt(4700).putInt(0);
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        o.write(plain, 0, 2);
        for (Object[] s : new Object[][] { { 0xe1, x.getBytes("ISO-8859-1") }, { 0xe2, mpf.array() } }) {
            byte[] d = (byte[]) s[1];
            o.write(new byte[] { -1, (byte) (int) s[0], (byte) (d.length + 2 >> 8), (byte) (d.length + 2) });
            o.write(d);
        }
        o.write(plain, 2, plain.length - 2);
        byte[] in = o.toByteArray(), out = Meta.of(photo(map(8, 8))).describe("ciao").jpeg(in);
        String s = new String(out, StandardCharsets.ISO_8859_1);
        assertEquals("un solo XMP", s.indexOf("<x:xmpmeta"), s.lastIndexOf("<x:xmpmeta"));
        assertTrue(s.contains("hdrgm:Version") && s.contains(">ciao</rdf:li>"));
        int at = s.indexOf("MPF\0") + 4;
        assertEquals(5000 + out.length - in.length, ByteBuffer.wrap(out).getInt(at + 26 + 4));
        assertEquals(4700, ByteBuffer.wrap(out).getInt(at + 26 + 16 + 8));
        assertEquals(32, BitmapFactory.decodeByteArray(out, 0, out.length).getWidth());
    }

    /** Controllato anche da pdftotext, in script/controlla.sh. */
    @Test
    public void pdfConTesto() throws Exception {
        DIR.mkdirs();
        File j = new File(DIR, "pagina.jpg");
        Out.encode(Out.plain(map(600, 800)), SaveBox.JPEG, 80, Meta.NONE, j, () -> false);
        List<Ocr.Word> w = List.of(new Ocr.Word("Perché", new float[] { 50, 50, 250, 50, 250, 90, 50, 90 }, " "), new Ocr.Word("no?", new float[] { 265, 50, 340, 50, 340, 90, 265, 90 }, "\n"),
            new Ocr.Word("Łódź", new float[] { 50, 120, 200, 120, 200, 160, 50, 160 }, "\n"), new Ocr.Word("salita", new float[] { 400, 700, 400, 500, 440, 500, 440, 700 }, "\n"));
        byte[] font = Files.readAllBytes(new File("src/main/assets/vuoto.ttf").toPath());
        Out.pdf(j, 600, 800, w, font, new File(DIR, "testo.pdf"));
        assertTrue(new File(DIR, "testo.pdf").length() > j.length());
    }

    /** Non è un controllo: dice quanto costano le cose su questo computer. */
    @Test
    public void tempi() throws Exception {
        Ink k = new Ink(4000, 3000, .6f);
        Random r = new Random(1);
        Edit e = Edit.of(4000, 3000);
        long ns = 0, most = 0;
        int n = 0;
        for (int s = 0; s < 60; s++) {
            Stroke t = new Stroke(s % 7 == 6 ? 0 : 0xffd92d20, 40);
            float x = r.nextInt(4000), y = r.nextInt(3000), a = r.nextFloat() * 6;
            for (int i = 0; i < 200; i++) {
                t.add(x += 12 * (float) Math.cos(a), y += 12 * (float) Math.sin(a));
                a += r.nextFloat() * .3f - .15f;
                long z = System.nanoTime();
                k.draw(t, i);
                z = System.nanoTime() - z;
                ns += z;
                most = Math.max(most, z);
                n++;
            }
            e = e.plus(t);
            k.end(t, e.ink);
        }
        long u = System.nanoTime();
        k.show(java.util.Arrays.copyOf(e.ink, 59));
        u = System.nanoTime() - u;
        System.out.printf("TEMPI punto %.3f ms (massimo %.2f), annulla con 60 tratti %.1f ms, riquadri %d%n", ns / 1e6 / n, most / 1e6, u / 1e6, k.count());
        ByteArrayOutputStream j = new ByteArrayOutputStream();
        Bitmap b = Bitmap.createScaledBitmap(map(400, 300), 4000, 3000, true);
        b.compress(Bitmap.CompressFormat.JPEG, 92, j);
        ImageDecoder.Source src = ImageDecoder.createSource(ByteBuffer.wrap(j.toByteArray()));
        long z = System.nanoTime();
        ImageDecoder.decodeBitmap(src, (d, i, q) -> d.setTargetSize(1080, 810));
        System.out.printf("TEMPI anteprima di 12 MP %.0f ms%n", (System.nanoTime() - z) / 1e6);
        for (Edit x : new Edit[] { Edit.of(4000, 3000).turn(1), e.tilt(7) }) {
            z = System.nanoTime();
            Bitmap o = Out.render(src, x);
            long y = System.nanoTime();
            Out.encode(o, SaveBox.JPEG, 92, Meta.NONE, File.createTempFile("foto", "b"), () -> false);
            System.out.printf("TEMPI 12 MP %s: calcolo %.0f ms, JPEG %.0f ms%n", x.fine == 0 ? "girata" : "inclinata con 60 tratti", (y - z) / 1e6, (System.nanoTime() - y) / 1e6);
        }
    }
}
