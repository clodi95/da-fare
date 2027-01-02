package app.dafare.immagini;

import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import androidx.core.content.FileProvider;
import java.io.*;
import java.util.UUID;

final class Files {

    /** Di lavoro: lo stato da riprendere se Android chiude l'app. */
    static File temp(Context c) {
        File d = new File(c.getCacheDir(), "lavoro");
        d.mkdirs();
        return new File(d, UUID.randomUUID().toString());
    }

    /** Da dare a un'altra app, con il nome giusto. Restano finché non scadono (App.java). */
    static File ready(Context c, String name) {
        File d = new File(c.getCacheDir(), "pronti/" + UUID.randomUUID());
        d.mkdirs();
        return new File(d, clean(name));
    }

    static Uri share(Context c, File f) {
        return FileProvider.getUriForFile(c, "app.dafare.immagini.file", f);
    }

    static String nameOf(Context c, Uri uri) {
        try (Cursor q = c.getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (q != null && q.moveToFirst() && q.getString(0) != null) return q.getString(0);
        } catch (RuntimeException ignored) {}
        return "Immagine";
    }

    static String clean(String name) {
        String n = name.replaceAll("[\\p{Cntrl}\\\\/:*?\"<>|]", "_").trim();
        if (n.length() > 120) n = n.substring(n.length() - 120); // l'estensione resta
        return n.isEmpty() ? "Immagine" : n;
    }

    static String stem(String name) {
        return name.replaceFirst("\\.[A-Za-z0-9]{1,5}$", "");
    }

    /** Il nome con l'estensione del formato in cui si salva. */
    static String named(String name, String type) {
        String ext = type.equals("image/png") ? "png" : type.equals("application/pdf") ? "pdf" : type.equals("image/webp") ? "webp" : "jpg";
        return name.matches(ext.equals("jpg") ? "(?i).*\\.(jpe?g|jfif)$" : "(?i).*\\." + ext + "$") ? name : stem(name) + "." + ext;
    }

    static void pour(InputStream in, OutputStream out) throws IOException {
        byte[] b = new byte[1 << 16];
        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
    }

    /** Sostituisce il contenuto di uri. */
    static void write(Context c, File from, Uri uri) throws IOException {
        try (InputStream in = new FileInputStream(from); OutputStream out = c.getContentResolver().openOutputStream(uri, "wt")) {
            if (out == null) throw new FileNotFoundException();
            pour(in, out);
        }
    }

    static void expire(File dir, long before) {
        File[] l = dir.listFiles();
        if (l == null) return;
        for (File f : l) {
            if (f.isDirectory()) expire(f, before);
            if (f.lastModified() < before) f.delete(); // una cartella piena resta
        }
    }
}
