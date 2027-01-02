package app.dafare.todo;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.IOException;

/** Come PdfEdit, per le immagini: le modifica l'app "Da fare Editor Immagini" (cartella img/). */
@CapacitorPlugin(name = "ImgEdit")
public class ImgEditPlugin extends Plugin {

    static final String APP = "app.dafare.immagini";

    @PluginMethod
    public void state(PluginCall call) {
        call.resolve(new JSObject().put("installed", PdfEditPlugin.installed(getContext(), APP)));
    }

    /** uri (già nella cache), type, name, theme, e id da ritrovare nella risposta. -> { id, uri?, name?, type? }, senza uri se non è cambiata. */
    @PluginMethod
    public void edit(PluginCall call) {
        if (!PdfEditPlugin.installed(getContext(), APP)) {
            call.reject("Manca Da fare Editor Immagini", "NO_APP");
            return;
        }
        try {
            File f = new File(Uri.parse(call.getString("uri")).getPath());
            startActivityForResult(call, intent(getContext(), f, call.getString("type", "image/*"), call.getString("name"), call.getString("theme")), "edited");
        } catch (ActivityNotFoundException e) {
            call.reject("Manca Da fare Editor Immagini", "NO_APP");
        } catch (Exception e) {
            call.reject("File non aperto", e);
        }
    }

    static Intent intent(Context c, File file, String type, String name, String theme) {
        return new Intent(APP + ".MODIFICA").setPackage(APP)
            .setDataAndType(FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", file), type).putExtra("nome", name).putExtra("tema", theme)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    }

    @ActivityCallback
    private void edited(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Context c = getContext();
        new Thread(() -> {
            try {
                call.resolve(take(c, result.getResultCode(), result.getData()).put("id", call.getString("id")));
            } catch (Exception e) {
                call.reject("Modifiche non arrivate", "LOST", e);
            }
        }).start();
    }

    static JSObject take(Context c, int code, Intent data) throws IOException {
        JSObject out = new JSObject();
        Uri u = code == Activity.RESULT_OK && data != null ? data.getData() : null;
        if (u == null) return out;
        return out.put("uri", PdfEditPlugin.copy(c, APP, u, "modificata")).put("name", PdfEditPlugin.nameOf(c, u)).put("type", c.getContentResolver().getType(u));
    }
}
