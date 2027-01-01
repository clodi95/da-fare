package app.dafare.todo;

import static org.junit.Assert.*;
import static org.mockito.Mockito.*;

import android.net.Uri;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.*;
import androidx.appcompat.app.AppCompatActivity;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.*;
import org.junit.runner.RunWith;
import org.mockito.ArgumentCaptor;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 31, 35 })
public class VideoTest {

    static final long SIZE = 284L << 20; // come un video vero di 284 MB, ma i byte si calcolano
    static final Uri APP = Uri.parse("https://localhost");
    ServerSocket s;
    AtomicLong sent = new AtomicLong();
    List<String> asked = Collections.synchronizedList(new ArrayList<>());
    volatile int breaks = 0;

    static byte at(long i) {
        return (byte) ((i * 31) ^ (i >> 13));
    }

    @Before
    public void server() throws Exception {
        RemoteVideo.pause = 5;
        s = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        new Thread(() -> {
            while (!s.isClosed()) {
                try {
                    Socket x = s.accept();
                    new Thread(() -> {
                        try (x) {
                            answer(x);
                        } catch (IOException e) { /* il lettore ha chiuso */ }
                    }).start();
                } catch (IOException e) { /* chiuso */ }
            }
        }).start();
    }

    void answer(Socket x) throws IOException {
        BufferedReader in = new BufferedReader(new InputStreamReader(x.getInputStream()));
        String path = in.readLine(), r = null, line;
        while (!(line = in.readLine()).isEmpty()) if (line.startsWith("Range: bytes=")) r = line.substring(7);
        asked.add(r);
        OutputStream o = x.getOutputStream();
        if (path.contains("/no") || path.contains("/tutto")) {
            o.write(("HTTP/1.1 " + (path.contains("/no") ? "403 No" : "200 OK") + "\r\nContent-Length: 3\r\nConnection: close\r\n\r\nabc").getBytes());
            return;
        }
        String[] p = r.substring(6).split("-");
        long from = Long.parseLong(p[0]), to = p.length > 1 ? Long.parseLong(p[1]) : SIZE - 1;
        o.write(("HTTP/1.1 206 Partial Content\r\nContent-Range: bytes " + from + "-" + to + "/" + SIZE + "\r\nContent-Length: " + (to - from + 1) + "\r\nConnection: close\r\n\r\n").getBytes());
        byte[] b = new byte[8192];
        for (long i = from; i <= to; ) {
            int n = (int) Math.min(b.length, to - i + 1);
            for (int k = 0; k < n; k++) b[k] = at(i + k);
            o.write(b, 0, n);
            sent.addAndGet(n);
            i += n;
            if (to > 9 && breaks > 0 && i - from > 50000) { // la rete cade a metà
                breaks--;
                return;
            }
        }
    }

    @After
    public void stop() throws Exception {
        s.close();
    }

    String url(String p) {
        return "http://127.0.0.1:" + s.getLocalPort() + p;
    }

    PluginCall open(String url) {
        PluginCall c = mock(PluginCall.class);
        when(c.getString("url", "")).thenReturn(url);
        when(c.getString("type", "")).thenReturn("video/mp4");
        new VideoPlugin().open(c);
        return c;
    }

    String path() {
        PluginCall c = open(url("/v"));
        ArgumentCaptor<JSObject> got = ArgumentCaptor.forClass(JSObject.class);
        verify(c, timeout(5000)).resolve(got.capture());
        return got.getValue().getString("path");
    }

    WebResourceResponse ask(String url, String range) {
        WebResourceRequest q = mock(WebResourceRequest.class);
        when(q.getUrl()).thenReturn(Uri.parse(url));
        when(q.getRequestHeaders()).thenReturn(range == null ? Map.of() : Map.of("Range", range));
        return VideoPlugin.answer(q, APP);
    }

    void same(InputStream in, long from, int n) throws IOException {
        byte[] b = new byte[n];
        new DataInputStream(in).readFully(b);
        for (int i = 0; i < n; i++) if (b[i] != at(from + i)) fail("byte " + (from + i));
    }

