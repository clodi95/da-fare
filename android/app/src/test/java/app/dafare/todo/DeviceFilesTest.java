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
import java.nio.file.Files;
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
    public void fileNascosti() throws Exception {
        File root = tmp.newFolder("sd");
        for (String p : new String[] { "a.txt", ".nota", "Foto/.miniature/x/1.jpg", "Foto/2.jpg", "Foto/.trashed-1800000000-3.jpg", "Android/data/app/.segreto", "Android/media/.ok" }) {
            File f = new File(root, p);
            f.getParentFile().mkdirs();
            java.nio.file.Files.write(f.toPath(), new byte[3]);
            f.setLastModified(1700000000000L);
        }
        StringBuilder out = new StringBuilder();
        DeviceFilesPlugin.hiddenIn(root, out);
        String[] got = out.toString().split("\n");
        java.util.Arrays.sort(got);
        String at = "-1\t3\t1700000000\t" + root.getPath();
        assertArrayEquals(new String[] { at + "/.nota", at + "/Android/media/.ok", at + "/Foto/.miniature/x/1.jpg" }, got);
    }

    @Test
    public void miniaturaDalFile() throws Exception {
        File f = tmp.newFile("a.png");
        try (FileOutputStream o = new FileOutputStream(f)) {
            Bitmap.createBitmap(1200, 800, Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.PNG, 100, o);
        }
        Bitmap b = DeviceFilesPlugin.small(RuntimeEnvironment.getApplication().getContentResolver(), 1, f.getPath(), 144);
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
    public void cartelleSincronizzate() throws Exception {
        File d = tmp.newFolder("Lavoro"), in = new File(d, "Bozze"), copy = tmp.newFile("copia"), to = new File(tmp.getRoot(), "Archivio");
        assertTrue(in.mkdir());
        Files.write(copy.toPath(), "ciao".getBytes());
        // un file nuovo non ne sovrascrive un altro
        assertEquals("a è.txt", Transfer.create(copy, in, "a è.txt").getName());
        assertEquals("a è (2).txt", Transfer.create(copy, in, "a è.txt").getName());
        assertEquals("ciao", text(new File(in, "a è.txt")));
        assertEquals(2, in.list().length);
        assertEquals("NO_DIR", assertThrows(DeviceFilesPlugin.Refused.class, () -> Transfer.create(copy, new File(d, "x"), "a")).getMessage());
        // una cartella si sposta intera, e mai sopra un'altra
        assertEquals("EXISTS", assertThrows(DeviceFilesPlugin.Refused.class, () -> Transfer.moveDir(in, d)).getMessage());
        assertEquals(4, Transfer.moveDir(in, to).size());
        assertTrue(new File(to, "a è.txt").exists() && !in.exists());
        // si toglie solo se è vuota
        assertEquals("FULL_DIR", assertThrows(DeviceFilesPlugin.Refused.class, () -> Transfer.rmdir(to)).getMessage());
        assertTrue(new File(to, "a è.txt").exists());
        Transfer.rmdir(d);
        assertFalse(d.exists());
    }

    @Test
    public void soloMemoriaCondivisa() throws Exception {
        for (String p : new String[] { null, "/data/data/x/databases/a", "/storage/../data/a", "/storage/emulated/0/Android/data/x/f", "/etc/hosts" }) {
            assertThrows(p, DeviceFilesPlugin.Refused.class, () -> DeviceFilesPlugin.file(p));
        }
        assertEquals("/storage/emulated/0/Download/a.pdf", DeviceFilesPlugin.file("/storage/emulated/0/Download/a.pdf").getPath());
    }

    private static String text(File f) throws Exception {
        return new String(java.nio.file.Files.readAllBytes(f.toPath()), "UTF-8");
    }

    private File made(String name, String text) throws Exception {
        File f = new File(tmp.getRoot(), name);
        java.nio.file.Files.write(f.toPath(), text.getBytes("UTF-8"));
        return f;
    }

    @Test
    public void copiaESpostaSenzaSovrascrivere() throws Exception {
        File a = made("a è.txt", "uno"), dir = tmp.newFolder("dir");
        a.setLastModified(1600000000000L);
        File c = Transfer.toFolder(a, dir, false), d = Transfer.toFolder(a, dir, false);
        assertEquals("a è.txt", c.getName());
        assertEquals("a è (2).txt", d.getName());
        assertEquals("uno", text(d));
        assertEquals(1600000000000L, d.lastModified());
        File m = Transfer.toFolder(a, dir, true);
        assertEquals("a è (3).txt", m.getName());
        assertFalse(a.exists());
        assertEquals(3, dir.list().length);
        try {
            Transfer.toFolder(a, dir, true);
            fail();
        } catch (DeviceFilesPlugin.Refused e) {
            assertEquals("GONE", e.getMessage());
        }
    }

    private static String code(java.util.concurrent.Callable<?> c) throws Exception {
        try {
            c.call();
            return null;
        } catch (DeviceFilesPlugin.Refused e) {
            return e.getMessage();
        }
    }

    private static void answer(java.net.Socket x, String[] got) throws java.io.IOException {
        java.io.InputStream in = x.getInputStream();
        java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
        while (!b.toString("UTF-8").endsWith("\r\n\r\n")) b.write(in.read());
        String head = b.toString("UTF-8");
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("(?i)content-length: (\\d+)").matcher(head);
        b.reset();
        for (int n = m.find() ? Integer.parseInt(m.group(1)) : 0; n > 0; n--) b.write(in.read());
        boolean no = head.contains("/no"), up = head.contains("/su");
        if (up) got[0] = b.toString("UTF-8");
        String body = no ? "" : up ? "[{\"name\": \"a (1).txt\", \"id\": \"x\", \"size\": 4}]" : "cinqu";
        x.getOutputStream().write(("HTTP/1.1 " + (no ? "403 No" : "200 OK") + "\r\nContent-Length: " + body.length() + "\r\nConnection: close\r\n\r\n" + body).getBytes("UTF-8"));
    }

    @Test
    public void daEVersoUnServer() throws Exception {
        String[] got = new String[1];
        java.net.ServerSocket s = new java.net.ServerSocket(0, 9, java.net.InetAddress.getByName("127.0.0.1"));
        new Thread(() -> {
            while (true) {
                try (java.net.Socket x = s.accept()) {
                    answer(x, got);
                } catch (java.io.IOException e) {
                    if (s.isClosed()) return;
                }
            }
        }).start();
        String at = "http://127.0.0.1:" + s.getLocalPort();
        try {
            File dir = tmp.newFolder("giu");
            assertEquals("cinqu", text(Transfer.download(at + "/giu", dir, "x.txt", 5)));
            assertEquals("x (2).txt", Transfer.download(at + "/giu", dir, "x.txt", 5).getName());
            assertEquals("CUT", code(() -> Transfer.download(at + "/giu", dir, "x.txt", 6)));
            assertEquals("SERVER", code(() -> Transfer.download(at + "/no", dir, "x.txt", 5)));
            assertEquals("NET", code(() -> Transfer.download("http://127.0.0.1:1/", dir, "x.txt", 5)));
            assertEquals(2, dir.list().length); // niente pezzi a metà
            File f = made("a.txt", "ciao");
            assertEquals("a (1).txt", Transfer.upload(f, at + "/su", "/Così è"));
            assertTrue(got[0], got[0].contains("name=\"parent_dir\"\r\n\r\n/Così è\r\n") && got[0].contains("filename=\"a.txt\"") && got[0].contains("\r\n\r\nciao\r\n--"));
            assertEquals("SEA_DENIED", code(() -> Transfer.upload(f, at + "/no", "/")));
            assertEquals("NET", code(() -> Transfer.upload(f, "http://127.0.0.1:1/", "/")));
            assertEquals("CUT", code(() -> Transfer.upload(made("b.txt", "troppo"), at + "/su", "/")));
        } finally {
            s.close();
        }
    }

    /** Solo con un vero server di prova: SEA_UP e SEA_DOWN sono gli indirizzi che dà Seafile. */
    @Test
    public void veroSeafile() throws Exception {
        String up = System.getenv("SEA_UP"), down = System.getenv("SEA_DOWN");
        org.junit.Assume.assumeTrue(up != null);
        assertTrue(Transfer.upload(made("Da telefono è & 100%.txt", "ciao"), up, "/").startsWith("Da telefono è & 100%"));
        assertEquals(Long.parseLong(System.getenv("SEA_SIZE")), Transfer.download(down, tmp.newFolder("v"), "v", Long.parseLong(System.getenv("SEA_SIZE"))).length());
    }

    @Test
    public void contenutoNuovo() throws Exception {
        File dir = tmp.newFolder("foto"), to = new File(dir, "a.jpg"), from = tmp.newFile("nuovo");
        java.nio.file.Files.write(to.toPath(), new byte[] { 1, 2, 3 });
        java.nio.file.Files.write(from.toPath(), new byte[] { 9, 8, 7, 6 });
        assertTrue(to.setLastModified(1_700_000_000_000L));
        for (long[] bad : new long[][] { { 4, 1_700_000_000L }, { 3, 1_700_000_001L } }) {
            DeviceFilesPlugin.Refused e = assertThrows(DeviceFilesPlugin.Refused.class, () -> Transfer.replace(from, to, bad[0], bad[1], true));
            assertEquals("NEWER", e.getMessage());
            assertEquals(3, to.length());
        }
        Transfer.replace(from, to, 3, 1_700_000_000L, true);
        assertArrayEquals(new byte[] { 9, 8, 7, 6 }, java.nio.file.Files.readAllBytes(to.toPath()));
        assertEquals(1_700_000_000_000L, to.lastModified());
        Transfer.replace(from, to, 4, 1_700_000_000L, false);
        assertTrue(to.lastModified() > 1_700_000_000_000L);
        assertArrayEquals(new String[] { "a.jpg" }, dir.list());
        assertTrue(from.exists());
        assertEquals("GONE", assertThrows(DeviceFilesPlugin.Refused.class, () -> Transfer.replace(from, new File(dir, "no"), 1, 1, true)).getMessage());
    }
}
