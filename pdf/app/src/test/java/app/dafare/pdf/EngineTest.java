package app.dafare.pdf;

import static org.junit.Assert.*;

import android.content.Context;
import android.os.ParcelFileDescriptor;
import com.tom_roush.pdfbox.pdmodel.PDDocument;
import com.tom_roush.pdfbox.pdmodel.encryption.InvalidPasswordException;
import java.io.*;
import java.util.*;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

/** I file prodotti restano in build/prove: script/controlla.py li riapre con altri programmi. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, application = android.app.Application.class)
public class EngineTest {

    private final Context c = RuntimeEnvironment.getApplication();

    private ParcelFileDescriptor file(String name) throws Exception {
        return ParcelFileDescriptor.open(new File(getClass().getResource("/" + name).toURI()), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    private File out(String name) {
        File d = new File("build/prove");
        d.mkdirs();
        return new File(d, name);
    }

    private static Doc.Page page(int src) {
        return new Doc.Page(src, 0, null);
    }

    private static final Map<Integer, List<Word>> NONE = Collections.emptyMap();

    private String text(File f, String password, int page) throws Exception {
        try (Engine.Texts t = new Engine.Texts(c, ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY), password)) {
            return t.of(page);
        }
    }

    @Test
    public void riordinaRuotaERitaglia() throws Exception {
        List<Doc.Page> l = new ArrayList<>();
        for (int i : new int[] { 5, 4, 3, 2, 1, 0 }) l.add(new Doc.Page(i, 90, new Doc.Crop(.1f, .2f, .7f, .9f)));
        File f = out("girato.pdf");
        Engine.write(c, file("misto.pdf"), null, l, NONE, false, false, f);
        try (PDDocument d = PDDocument.load(f)) {
            assertEquals(6, d.getNumberOfPages());
            assertEquals(0, d.getPage(0).getRotation());
            assertEquals(270, d.getPage(1).getRotation());
            assertEquals(90, d.getPage(5).getRotation());
            assertNotNull(d.getDocumentCatalog().getDocumentOutline());
        }
        assertTrue(text(f, null, 0).contains("numero 6"));
    }

    @Test
    public void delleEliminateNonRestaNiente() throws Exception {
        File f = out("tolte.pdf");
        Engine.write(c, file("misto.pdf"), null, Arrays.asList(page(0), page(2), page(4)), NONE, false, false, f);
        try (PDDocument d = PDDocument.load(f)) {
            assertEquals(3, d.getNumberOfPages());
            assertEquals(1, d.getDocumentCatalog().getAcroForm().getFields().size());
            assertNull(d.getDocumentCatalog().getStructureTreeRoot());
        }
        assertTrue(text(f, null, 1).contains("numero 3"));
    }

    @Test
    public void testoRiconosciuto() throws Exception {
        Map<Integer, List<Word>> w = new HashMap<>();
        // In alto a sinistra, com'è visibile la pagina: dev'essere così con ogni rotazione.
        for (int i = 0; i < 6; i++) w.put(i, Arrays.asList(new Word("Però", .1f, .1f, .25f, .1f, 0, -.02f, false), new Word("Łódź", .27f, .1f, .4f, .1f, 0, -.02f, true)));
        List<Doc.Page> l = new ArrayList<>();
        for (int i = 0; i < 6; i++) l.add(page(i));
        File f = out("testo.pdf");
        Engine.write(c, file("misto.pdf"), null, l, w, false, false, f);
        for (int i = 0; i < 6; i++) assertTrue(text(f, null, i), text(f, null, i).contains("Però Łódź") && text(f, null, i).contains("numero " + (i + 1)));
    }

    @Test
    public void protetti() throws Exception {
        File f = out("chiuso.pdf");
        try {
            Engine.write(c, file("chiuso.pdf"), null, Arrays.asList(page(1)), NONE, false, false, f);
            fail();
        } catch (InvalidPasswordException ok) {}
        Engine.write(c, file("chiuso.pdf"), "capo", Arrays.asList(page(1), page(0)), NONE, false, false, f);
        try {
            PDDocument.load(f).close();
            fail("la protezione si è persa");
        } catch (InvalidPasswordException ok) {}
        assertTrue(text(f, "capo", 0).contains("numero 2"));
        File open = out("aperto.pdf");
        Engine.unlock(c, file("chiuso.pdf"), "ciao", open);
        assertTrue(text(open, null, 0).contains("numero 1"));
        try {
            Engine.write(c, file("vietato.pdf"), null, Arrays.asList(page(1)), NONE, false, false, f);
            fail();
        } catch (Engine.Forbidden ok) {}
    }

    @Test
    public void tornaIndietro() {
        for (int rot : new int[] { 0, 90, 180, 270 }) {
            // (.2, .1) sulla pagina girata: girandola in senso orario, l'angolo in alto a sinistra va in alto a destra.
            float[] p = Ocr.back(.2f, .1f, rot);
            android.graphics.Matrix m = new android.graphics.Matrix();
            m.postTranslate(-.5f, -.5f);
            m.postRotate(rot);
            m.postTranslate(.5f, .5f);
            m.mapPoints(p);
            assertEquals(.2f, p[0], 1e-4f);
            assertEquals(.1f, p[1], 1e-4f);
        }
    }
}
