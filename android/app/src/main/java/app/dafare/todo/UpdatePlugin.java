package app.dafare.todo;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;

/** Il ponte tra l'app e WebUpdate. */
@CapacitorPlugin(name = "Update")
public class UpdatePlugin extends Plugin {

    static WebUpdate updates; // creato da MainActivity; null se qualcosa è andato storto

    @PluginMethod
    public void check(PluginCall call) {
        if (updates == null) {
            call.reject("Aggiornamenti non disponibili");
            return;
        }
        new Thread(() -> {
            try {
                WebUpdate.Result r = updates.check((name) -> {
                    HttpURLConnection c = (HttpURLConnection) new URL(WebUpdate.URL + name).openConnection();
                    c.setConnectTimeout(15_000);
                    c.setReadTimeout(30_000);
                    c.setUseCaches(false);
                    if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
                    return c.getInputStream();
                });
                call.resolve(new JSObject().put("status", r.status).put("version", r.version));
            } catch (IOException e) {
                call.reject("Rete non disponibile", "OFFLINE", e);
            } catch (Exception e) {
                call.reject("Aggiornamento rifiutato", "REFUSED", e);
            }
        }).start();
    }

    @PluginMethod
    public void apply(PluginCall call) {
        File dir = updates == null ? null : updates.waiting(call.getInt("running", 0));
        call.resolve(new JSObject().put("applied", dir != null));
        // Stessa origine di prima: i dati salvati restano.
        if (dir != null) getActivity().runOnUiThread(() -> bridge.setServerBasePath(dir.getPath()));
    }

    @PluginMethod
    public void ready(PluginCall call) {
        if (updates != null) updates.ready(call.getInt("build", 0));
        call.resolve();
    }
}
