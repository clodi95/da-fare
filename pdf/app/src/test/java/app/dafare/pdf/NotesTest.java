package app.dafare.pdf;

import static org.junit.Assert.*;

import android.content.Context;
import android.graphics.RectF;
import android.os.ParcelFileDescriptor;
import com.tom_roush.pdfbox.pdmodel.PDDocument;
import java.io.*;
import java.util.*;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

/** Le pagine di misto.pdf sono girate in tutti i modi: ciò che si annota guardandole dev'essere al suo posto in tutte. */
@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = 34, application = android.app.Application.class)
public class NotesTest {

    private static final int YELLOW = 0xffffe34d, RED = 0xffd92d20, BLUE = 0xff2b4bd6;
    private final Context c = RuntimeEnvironment.getApplication();

    @Before
    public void font() {
        Mark.face(c);
    }

    private ParcelFileDescriptor file(String name) throws Exception {
        return open(new File(getClass().getResource("/" + name).toURI()));
    }

    private static ParcelFileDescriptor open(File f) throws Exception {
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    private File out(String name) {
        new File("build/prove").mkdirs();
        return new File("build/prove", name);
    }

    private static float[] size(PDDocument d, int i) {
        com.tom_roush.pdfbox.pdmodel.common.PDRectangle b = d.getPage(i).getCropBox();
        return d.getPage(i).getRotation() % 180 == 0 ? new float[] { b.getWidth(), b.getHeight() } : new float[] { b.getHeight(), b.getWidth() };
    }

    private void write(ParcelFileDescriptor from, List<Doc.Page> l, boolean lifted, File to) throws Exception {
        Engine.write(c, from, null, l, Collections.emptyMap(), lifted, false, to);
    }

    @Test
    public void segnaLeParoleEScriveCaselle() throws Exception {
        List<Doc.Page> l = new ArrayList<>();
        List<Mark> boxes = new ArrayList<>();
        try (Notes.Look look = new Notes.Look(c, file("misto.pdf"), null); PDDocument d = PDDocument.load(getClass().getResourceAsStream("/misto.pdf"))) {
            for (int i = 0; i < 6; i++) {
                List<Word> w = look.words(i);
                assertEquals("Pagina", w.get(0).text);
                assertEquals("numero", w.get(1).text);
                assertEquals(String.valueOf(i + 1), w.get(2).text);
                float[] s = size(d, i), q = Annotate.rows(w.subList(0, 3), s[0], s[1]);
                assertEquals("una riga sola", 8, q.length);
                assertEquals(0, look.marks(i).size());
                int turn = i == 1 ? 90 : 0;
                Mark box = new Mark(Mark.TEXT, RED, BLUE, 0xfffff3b0, 16, turn, -1, "Però è così\nŁódź Привет", new float[4]);
                float wide = box.natural();
                box = box.framed(new RectF(60, 300, 60 + wide, 300), s[0], s[1]);
                assertEquals("due righe", 2, box.layout(box.frame(s[0], s[1]).width()).getLineCount());
                boxes.add(box);
                l.add(new Doc.Page(i, turn, i == 2 ? new Doc.Crop(0, 0, .95f, .95f) : null).note(Arrays.asList(Mark.line(Mark.HIGH, YELLOW, q), Mark.line(Mark.UNDER, RED, q), Mark.line(Mark.STRIKE, BLUE, q), box)));
            }
        }
        File f = out("annotato.pdf");
        write(file("misto.pdf"), l, false, f);

        // riletto: le stesse cose negli stessi posti
        Map<Integer, List<Mark>> had = Notes.all(c, open(f), null);
        for (int i = 0; i < 6; i++) {
            List<Mark> a = had.get(i), b = l.get(i).marks;
            assertEquals(4, a.size());
            for (int k = 0; k < 4; k++) {
                assertEquals(b.get(k).kind, a.get(k).kind);
                assertEquals(b.get(k).color, a.get(k).color);
                if (i != 1 && i != 2) assertArrayEquals(b.get(k).at, a.get(k).at, .002f);
            }
            Mark t = a.get(3);
            assertEquals(b.get(3).text, t.text);
            assertEquals(b.get(3).border, t.border);
            assertEquals(b.get(3).fill, t.fill);
            assertEquals("nel verso di chi guarda", 0, t.rot);
        }
        // tolte tutte
        Doc none = new Doc(6);
        none.lift(had);
        for (int i = 0; i < 6; i++) none.note(i, Collections.emptyList());
        File bare = out("spoglio.pdf");
        write(open(f), none.pages, true, bare);
        assertTrue(Notes.all(c, open(bare), null).isEmpty());

        // tolta una, cambiata un'altra: le altre restano come sono
        Doc doc = new Doc(6);
        doc.lift(had);
        assertFalse(doc.changed());
        List<Mark> first = new ArrayList<>(doc.pages.get(0).marks);
        first.remove(1);
        first.set(2, first.get(2).text("Cambiata").color(BLUE));
        doc.note(0, first);
        assertTrue(doc.changed());
        File again = out("cambiato.pdf");
        write(open(f), doc.pages, true, again);
        try (Notes.Look look = new Notes.Look(c, open(again), null)) {
            List<Mark> a = look.marks(0);
            assertEquals(3, a.size());
            assertEquals(Mark.HIGH, a.get(0).kind);
            assertEquals(Mark.STRIKE, a.get(1).kind);
            assertEquals("Cambiata", a.get(2).text);
            assertEquals(4, look.marks(3).size());
        }
        doc.undo();
        assertFalse(doc.changed());
    }

    @Test
    public void riprendeDaDoveEra() {
        Doc a = new Doc(3), b = new Doc(3);
        Mark m = new Mark(Mark.TEXT, RED, 0, YELLOW, 12.5f, 90, -1, "a|b;c:d,è\n%", new float[] { .1f, 1e-5f, .3f, .4f });
        a.note(1, Arrays.asList(Mark.line(Mark.HIGH, YELLOW, new float[8]), m));
        b.unpack(a.pack());
        assertEquals(a.pack(), b.pack());
        assertEquals(m.text, b.pages.get(1).marks.get(1).text);
        assertEquals(1e-5f, b.pages.get(1).marks.get(1).at[1], 0);
    }

    @Test
    public void laCasellaRestaNellaPagina() {
        for (int rot = 0; rot < 360; rot += 90) {
            Mark m = new Mark(Mark.TEXT, RED, 0, 0, 20, rot, -1, "Una frase abbastanza lunga da andare a capo più volte", new float[4]);
            for (RectF r : new RectF[] { new RectF(-50, -50, 100, 0), new RectF(500, 800, 900, 1000), new RectF(0, 0, 5000, 10) }) {
                Mark k = m.framed(r, 400, 600);
                for (float f : k.at) assertTrue(rot + " " + Arrays.toString(k.at), f > -.001f && f < 1.001f);
                RectF g = k.frame(400, 600);
                assertTrue(g.height() + .5f >= k.layout(g.width()).getHeight() + 2 * Mark.PAD);
            }
        }
    }

    @Test
    public void senzaFaccine() {
        assertEquals("Ciao è Привет €", Annotate.plain("Ciao è Привет €"));
        assertEquals(3, Annotate.corner(0, 180));
        assertEquals(2, Annotate.corner(0, 90));
    }

    @Test
    public void unoPerRiga() {
        List<Word> w = new ArrayList<>();
        for (int y = 1; y < 4; y++) for (int x = 0; x < 3; x++) w.add(new Word("x", x * .1f, y * .1f, x * .1f + .08f, y * .1f, 0, -.03f, false));
        w.add(new Word("lontana", .8f, .3f, .9f, .3f, 0, -.03f, false));
        float[] q = Annotate.rows(w, 600, 600);
        assertEquals("tre righe e una colonna a parte", 32, q.length);
        assertEquals(.28f, q[6], .001f);
    }
}
