package app.dafare.todo;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.webkit.MimeTypeMap;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.util.Locale;

/** Apre un allegato, già copiato nella cache, con un'altra app. */
@CapacitorPlugin(name = "FileOpen")
public class FileOpenPlugin extends Plugin {

    @PluginMethod
    public void open(PluginCall call) {
        try {
            File file = new File(Uri.parse(call.getString("uri")).getPath());
            // FileProvider accetta solo le cartelle dichiarate in file_paths.xml.
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent view = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, typeOf(file.getName(), call.getString("type")))
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(view);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Nessuna app per questo file", "NO_APP");
        } catch (Exception e) {
            call.reject("File non aperto", e);
        }
    }

    static String typeOf(String name, String given) {
        if (given != null && !given.equals("application/octet-stream")) return given;
        String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return type != null ? type : "application/octet-stream";
    }
}
