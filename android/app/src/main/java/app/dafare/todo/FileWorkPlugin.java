package app.dafare.todo;

import android.content.Context;
import android.content.Intent;
import android.util.Log;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** La coda delle operazioni sui file tra le notifiche: il lavoro lo fa la parte web, qui si mostra a che punto è e si tiene viva l'app. */
@CapacitorPlugin(name = "FileWork")
public class FileWorkPlugin extends Plugin {

    private static FileWorkPlugin live;

    @Override
    public void load() {
        live = this;
    }

    /** title, text, done e total (total 0: non si sa a che punto è). Chiamata a ogni avanzamento. */
    @PluginMethod
    public void show(PluginCall call) {
        Context c = getContext();
        Intent i = FileWorkService.intent(c, call.getString("title", ""), call.getString("text", ""), call.getInt("done", 0), call.getInt("total", 0));
        try {
            if (!FileWorkService.update(c, i)) ContextCompat.startForegroundService(c, i);
            call.resolve(new JSObject().put("shown", true));
        } catch (RuntimeException e) {
            // Android non lascia partire un servizio se l'app non si vede: la coda va avanti finché può, senza notifica.
            Log.w("DaFare", "Notifica delle operazioni non avviata", e);
            call.resolve(new JSObject().put("shown", false));
        }
    }

    /** Coda finita. Con un testo, se l'app non si vede, resta una notifica normale che dice com'è andata. */
    @PluginMethod
    public void end(PluginCall call) {
        FileWorkService.end(getContext(), call.getString("title"), call.getString("text"));
        call.resolve();
    }

    /** "Ferma" dalla notifica. */
    static void stopped() {
        if (live != null) live.notifyListeners("stop", new JSObject(), true);
    }

    @Override
    protected void handleOnDestroy() {
        if (live != this) return;
        live = null; // senza la pagina il lavoro non va avanti
        FileWorkService.end(getContext(), null, null);
    }
}
