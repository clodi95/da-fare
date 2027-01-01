package app.dafare.pdf;

import android.content.Context;
import android.net.Uri;
import androidx.core.content.FileProvider;
import java.io.*;
import java.util.UUID;

final class Files {

    /** Di lavoro: si eliminano appena finito. */
    static File temp(Context c) {
        File d = new File(c.getCacheDir(), "lavoro");
        d.mkdirs();
        return new File(d, UUID.randomUUID() + ".pdf");
    }

    /** Da dare a un'altra app, con il nome giusto. Restano finché non scadono (App.java). */
    static File ready(Context c, String name) {
        File d = new File(c.getCacheDir(), "pronti/" + UUID.randomUUID());
        d.mkdirs();
        return new File(d, clean(name));
    }

    static Uri share(Context c, File f) {
        return FileProvider.getUriForFile(c, "app.dafare.pdf.file", f);
    }

    static String clean(String name) {
        String n = name.replaceAll("[\\p{Cntrl}\\\\/:*?\"<>|]", "_").trim();
        if (n.length() > 120) n = n.substring(0, 120);
        return n.isEmpty() ? "Documento.pdf" : n;
    }

    static String stem(String name) {
        return name.replaceFirst("(?i)\\.pdf$", "");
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
