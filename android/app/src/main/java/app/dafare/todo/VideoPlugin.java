package app.dafare.todo;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayInputStream;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Streaming dei video da Seafile. La pagina è in https e il WebView blocca i video in http: passano da qui.
 * La pagina riceve un indirizzo dell'app con un codice a caso, che vale solo per quel video.
 */
@CapacitorPlugin(name = "Video")
public class VideoPlugin extends Plugin {

    static final String PATH = "/_video_/";
    private static final Pattern RANGE = Pattern.compile("bytes=(\\d+)-(\\d*)");

    static class Item {

        String url, type, error;
        long size;
    }

    static final Map<String, Item> items = Collections.synchronizedMap(
        new LinkedHashMap<String, Item>() {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Item> e) {
                return size() > 20;
            }
        }
    );

    /** url, type -> path. Errori: NET se il server non risponde, RANGE se non sa mandare un pezzo, HTTP per il resto. */
    @PluginMethod
    public void open(PluginCall call) {
        String url = call.getString("url", ""), type = call.getString("type", "");
        if (!url.matches("(?i)https?://.+")) {
            call.reject("indirizzo", "HTTP");
            return;
        }
        new Thread(() -> {
            try {
                Item i = new Item();
                i.url = url;
                i.type = type.startsWith("video/") ? type : "video/mp4";
                i.size = RemoteVideo.probe(url);
                String id = UUID.randomUUID().toString();
                items.put(id, i);
                call.resolve(new JSObject().put("path", PATH + id));
            } catch (RemoteVideo.Status e) {
                call.reject(e.getMessage(), e.code == 200 || e.code == 206 ? "RANGE" : "HTTP");
            } catch (Exception e) {
                call.reject(RemoteVideo.reason(e), "NET");
            }
        }).start();
    }

    /** L'ultimo errore di rete di un video, per dire cosa è andato storto. */
    @PluginMethod
    public void error(PluginCall call) {
        Item i = items.get(call.getString("path", "").replace(PATH, ""));
        call.resolve(new JSObject().put("error", i == null ? null : i.error));
    }

    /** null se la richiesta non è per un video di qui. app: l'indirizzo della pagina. */
    static WebResourceResponse answer(WebResourceRequest q, Uri app) {
        Uri u = q.getUrl();
        if (u.getPath() == null || !u.getPath().startsWith(PATH) || !Objects.equals(u.getAuthority(), app.getAuthority()) || !Objects.equals(u.getScheme(), app.getScheme())) return null;
        Item i = items.get(u.getPath().substring(PATH.length()));
        if (i == null || q.isForMainFrame()) return none(404, "Not Found", new HashMap<>());
        String asked = null;
        for (Map.Entry<String, String> h : q.getRequestHeaders().entrySet()) if ("Range".equalsIgnoreCase(h.getKey())) asked = h.getValue();
        Map<String, String> h = new HashMap<>();
        h.put("Accept-Ranges", "bytes");
        h.put("Cache-Control", "no-store");
        h.put("X-Content-Type-Options", "nosniff");
        Matcher m = asked == null ? null : RANGE.matcher(asked);
        boolean part = m != null && m.matches();
        if (part) {
            long from = Long.parseLong(m.group(1)), to = m.group(2).isEmpty() ? i.size - 1 : Math.min(Long.parseLong(m.group(2)), i.size - 1);
            if (from > to) {
                h.put("Content-Range", "bytes */" + i.size);
                return none(416, "Range Not Satisfiable", h);
            }
            h.put("Content-Type", i.type);
            h.put("Content-Range", "bytes " + from + "-" + to + "/" + i.size);
            h.put("Content-Length", String.valueOf(to - from + 1));
        } else if (i.size > Integer.MAX_VALUE) h.put("Content-Length", String.valueOf(i.size));
        // Il flusso comincia sempre dall'inizio del file: è il WebView che salta al punto chiesto.
        return new WebResourceResponse(i.type, null, part ? 206 : 200, part ? "Partial Content" : "OK", h, new RemoteVideo(i.url, i.size, (e) -> i.error = e));
    }

    private static WebResourceResponse none(int code, String text, Map<String, String> h) {
        return new WebResourceResponse("text/plain", "UTF-8", code, text, h, new ByteArrayInputStream(new byte[0]));
    }
}
