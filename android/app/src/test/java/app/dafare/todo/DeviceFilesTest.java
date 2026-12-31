package app.dafare.todo;

import static org.junit.Assert.*;

import android.app.Application;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.graphics.Bitmap;
import android.net.Uri;
import java.io.File;
import java.io.FileOutputStream;
import org.junit.*;
import org.junit.rules.TemporaryFolder;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 29, 35 })
public class DeviceFilesTest {

    @Rule
    public TemporaryFolder tmp = new TemporaryFolder();

    static Object[][] rows;
    static String order;

    public static class Fake extends ContentProvider {

        public boolean onCreate() {
            return true;
        }

        public Cursor query(Uri u, String[] p, String s, String[] a, String o) {
            order = o;
            assertEquals("content://media/external/file", u.toString());
            MatrixCursor c = new MatrixCursor(p);
            for (Object[] r : rows) c.addRow(r);
            return c;
        }

        public String getType(Uri u) {
            return null;
        }

        public Uri insert(Uri u, ContentValues v) {
            return null;
        }

        public int delete(Uri u, String s, String[] a) {
            return 0;
        }

        public int update(Uri u, ContentValues v, String s, String[] a) {
            return 0;
        }
    }

    @Test
    public void elencaSoloFileVisibili() {
        String dir = tmp.getRoot().getPath();
        rows = new Object[][] {
            { 5, 100, 1700000300, "/storage/emulated/0/Download/Contratto.pdf", "application/pdf" },
            { 6, null, 1700000200, dir, null },
            { 7, 9, 1700000200, "/storage/emulated/0/DCIM/.thumbnails/1.jpg", "image/jpeg" },
            { 8, null, 1700000100, "/storage/emulated/0/senza tipo", null },
            { 9, 1, 1700000000, "/storage/emulated/0/a\nb.txt", "text/plain" },
            { 10, 3, 1690000000, "/storage/1234-ABCD/foto.jpg", "image/jpeg" },
        };
        Robolectric.setupContentProvider(Fake.class, "media");
        Application app = RuntimeEnvironment.getApplication();
        assertEquals(
            "5\t100\t1700000300\t/storage/emulated/0/Download/Contratto.pdf\n8\t0\t1700000100\t/storage/emulated/0/senza tipo\n10\t3\t1690000000\t/storage/1234-ABCD/foto.jpg\n",
            DeviceFilesPlugin.read(app.getContentResolver(), Integer.MAX_VALUE)
        );
        assertEquals("date_modified DESC", order);
        assertEquals(1, DeviceFilesPlugin.read(app.getContentResolver(), 1).split("\n").length);
    }

    @Test
    public void miniaturaDalFile() throws Exception {
        File f = tmp.newFile("a.png");
        try (FileOutputStream o = new FileOutputStream(f)) {
            Bitmap.createBitmap(1200, 800, Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.PNG, 100, o);
        }
        Bitmap b = DeviceFilesPlugin.small(RuntimeEnvironment.getApplication().getContentResolver(), 1, f.getPath());
        assertNotNull(b);
    }

    private static String refused(File from, File to) {
        try {
            DeviceFilesPlugin.move(from, to);
            return null;
        } catch (DeviceFilesPlugin.Refused e) {
            return e.getMessage();
        }
    }

    @Test
    public void rinominaSenzaSovrascrivere() throws Exception {
        File a = tmp.newFile("a.txt"), b = tmp.newFile("b.txt"), c = new File(tmp.getRoot(), "c è.txt");
        assertEquals("EXISTS", refused(a, b));
        assertTrue(a.exists());
        assertNull(refused(a, c));
        assertTrue(c.exists() && !a.exists());
        assertEquals("GONE", refused(a, b));
        assertEquals("GONE", refused(tmp.newFolder("d"), new File(tmp.getRoot(), "e")));
        // cestino e ritorno
        File bin = DeviceFilesPlugin.trashed(c, 1800000000L);
        assertEquals(".trashed-1800000000-c è.txt", bin.getName());
        assertNull(refused(c, bin));
        assertNull(refused(bin, c));
        assertTrue(c.exists());
    }

    @Test
    public void soloMemoriaCondivisa() throws Exception {
        for (String p : new String[] { null, "/data/data/x/databases/a", "/storage/../data/a", "/storage/emulated/0/Android/data/x/f", "/etc/hosts" }) {
            assertThrows(p, DeviceFilesPlugin.Refused.class, () -> DeviceFilesPlugin.file(p));
        }
        assertEquals("/storage/emulated/0/Download/a.pdf", DeviceFilesPlugin.file("/storage/emulated/0/Download/a.pdf").getPath());
    }
}
