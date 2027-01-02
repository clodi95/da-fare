package app.dafare.todo;

import static org.junit.Assert.*;

import com.getcapacitor.JSObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Base64;
import java.util.concurrent.*;
import okhttp3.*;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class DavTest {

    static String[] send(String url, String method, JSObject headers, String body, File file) throws Exception {
        CompletableFuture<String[]> out = new CompletableFuture<>();
        DavPlugin.send(url, method, headers, body, file, 10000, new Callback() {
            public void onFailure(Call c, IOException e) {
                out.completeExceptionally(e);
            }

            public void onResponse(Call c, Response r) throws IOException {
                out.complete(new String[] { String.valueOf(r.code()), r.body().string(), r.request().url().toString() });
            }
        });
        return out.get(20, TimeUnit.SECONDS);
    }

    /** Risponde a una richiesta con answer, e restituisce quello che è arrivato. */
    static Future<String> once(ServerSocket s, String answer) {
        return Executors.newSingleThreadExecutor().submit(() -> {
            try (Socket c = s.accept()) {
                c.setSoTimeout(500);
                ByteArrayOutputStream got = new ByteArrayOutputStream();
                try {
                    for (int b; (b = c.getInputStream().read()) >= 0; ) got.write(b);
                } catch (SocketTimeoutException e) { /* arrivata tutta */ }
                c.getOutputStream().write(answer.getBytes(StandardCharsets.UTF_8));
                return got.toString("UTF-8");
            }
        });
    }

    @Test
    public void metodiCorpoEReindirizzamenti() throws Exception {
        try (ServerSocket s = new ServerSocket(0, 5, InetAddress.getByName("127.0.0.1"))) {
            String at = "http://127.0.0.1:" + s.getLocalPort() + "/dav/";
            Future<String> got = once(s, "HTTP/1.1 207 x\r\nContent-Length: 2\r\nConnection: close\r\n\r\nè");
            assertArrayEquals(new String[] { "207", "è", at + "a%20b" }, send(at + "a%20b", "PROPFIND", new JSObject().put("Depth", "1").put("Content-Type", "application/xml"), "<è/>", null));
            assertTrue(got.get(), got.get().startsWith("PROPFIND /dav/a%20b HTTP/1.1") && got.get().contains("Depth: 1") && got.get().endsWith("\r\n\r\n<è/>"));
            File f = File.createTempFile("dav", "x");
            Files.write(f.toPath(), "contenuto".getBytes());
            got = once(s, "HTTP/1.1 201 x\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            assertEquals("201", send(at + "f", "PUT", new JSObject().put("If-None-Match", "*"), null, f)[0]);
            assertTrue(got.get(), got.get().contains("Content-Length: 9") && got.get().endsWith("contenuto"));
            // una modifica non si rifà altrove
            got = once(s, "HTTP/1.1 301 x\r\nLocation: http://127.0.0.1:1/\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            assertEquals("301", send(at + "f", "DELETE", new JSObject(), null, null)[0]);
            got.get();
        }
        assertThrows(IllegalArgumentException.class, () -> send("http://127.0.0.1/", "TRACE", new JSObject(), null, null));
    }

    /** Con NEXTCLOUD=http://… e NC_LOGIN=utente:password prova un server vero. */
    @Test
    public void veroNextcloud() throws Exception {
        String base = System.getenv("NEXTCLOUD"), login = System.getenv("NC_LOGIN");
        Assume.assumeNotNull(base, login);
        String dav = base + "/remote.php/dav/files/" + login.split(":")[0] + "/";
        JSObject h = new JSObject().put("Authorization", "Basic " + Base64.getEncoder().encodeToString(login.getBytes()));
        assertEquals("201", send(dav + "prova%20java.txt", "PUT", new JSObject(h.toString()).put("If-None-Match", "*"), "ciao è", null)[0]);
        assertEquals("201", send(dav + "prova%20java.txt", "MOVE", new JSObject(h.toString()).put("Destination", dav + "prova%202.txt").put("Overwrite", "F"), null, null)[0]);
        String[] r = send(dav + "prova%202.txt", "PROPFIND", new JSObject(h.toString()).put("Depth", "0"), null, null);
        assertEquals("207", r[0]);
        assertTrue(r[1].contains("getetag"));
        assertEquals("ciao è", send(dav + "prova%202.txt", "GET", h, null, null)[1]);
        assertEquals("204", send(dav + "prova%202.txt", "DELETE", h, null, null)[0]);
    }
}
