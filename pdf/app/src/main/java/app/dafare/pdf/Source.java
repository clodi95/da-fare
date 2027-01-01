package app.dafare.pdf;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.*;

/** Il file aperto. Si legge sul posto; si copia nella cache solo se chi lo dà non permette di saltare da un punto all'altro. */
final class Source implements Closeable {

    final Uri uri;
    final String name;
    private final ContentResolver from;
    private File copy; // copia nella cache, se serve
    private File open; // versione senza password, per il disegno

    Source(Context c, Uri uri, String name) throws IOException {
        this.uri = uri;
        from = c.getContentResolver();
        this.name = name != null ? name : nameOf(c, uri);
        ParcelFileDescriptor p = from.openFileDescriptor(uri, "r");
        if (p == null) throw new FileNotFoundException();
        try {
            if (p.getStatSize() < 0) {
                copy = Files.temp(c);
                try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(p); OutputStream out = new FileOutputStream(copy)) {
                    Files.pour(in, out);
                }
            }
        } finally {
            p.close();
        }
    }

    static String nameOf(Context c, Uri uri) {
        try (Cursor q = c.getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (q != null && q.moveToFirst() && q.getString(0) != null) return q.getString(0);
        } catch (RuntimeException ignored) {}
        return "Documento.pdf";
    }

    /** L'originale, da leggere. Chi lo chiede lo chiude. */
    ParcelFileDescriptor original() throws IOException {
        return copy != null ? ParcelFileDescriptor.open(copy, ParcelFileDescriptor.MODE_READ_ONLY) : from.openFileDescriptor(uri, "r");
    }

    /** Quello che Android sa disegnare: l'originale, o la versione aperta con la password. */
    ParcelFileDescriptor drawable() throws IOException {
        return open != null ? ParcelFileDescriptor.open(open, ParcelFileDescriptor.MODE_READ_ONLY) : original();
    }

    void unlocked(File f) {
        open = f;
    }

    @Override
    public void close() {
        if (copy != null) copy.delete();
        if (open != null) open.delete();
    }
}
