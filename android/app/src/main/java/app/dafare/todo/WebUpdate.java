package app.dafare.todo;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONObject;

/**
 * Prende dal sito della PWA la parte web più nuova. L'app può leggere le notifiche, quindi accetta solo pacchetti
 * firmati con la chiave privata di Da fare (non è nel repository) e mai più vecchi di quello che ha.
 * Se una versione nuova non parte, al terzo avvio si torna a quella dentro l'APK.
 */
final class WebUpdate {

    static final String URL = "https://clodi95.github.io/da-fare/app/";
    static final String KEY = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEd3OOY4WaYyiqrSahoOlEAFidOJHYF6CSgDer1zrDL4nYhOScjdU/H3cIvrrZBwnOltOXCAwIYwcc0wBZU4JHFg==";
    private static final int MAX = 30 << 20;

    interface Fetcher {
        InputStream open(String name) throws IOException;
    }

    static final class Result {
        final String status, version; // none, ready, native (serve un APK più nuovo)

        Result(String status, String version) {
            this.status = status;
            this.version = version;
        }
    }

    private final Context context;
    private final SharedPreferences prefs;
    private final File root;
    private final PublicKey key;
    private final int bundled, nativeLevel;

    WebUpdate(Context c, String key, int bundled, int nativeLevel) throws Exception {
        context = c;
        prefs = c.getSharedPreferences("aggiornamenti", Context.MODE_PRIVATE);
        root = new File(c.getNoBackupFilesDir(), "web");
        this.key = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(Base64.decode(key, Base64.DEFAULT)));
        this.bundled = bundled;
        this.nativeLevel = nativeLevel;
    }

    static WebUpdate of(Context c) throws Exception {
        int bundled;
        try (InputStream in = c.getAssets().open("public/build.json")) {
            bundled = new JSONObject(new String(read(in, 10_000), StandardCharsets.UTF_8)).getInt("build");
        }
        return new WebUpdate(c, KEY, bundled, c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionCode);
    }

    private File dir(int build) {
        return new File(root, String.valueOf(build));
    }

    /** All'avvio: la cartella da mostrare, o null per la parte web dentro l'APK. */
    synchronized File choose() {
        int build = prefs.getInt("build", 0), tries = prefs.getInt("tries", 0);
        boolean ok = prefs.getBoolean("ok", false);
        File use = null;
        if (build > bundled && new File(dir(build), "index.html").exists()) {
            if (ok || tries < 2) use = dir(build);
            else prefs.edit().putInt("bad", build).putInt("build", 0).commit();
        }
        if (use != null && !ok) prefs.edit().putInt("tries", tries + 1).commit();
        File[] old = root.listFiles();
        if (old != null) for (File f : old) if (!f.equals(use)) delete(f);
        return use;
    }

    /** L'app è aperta: passa subito alla versione scaricata. */
    synchronized File waiting(int running) {
        int build = prefs.getInt("build", 0);
        if (build <= Math.max(bundled, running) || !dir(build).exists()) return null;
        prefs.edit().putInt("tries", 1).commit();
        return dir(build);
    }

    /** La parte web è partita e ha aperto i dati. */
    synchronized void ready(int build) {
        if (prefs.getInt("build", 0) == build) prefs.edit().putBoolean("ok", true).commit();
    }

    synchronized Result check(Fetcher from) throws Exception {
        JSONObject signed = new JSONObject(text(from, "update.json"));
        String payload = signed.getString("payload");
        Signature s = Signature.getInstance("SHA256withECDSA");
        s.initVerify(key);
        s.update(payload.getBytes(StandardCharsets.UTF_8));
        if (!s.verify(Base64.decode(signed.getString("signature"), Base64.DEFAULT))) throw new SecurityException("firma non valida");

        JSONObject p = new JSONObject(payload);
        int build = p.getInt("build"), have = Math.max(bundled, prefs.getInt("build", 0));
        String version = p.getString("version");
        if (build == prefs.getInt("bad", 0) || build < have || build == bundled) return new Result("none", version);
        if (build == have) return new Result(prefs.getBoolean("ok", false) ? "none" : "ready", version);
        if (p.getInt("minNative") > nativeLevel) return new Result("native", version);

        byte[] zip;
        try (InputStream in = from.open("bundle-" + build + ".zip")) {
            zip = read(in, MAX);
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(zip)) hex.append(String.format("%02x", b));
        if (!hex.toString().equals(p.getString("sha256"))) throw new SecurityException("pacchetto diverso da quello firmato");

        File tmp = new File(root, build + ".tmp");
        delete(tmp);
        delete(dir(build));
        unzip(zip, tmp);
        if (!tmp.renameTo(dir(build))) throw new IOException("cartella non creata");
        prefs.edit().putInt("build", build).putInt("tries", 0).putBoolean("ok", false).commit();
        return new Result("ready", version);
    }

    private static String text(Fetcher from, String name) throws IOException {
        try (InputStream in = from.open(name)) {
            return new String(read(in, 100_000), StandardCharsets.UTF_8);
        }
    }

    static void unzip(byte[] zip, File to) throws IOException {
        long total = 0;
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip))) {
            for (ZipEntry e; (e = in.getNextEntry()) != null; ) {
                File f = new File(to, e.getName());
                if (!f.getCanonicalPath().startsWith(to.getCanonicalPath() + File.separator)) throw new IOException("percorso non valido");
                if (e.isDirectory()) continue;
                f.getParentFile().mkdirs();
                byte[] data = read(in, MAX);
                if ((total += data.length) > 2L * MAX) throw new IOException("troppo grande");
                try (FileOutputStream out = new FileOutputStream(f)) {
                    out.write(data);
                }
            }
        }
    }

    private static byte[] read(InputStream in, int max) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[16384];
        for (int n; (n = in.read(b)) > 0; ) {
            out.write(b, 0, n);
            if (out.size() > max) throw new IOException("troppo grande");
        }
        return out.toByteArray();
    }

    private static void delete(File f) {
        File[] in = f.listFiles();
        if (in != null) for (File c : in) delete(c);
        f.delete();
    }
}