    @Test
    public void aPezziESaltandoAvanti() throws Exception {
        String at = "https://localhost" + path();
        WebResourceResponse r = ask(at, "bytes=0-");
        assertEquals(206, r.getStatusCode());
        assertEquals("video/mp4", r.getMimeType());
        assertEquals("bytes 0-" + (SIZE - 1) + "/" + SIZE, r.getResponseHeaders().get("Content-Range"));
        assertEquals(SIZE, r.getData().available());
        same(r.getData(), 0, 300000);
        r.getData().close();
        // avanti di 200 MB: come fa il WebView, si salta e poi si legge
        long far = 200L << 20;
        r = ask(at, "bytes=" + far + "-");
        assertEquals(String.valueOf(SIZE - far), r.getResponseHeaders().get("Content-Length"));
        assertEquals(far, r.getData().skip(far));
        same(r.getData(), far, 300000);
        r.getData().close();
        assertEquals("bytes=" + far + "-", asked.get(asked.size() - 1));
        // la fine del file, dove certi MP4 tengono l'indice
        r = ask(at, "bytes=" + (SIZE - 10) + "-");
        r.getData().skip(SIZE - 10);
        same(r.getData(), SIZE - 10, 10);
        assertEquals(-1, r.getData().read());
        assertTrue("mandati " + sent.get(), sent.get() < 20L << 20);
        assertEquals(416, ask(at, "bytes=" + SIZE + "-").getStatusCode());
        assertEquals(200, ask(at, null).getStatusCode());
    }

    @Test
    public void riprendeSeLaReteCade() throws Exception {
        String at = "https://localhost" + path();
        breaks = 3;
        WebResourceResponse r = ask(at, "bytes=1000-");
        r.getData().skip(1000);
        same(r.getData(), 1000, 400000);
        assertEquals(0, breaks);
        breaks = 999;
        s.close(); // ora il server non c’è più
        assertThrows(IOException.class, () -> new DataInputStream(r.getData()).readFully(new byte[9 << 20]));
        String id = at.substring(at.lastIndexOf('/') + 1);
        assertNotNull(VideoPlugin.items.get(id).error);
        assertFalse(VideoPlugin.items.get(id).error.contains("127"));
    }

    @Test
    public void rifiuta() {
        verify(open(url("/no")), timeout(5000)).reject("HTTP 403", "HTTP");
        verify(open(url("/tutto")), timeout(5000)).reject("HTTP 200", "RANGE");
        verify(open("http://127.0.0.1:1/"), timeout(5000)).reject(anyString(), eq("NET"));
        verify(open("file:///etc/hosts"), timeout(5000)).reject(anyString(), eq("HTTP"));
        assertEquals(404, ask("https://localhost/_video_/inventato", null).getStatusCode());
        assertNull(ask("https://altrove.example" + path(), null));
        assertNull(ask("https://localhost/index.html", null));
    }

    public static class Screen extends AppCompatActivity {

        @Override
        protected void onCreate(android.os.Bundle b) {
            setTheme(androidx.appcompat.R.style.Theme_AppCompat);
            super.onCreate(b);
        }
    }

    @Test
    public void schermoIntero() {
        AppCompatActivity a = Robolectric.buildActivity(Screen.class).setup().get();
        FullScreen f = new FullScreen(mock(Bridge.class), a);
        ViewGroup all = (ViewGroup) a.getWindow().getDecorView();
        int before = all.getChildCount();
        WebChromeClient.CustomViewCallback done = mock(WebChromeClient.CustomViewCallback.class);
        for (int i = 1; i < 3; i++) {
            f.onShowCustomView(new View(a), done);
            assertEquals(before + 1, all.getChildCount());
            a.getOnBackPressedDispatcher().onBackPressed();
            assertEquals(before, all.getChildCount());
            verify(done, times(i)).onCustomViewHidden();
            assertFalse(a.isFinishing());
        }
    }
}
