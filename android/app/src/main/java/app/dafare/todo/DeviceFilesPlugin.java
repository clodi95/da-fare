package app.dafare.todo;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.MediaStore.Files.FileColumns;
import android.provider.Settings;
import android.util.Base64;
import android.util.Size;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.nio.file.FileVisitResult;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.List;
import java.util.TreeSet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Elenca i file del telefono per la schermata "Aggiungi file", dall'archivio che Android tiene già aggiornato (MediaStore).
 * L'accesso si dà nelle impostazioni di sistema, solo se l'utente lo chiede. I file cambiano solo se è lui a rinominarli, spostarli, copiarli, modificarli o eliminarli.
 */
@CapacitorPlugin(name = "DeviceFiles", permissions = @Permission(alias = "files", strings = { Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE }))
public class DeviceFilesPlugin extends Plugin {

    private static final Uri FILES = MediaStore.Files.getContentUri("external");
    private final ExecutorService lists = Executors.newSingleThreadExecutor(), thumbs = Executors.newFixedThreadPool(3), transfers = Executors.newSingleThreadExecutor(), walks = Executors.newSingleThreadExecutor();

    private boolean granted() {
        return Build.VERSION.SDK_INT >= 30 ? Environment.isExternalStorageManager() : getPermissionState("files") == PermissionState.GRANTED;
    }

    @PluginMethod
    public void state(PluginCall call) {
        call.resolve(new JSObject().put("granted", granted()).put("edit", true).put("move", true).put("hidden", true).put("write", true).put("sync", true).put("trash", Build.VERSION.SDK_INT >= 30));
    }

