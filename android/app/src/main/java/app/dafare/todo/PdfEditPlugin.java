package app.dafare.todo;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.util.UUID;

/** Modifica un PDF con l'app "Da fare PDF" (cartella pdf/) e riporta qui il risultato. */
@CapacitorPlugin(name = "PdfEdit")
public class PdfEditPlugin extends Plugin {

    static final String APP = "app.dafare.pdf";

    /** installed: c'è, ed è firmata con la stessa chiave di questa app. code e version: quella installata. */
    @PluginMethod
    public void state(PluginCall call) {
        call.resolve(about(getContext()));
    }

    static JSObject about(Context c) {
        JSObject out = new JSObject().put("installed", installed(c));
        try {
            PackageInfo p = c.getPackageManager().getPackageInfo(APP, 0);
            if (out.optBoolean("installed")) out.put("code", PackageInfoCompat.getLongVersionCode(p)).put("version", p.versionName);
        } catch (PackageManager.NameNotFoundException e) {
            // Non c'è: lo dice già installed.
        }
        return out;
    }

    static boolean installed(Context c) {
        return c.getPackageManager().checkSignatures(c.getPackageName(), APP) == PackageManager.SIGNATURE_MATCH;
    }

    /** uri (già nella cache), name, theme, e id da ritrovare nella risposta. -> { id, uri?, extracted: [{ uri, name }] } */
    @PluginMethod
    public void edit(PluginCall call) {
        if (!installed(getContext())) {
            call.reject("Manca Da fare PDF", "NO_APP");
            return;
        }
        try {
            startActivityForResult(call, intent(getContext(), new File(Uri.parse(call.getString("uri")).getPath()), call.getString("name"), call.getString("theme")), "edited");
        } catch (ActivityNotFoundException e) {
            call.reject("Manca Da fare PDF", "NO_APP");
        } catch (Exception e) {
            call.reject("File non aperto", e);
        }
    }

    static Intent intent(Context c, File file, String name, String theme) {
        Uri uri = FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", file);
        return new Intent(APP + ".MODIFICA").setComponent(new ComponentName(APP, APP + ".EditActivity")).setDataAndType(uri, "application/pdf").putExtra("nome", name).putExtra("tema", theme)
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

    /** Copia subito i file nella propria cache: il permesso di leggerli dura poco. */
    static JSObject take(Context c, int code, Intent data) throws IOException {
        JSObject out = new JSObject();
        JSArray extracted = new JSArray();
        if (code == Activity.RESULT_OK && data != null) {
            if (data.getData() != null) out.put("uri", copy(c, data.getData(), "modificato.pdf"));
            ClipData clip = data.getClipData();
            for (int i = 0; clip != null && i < clip.getItemCount(); i++) {
                Uri u = clip.getItemAt(i).getUri();
                if (u != null && !u.equals(data.getData())) extracted.put(new JSObject().put("uri", copy(c, u, "estratto.pdf")).put("name", nameOf(c, u)));
            }
        }
        return out.put("extracted", extracted);
    }

    private static String nameOf(Context c, Uri u) {
        try (Cursor q = c.getContentResolver().query(u, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            return q != null && q.moveToFirst() && q.getString(0) != null ? q.getString(0) : "Pagine estratte.pdf";
        }
    }

    private static String copy(Context c, Uri from, String name) throws IOException {
        if (!"content".equals(from.getScheme()) || !(APP + ".file").equals(from.getAuthority())) throw new IOException("indirizzo");
        File dir = new File(c.getCacheDir(), "aperti/" + UUID.randomUUID());
        dir.mkdirs();
        File to = new File(dir, name);
        try (InputStream in = c.getContentResolver().openInputStream(from); OutputStream o = new FileOutputStream(to)) {
            if (in == null) throw new FileNotFoundException();
            byte[] b = new byte[1 << 16];
            for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n);
        }
        return Uri.fromFile(to).toString();
    }
}
