package app.dafare.todo;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.IOException;
import java.util.Iterator;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import okhttp3.*;

/** Le richieste WebDAV a Nextcloud: i loro metodi (PROPFIND, MOVE…) HttpURLConnection di Android non li accetta. */
@CapacitorPlugin(name = "Dav")
public class DavPlugin extends Plugin {

    private static final Set<String> METHODS = Set.of("GET", "POST", "PUT", "DELETE", "PROPFIND", "MKCOL", "MOVE", "COPY");
    // Un reindirizzamento si segue solo leggendo: rifare altrove una modifica, o mandare altrove la password, non va bene.
    private static final OkHttpClient HTTP = new OkHttpClient.Builder().connectTimeout(12, TimeUnit.SECONDS).followRedirects(false).followSslRedirects(false).build();

    /** url, method, headers, body (testo) o file (percorso), wait in ms. -> { status, data, url } */
    @PluginMethod
    public void request(PluginCall call) {
        try {
            String file = call.getString("file");
            send(call.getString("url"), call.getString("method", "GET"), call.getObject("headers", new JSObject()), call.getString("body"), file == null ? null : allowed(file), call.getInt("wait", 30000), new Callback() {
                @Override
                public void onFailure(Call c, IOException e) {
                    call.reject("Il server non risponde", "NET", e);
                }

                @Override
                public void onResponse(Call c, Response r) {
                    try (r) {
                        call.resolve(new JSObject().put("status", r.code()).put("data", r.body().string()).put("url", r.request().url().toString()));
                    } catch (IOException e) {
                        call.reject("Risposta interrotta", "NET", e);
                    }
                }
            });
        } catch (Exception e) {
            call.reject("Richiesta non valida", "FAILED", e);
        }
    }

    /** Solo dalla propria cache o, se l'utente ha dato l'accesso, dalla memoria condivisa. */
    private File allowed(String path) throws Exception {
        File f = new File(path).getCanonicalFile();
        if (f.getPath().startsWith(getContext().getCacheDir().getCanonicalPath() + "/")) return f;
        return DeviceFilesPlugin.file(path);
    }

    static void send(String url, String method, JSObject headers, String body, File file, int wait, Callback done) {
        if (!METHODS.contains(method)) throw new IllegalArgumentException(method);
        Request.Builder b = new Request.Builder().url(url);
        for (Iterator<String> i = headers.keys(); i.hasNext(); ) {
            String k = i.next();
            b.header(k, headers.getString(k));
        }
        String type = headers.getString("Content-Type");
        MediaType t = type == null ? null : MediaType.parse(type);
        RequestBody data = file != null ? RequestBody.create(file, t) : body != null ? RequestBody.create(body.getBytes(java.nio.charset.StandardCharsets.UTF_8), t) : Set.of("POST", "PUT").contains(method) ? RequestBody.create(new byte[0], t) : null;
        HTTP.newBuilder().readTimeout(wait, TimeUnit.MILLISECONDS).writeTimeout(60, TimeUnit.SECONDS).followRedirects(method.equals("GET")).followSslRedirects(method.equals("GET")).build().newCall(b.method(method, data).build()).enqueue(done);
    }
}