    @PluginMethod
    public void ask(PluginCall call) {
        if (Build.VERSION.SDK_INT < 30) {
            requestPermissionForAlias("files", call, "answered");
            return;
        }
        try {
            getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + getContext().getPackageName())));
        } catch (ActivityNotFoundException e) {
            getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
        }
        call.resolve(new JSObject().put("granted", false));
    }

    @PermissionCallback
    private void answered(PluginCall call) {
        call.resolve(new JSObject().put("granted", granted()));
    }

    @PluginMethod
    public void list(PluginCall call) {
        lists.execute(() -> {
            try {
                if (!granted()) {
                    call.reject("Accesso negato", "DENIED");
                    return;
                }
                String token = token(getContext());
                JSObject out = new JSObject().put("root", Environment.getExternalStorageDirectory().getPath()).put("token", token);
                if (token != null && token.equals(call.getString("known"))) out.put("same", true);
                else out.put("files", read(getContext().getContentResolver(), call.getInt("limit", Integer.MAX_VALUE)));
                call.resolve(out);
            } catch (RuntimeException e) {
                call.reject("File non letti", e);
            }
        });
    }

    /** Cambia quando cambia un file qualunque: se è lo stesso di prima, l'elenco non serve rileggerlo. */
    static String token(Context c) {
        if (Build.VERSION.SDK_INT < 30) return null;
        try {
            StringBuilder s = new StringBuilder(MediaStore.getVersion(c));
            for (String v : new TreeSet<>(MediaStore.getExternalVolumeNames(c))) s.append(' ').append(v).append(MediaStore.getGeneration(c, v));
            return s.toString();
        } catch (RuntimeException e) {
            return null;
        }
    }

    /** Una riga per file, dal più recente: id, byte, secondi, percorso. Un testo solo passa alla pagina molto prima di tanti oggetti. */
    static String read(ContentResolver r, int limit) {
        StringBuilder out = new StringBuilder();
        String[] columns = { FileColumns._ID, FileColumns.SIZE, FileColumns.DATE_MODIFIED, FileColumns.DATA, FileColumns.MIME_TYPE };
        try (Cursor c = r.query(FILES, columns, null, null, FileColumns.DATE_MODIFIED + " DESC")) {
            for (int n = 0; c != null && n < limit && c.moveToNext();) {
                String path = c.getString(3);
                if (path == null || path.contains("/.") || path.indexOf('\n') >= 0 || path.indexOf('\t') >= 0) continue;
                // Anche le cartelle sono nell'archivio, senza tipo.
                if (c.isNull(4) && new File(path).isDirectory()) continue;
                out.append(c.getLong(0)).append('\t').append(c.getLong(1)).append('\t').append(c.getLong(2)).append('\t').append(path).append('\n');
                n++;
            }
        }
        return out.toString();
    }

    /** I file nascosti, che Android non tiene nel suo archivio: si cercano cartella per cartella. Stesse righe di list, senza id. */
    @PluginMethod
    public void hidden(PluginCall call) {
        change(walks, call, () -> {
            StringBuilder out = new StringBuilder();
            TreeSet<String> roots = new TreeSet<>();
            roots.add(Environment.getExternalStorageDirectory().getPath());
            for (File f : getContext().getExternalFilesDirs(null)) if (f != null && f.getPath().contains("/Android/")) roots.add(f.getPath().substring(0, f.getPath().indexOf("/Android/")));
            for (String r : roots) hiddenIn(new File(r), out);
            return new JSObject().put("files", out.toString());
        });
    }

    /** Nascosto: il nome, o una delle cartelle sopra, comincia con un punto. Fuori il cestino di Android e i file delle app. */
    static void hiddenIn(File root, StringBuilder out) throws IOException {
        int from = root.getPath().length();
        Files.walkFileTree(root.toPath(), new SimpleFileVisitor<Path>() {
            @Override
            public FileVisitResult preVisitDirectory(Path dir, BasicFileAttributes a) {
                String p = dir.toString().substring(from);
                return p.equals("/Android/data") || p.equals("/Android/obb") ? FileVisitResult.SKIP_SUBTREE : FileVisitResult.CONTINUE;
            }

            @Override
            public FileVisitResult visitFile(Path f, BasicFileAttributes a) {
                String path = f.toString(), name = f.getFileName().toString();
                if (a.isRegularFile() && path.indexOf("/.", from) >= 0 && !bin(name) && path.indexOf('\n') < 0 && path.indexOf('\t') < 0) {
                    out.append("-1\t").append(a.size()).append('\t').append(a.lastModifiedTime().toMillis() / 1000).append('\t').append(path).append('\n');
                }
                return FileVisitResult.CONTINUE;
            }

            @Override
            public FileVisitResult visitFileFailed(Path f, IOException e) {
                return FileVisitResult.CONTINUE;
            }

            @Override
            public FileVisitResult postVisitDirectory(Path dir, IOException e) {
                return FileVisitResult.CONTINUE;
            }
        });
    }

    /** I nomi che Android dà ai file eliminati o ancora in arrivo. */
    private static boolean bin(String name) {
        return name.startsWith(".trashed-") || name.startsWith(".pending-");
    }

    /** Rinomina un file nella sua cartella, o lo toglie dal cestino. Non sovrascrive mai. */
    @PluginMethod
    public void rename(PluginCall call) {
        change(call, () -> {
            File from = file(call.getString("from")), to = file(call.getString("to"));
            move(from, to);
            scan(from, to);
            return new JSObject();
        });
    }

    /** Nel cestino di Android per 30 giorni. Prima di Android 11 il cestino non c'è e il file è perso. */
    @PluginMethod
    public void trash(PluginCall call) {
        change(call, () -> {
            File from = file(call.getString("path"));
            if (Build.VERSION.SDK_INT < 30) {
                if (!from.isFile()) throw new Refused("GONE");
                if (!from.delete()) throw new Refused("FAILED");
                scan(from);
                return new JSObject();
            }
            long until = System.currentTimeMillis() / 1000 + 30 * 86400;
            while (trashed(from, until).exists()) until++; // stesso nome eliminato due volte nello stesso istante
            File to = trashed(from, until);
            move(from, to);
            scan(from, to);
            return new JSObject().put("trashed", to.getPath()).put("until", until * 1000);
        });
    }

    /** Sposta o copia in un'altra cartella. Risponde con il percorso nuovo. */
    @PluginMethod
    public void transfer(PluginCall call) {
        change(transfers, call, () -> {
            File from = file(call.getString("path")), to = Transfer.toFolder(from, file(call.getString("dir")), call.getBoolean("move", false));
            scan(from, to);
            return new JSObject().put("path", to.getPath());
        });
    }

    @PluginMethod
    public void mkdir(PluginCall call) {
        change(call, () -> {
            File dir = file(call.getString("path"));
            if (dir.exists()) throw new Refused("EXISTS");
            if (!dir.mkdir()) throw new Refused("FAILED");
            return new JSObject();
        });
    }

    /** Le cartelle dentro una cartella, anche quelle vuote, che l'elenco dei file non conosce. */
    @PluginMethod
    public void dirs(PluginCall call) {
        change(thumbs, call, () -> {
            File dir = file(call.getString("path"));
            boolean hidden = call.getBoolean("hidden", false);
            JSArray names = new JSArray();
            File[] all = dir.listFiles();
            if (all != null) for (File f : all) if ((hidden || !f.getName().startsWith(".")) && f.isDirectory()) names.put(f.getName());
            return new JSObject().put("names", names);
        });
    }

    /** Un contenuto nuovo per un file che c'è già. from è una copia pronta nella cache dell'app. */
    @PluginMethod
    public void write(PluginCall call) {
        change(transfers, call, () -> {
            File to = file(call.getString("path")), from = cached(call.getString("from", ""));
            Transfer.replace(from, to, call.getData().optLong("size", -1), call.getData().optLong("time", -1), call.getBoolean("keep", false));
            scan(to);
            return new JSObject().put("size", to.length()).put("time", to.lastModified() / 1000);
        });
    }

    /** Un file nuovo. from è una copia pronta nella cache dell'app. Se il nome è già preso ne sceglie un altro. */
    @PluginMethod
    public void create(PluginCall call) {
        change(transfers, call, () -> {
            File from = cached(call.getString("from", "")), dir = file(call.getString("dir")), to = Transfer.create(from, dir, file(new File(dir, call.getString("name", "file")).getPath()).getName());
            scan(to);
            return new JSObject().put("path", to.getPath()).put("size", to.length()).put("time", to.lastModified() / 1000);
        });
    }

    /** Sposta o rinomina una cartella, con tutto quello che contiene. */
    @PluginMethod
    public void moveDir(PluginCall call) {
        change(transfers, call, () -> {
            File from = file(call.getString("from")), to = file(call.getString("to"));
            List<File> files = Transfer.moveDir(from, to);
            scan(files.toArray(new File[0]));
            return new JSObject();
        });
    }

    /** Toglie una cartella, solo se è vuota. */
    @PluginMethod
    public void rmdir(PluginCall call) {
        change(transfers, call, () -> {
            Transfer.rmdir(file(call.getString("path")));
            return new JSObject();
        });
    }

    private File cached(String uri) throws Exception {
        File from = new File(String.valueOf(Uri.parse(uri).getPath())).getCanonicalFile();
        if (!from.getPath().startsWith(getContext().getCacheDir().getCanonicalPath() + "/") || !from.isFile()) throw new Refused("DENIED");
        return from;
    }

    /** Da Seafile a una cartella del telefono. */
    @PluginMethod
    public void save(PluginCall call) {
        change(transfers, call, () -> {
            String name = call.getString("name", "file");
            File dir = file(call.getString("dir")), to = Transfer.download(call.getString("url"), dir, file(new File(dir, name).getPath()).getName(), call.getData().optLong("size"));
            scan(to);
            return new JSObject().put("path", to.getPath());
        });
    }

    /** Dal telefono a Seafile. Risponde con il nome scelto dal server. */
    @PluginMethod
    public void send(PluginCall call) {
        change(transfers, call, () -> new JSObject().put("name", Transfer.upload(file(call.getString("path")), call.getString("url"), call.getString("dir"))));
    }

    static class Refused extends Exception {

        Refused(String code) {
            super(code);
        }
    }

    interface Change {
        JSObject run() throws Exception;
    }

    private void change(PluginCall call, Change c) {
        change(lists, call, c);
    }

    private void change(ExecutorService on, PluginCall call, Change c) {
        on.execute(() -> {
            try {
                if (!granted()) throw new Refused("DENIED");
                call.resolve(c.run());
            } catch (Refused e) {
                call.reject("File non modificato", e.getMessage());
            } catch (Exception e) {
                call.reject("File non modificato", "FAILED", e);
            }
        });
    }

    /** Solo file nella memoria condivisa, mai quelli delle app. */
    static File file(String path) throws Exception {
        File f = path == null ? null : new File(path).getCanonicalFile();
        if (f == null || !f.getPath().startsWith("/storage/") || f.getPath().contains("/Android/data/") || f.getPath().contains("/Android/obb/")) throw new Refused("DENIED");
        return f;
    }

    /** Il nome che Android dà ai file nel cestino: li nasconde e li elimina alla scadenza. */
    static File trashed(File f, long until) {
        return new File(f.getParentFile(), ".trashed-" + until + "-" + f.getName());
    }

    static void move(File from, File to) throws Refused {
        if (!from.isFile()) throw new Refused("GONE");
        // Sulla memoria del telefono maiuscole e minuscole sono lo stesso nome.
        if (to.exists() && !from.getPath().equalsIgnoreCase(to.getPath())) throw new Refused("EXISTS");
        if (!from.renameTo(to)) throw new Refused("FAILED");
    }

    private void scan(File... files) {
        String[] paths = new String[files.length];
        for (int i = 0; i < files.length; i++) paths[i] = files[i].getPath();
        MediaScannerConnection.scanFile(getContext(), paths, null, null);
    }

    @PluginMethod
    public void thumb(PluginCall call) {
        thumbs.execute(() -> {
            JSObject out = new JSObject();
            try {
                Bitmap b = granted() ? small(getContext().getContentResolver(), call.getInt("id", -1), call.getString("path"), Math.min(1024, call.getInt("side", SIDE))) : null;
                if (b != null) {
                    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                    b.compress(Bitmap.CompressFormat.JPEG, 80, bytes);
                    out.put("data", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));
                }
            } catch (RuntimeException | OutOfMemoryError e) {
                // Senza miniatura la riga mostra il tipo del file.
            }
            call.resolve(out);
        });
    }

    private static final int SIDE = 144;

    static Bitmap small(ContentResolver r, int id, String path, int side) {
        if (Build.VERSION.SDK_INT >= 29) {
            try {
                return r.loadThumbnail(ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id), new Size(side, side), null);
            } catch (IOException | RuntimeException e) {
                // Si prova a leggere il file.
            }
        }
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(path, o);
        o.inSampleSize = Math.max(1, Integer.highestOneBit(Math.max(1, Math.min(o.outWidth, o.outHeight) / side)));
        o.inJustDecodeBounds = false;
        return BitmapFactory.decodeFile(path, o);
    }
}
