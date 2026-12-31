package app.dafare.todo;

import static org.junit.Assert.*;

import android.app.Application;
import android.util.Base64;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.*;
import java.util.HashMap;
import java.util.Map;
import java.util.zip.*;
import org.json.JSONObject;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 31, 35 })
public class WebUpdateTest {

    Application app = RuntimeEnvironment.getApplication();
    KeyPair keys;
    Map<String, byte[]> site = new HashMap<>();

    @Before
    public void setUp() throws Exception {
        KeyPairGenerator g = KeyPairGenerator.getInstance("EC");
        g.initialize(256);
        keys = g.generateKeyPair();
    }

    WebUpdate app(int bundled) throws Exception {
        return new WebUpdate(app, Base64.encodeToString(keys.getPublic().getEncoded(), Base64.NO_WRAP), bundled, 10);
    }

    WebUpdate.Result check(WebUpdate u) throws Exception {
        return u.check((n) -> {
            if (!site.containsKey(n)) throw new FileNotFoundException(n);
            return new ByteArrayInputStream(site.get(n));
        });
    }

    void publish(int build, int minNative, String file) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        try (ZipOutputStream z = new ZipOutputStream(b)) {
            z.putNextEntry(new ZipEntry(file));
            z.write(("v" + build).getBytes());
        }
        StringBuilder hex = new StringBuilder();
        for (byte x : MessageDigest.getInstance("SHA-256").digest(b.toByteArray())) hex.append(String.format("%02x", x));
        String p = new JSONObject().put("build", build).put("version", "1." + build).put("minNative", minNative).put("sha256", hex.toString()).toString();
        Signature s = Signature.getInstance("SHA256withECDSA");
        s.initSign(keys.getPrivate());
        s.update(p.getBytes(StandardCharsets.UTF_8));
        site.put("update.json", new JSONObject().put("payload", p).put("signature", Base64.encodeToString(s.sign(), Base64.NO_WRAP)).toString().getBytes());
        site.put("bundle-" + build + ".zip", b.toByteArray());
    }

    @Test
    public void scaricaEUsaLaVersioneNuova() throws Exception {
        WebUpdate u = app(10);
        assertNull(u.choose());
        publish(10, 10, "index.html");
        assertEquals("none", check(u).status);
        publish(11, 10, "index.html");
        assertEquals("ready", check(u).status);
        assertEquals("ready", check(u).status);
        assertNotNull(u.waiting(10));
        assertNull(u.waiting(11));
        u.ready(10); // la pagina vecchia non conferma quella nuova
        u.ready(11);
        assertEquals("none", check(u).status);
        for (int i = 0; i < 5; i++) assertEquals("v11", new String(Files.readAllBytes(new File(app(10).choose(), "index.html").toPath())));
        // un APK più nuovo vince sul pacchetto scaricato
        assertNull(app(12).choose());
    }

    @Test
    public void seNonParteTornaIndietro() throws Exception {
        publish(11, 10, "index.html");
        check(app(10));
        assertNotNull(app(10).choose());
        assertNotNull(app(10).choose());
        assertNull(app(10).choose());
        assertEquals("none", check(app(10)).status);
        publish(12, 10, "index.html");
        assertEquals("ready", check(app(10)).status);
        assertNotNull(app(10).choose());
    }

    @Test
    public void rifiutaPacchettiNonFirmatiOVecchi() throws Exception {
        WebUpdate u = app(10);
        publish(11, 10, "index.html");
        byte[] good = site.get("bundle-11.zip"), signed = site.get("update.json");
        site.put("bundle-11.zip", new byte[] { 1, 2 });
        assertThrows(SecurityException.class, () -> check(u));
        site.put("bundle-11.zip", good);
        site.put("update.json", new String(signed).replace("1.11", "1.99").getBytes());
        assertThrows(SecurityException.class, () -> check(u));
        assertNull(u.choose());
        publish(9, 10, "index.html");
        assertEquals("none", check(u).status);
        publish(12, 11, "index.html");
        assertEquals("native", check(u).status);
        publish(13, 10, "../../fuori.txt");
        assertThrows(IOException.class, () -> check(u));
        assertNull(app(10).choose());
    }

    /** Il pacchetto preparato da scripts/publish.mjs, con la chiave vera. */
    @Test
    public void pacchettoVero() throws Exception {
        File pages = new File("../../pages/app");
        Assume.assumeTrue(new File(pages, "update.json").exists());
        WebUpdate u = new WebUpdate(app, WebUpdate.KEY, 1, 1000);
        assertEquals("ready", u.check((n) -> new FileInputStream(new File(pages, n))).status);
        assertTrue(new File(u.choose(), "app.js").length() > 10_000);
    }
}
