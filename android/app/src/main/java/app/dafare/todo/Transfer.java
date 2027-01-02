package app.dafare.todo;

import app.dafare.todo.DeviceFilesPlugin.Refused;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Copia e sposta file tra cartelle, e tra il telefono e un server Seafile. Non sovrascrive mai e non tiene i file in memoria.
 * L'unica eccezione è replace, che cambia un file solo se è ancora quello letto. */
final class Transfer {

    private static final int BUFFER = 256 * 1024;

    private Transfer() {}

    /** Il primo nome libero: "foto.jpg", "foto (2).jpg"… */
    static File free(File dir, String name) {
        int dot = name.lastIndexOf('.');
        String stem = dot > 0 ? name.substring(0, dot) : name, ext = dot > 0 ? name.substring(dot) : "";
        File f = new File(dir, name);
        for (int n = 2; f.exists(); n++) f = new File(dir, stem + " (" + n + ")" + ext);
        return f;
    }

    static File toFolder(File from, File dir, boolean move) throws Refused {
        if (!from.isFile()) throw new Refused("GONE");
        if (!dir.isDirectory()) throw new Refused("NO_DIR");
        File to = free(dir, from.getName());
        if (move && from.renameTo(to)) return to;
        // Un'altra memoria (scheda SD), oppure una copia.
        try (InputStream in = new FileInputStream(from)) {
            write(in, dir, to, from.length());
        } catch (IOException e) {
            throw new Refused("FAILED");
        }
        to.setLastModified(from.lastModified());
        if (move && !from.delete()) {
            to.delete();
            throw new Refused("FAILED");
        }
        return to;
    }

    static File create(File from, File dir, String name) throws Refused {
        if (!dir.isDirectory()) throw new Refused("NO_DIR");
        File to = free(dir, name);
        try (InputStream in = new FileInputStream(from)) {
            write(in, dir, to, from.length());
        } catch (IOException e) {
            throw new Refused("FAILED");
        }
        return to;
    }

    /** Risponde con i percorsi di prima e di adesso di tutti i file, da far rileggere ad Android. Non unisce mai due cartelle. */
    static List<File> moveDir(File from, File to) throws Refused {
        if (!from.isDirectory()) throw new Refused("GONE");
        if (to.exists() && !from.getPath().equalsIgnoreCase(to.getPath())) throw new Refused("EXISTS");
        if (!to.getParentFile().isDirectory()) throw new Refused("NO_DIR");
        List<File> out = new ArrayList<>();
        int cut = from.getPath().length();
        try (Stream<Path> all = Files.walk(from.toPath())) {
            all.filter(Files::isRegularFile).forEach((p) -> {
                out.add(p.toFile());
                out.add(new File(to, p.toString().substring(cut)));
            });
        } catch (IOException | UncheckedIOException e) {
            throw new Refused("FAILED");
        }
        if (!from.renameTo(to)) throw new Refused("FAILED");
        return out;
    }

    static void rmdir(File dir) throws Refused {
        if (!dir.exists()) return;
        String[] in = dir.list();
        if (!dir.isDirectory() || in == null || in.length > 0) throw new Refused("FULL_DIR");
        if (!dir.delete()) throw new Refused("FAILED");
    }

    /** Scrive su un file nascosto e gli dà il nome vero solo quando è completo. */
    private static void write(InputStream in, File dir, File to, long size) throws IOException, Refused {
        if (dir.getUsableSpace() < size) throw new Refused("FULL");
        File part = new File(dir, ".dafare-" + UUID.randomUUID() + ".tmp");
        try {
            long got;
            try (FileOutputStream out = new FileOutputStream(part)) {
                got = pipe(in, out);
                out.getFD().sync();
            }
            if (got != size) throw new Refused("CUT");
            if (to.exists() || !part.renameTo(to)) throw new Refused("FAILED");
        } finally {
            part.delete();
        }
    }

    /**
     * Mette il contenuto di from al posto di to: prima lo scrive tutto accanto, poi scambia i nomi in un colpo solo.
     * Se intanto to è cambiato (byte o secondi diversi) si ferma. keep: resta la data di prima.
     */
    static void replace(File from, File to, long size, long time, boolean keep) throws IOException, Refused {
        long was = to.lastModified();
        if (!to.isFile()) throw new Refused("GONE");
        if (to.length() != size || was / 1000 != time) throw new Refused("NEWER");
        if (!to.canWrite()) throw new Refused("DENIED");
        File dir = to.getParentFile(), part = new File(dir, ".dafare-" + UUID.randomUUID() + ".tmp");
        try (InputStream in = new FileInputStream(from)) {
            write(in, dir, part, from.length());
            if (keep) part.setLastModified(was);
            if (to.length() != size || to.lastModified() != was) throw new Refused("NEWER");
            Files.move(part.toPath(), to.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            part.delete();
        }
    }

    private static long pipe(InputStream in, OutputStream out) throws IOException {
        byte[] b = new byte[BUFFER];
        long total = 0;
        for (int n; (n = in.read(b)) > 0; total += n) out.write(b, 0, n);
        return total;
    }

    private static HttpURLConnection connect(String url, int read) throws IOException, Refused {
        if (url == null || !url.matches("https?://.+")) throw new Refused("SERVER");
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(12_000);
        c.setReadTimeout(read);
        return c;
    }

    static File download(String url, File dir, String name, long size) throws Refused {
        if (!dir.isDirectory()) throw new Refused("NO_DIR");
        HttpURLConnection c = null;
        try {
            c = connect(url, 60_000);
            c.setRequestProperty("Accept-Encoding", "identity");
            int status;
            try {
                status = c.getResponseCode();
            } catch (IOException e) {
                throw new Refused("NET");
            }
            if (status != 200) throw new Refused("SERVER");
            File to = free(dir, name);
            try (InputStream in = c.getInputStream()) {
                write(in, dir, to, size);
            }
            return to;
        } catch (IOException e) {
            throw new Refused("CUT");
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** Risponde con il nome che il server ha dato al file: se era già preso ne sceglie un altro. */
    static String upload(File from, String url, String dir) throws Refused {
        if (!from.isFile()) throw new Refused("GONE");
        String edge = "dafare" + UUID.randomUUID().toString().replace("-", "");
        String name = from.getName().replace("\"", "%22").replace("\r", "").replace("\n", "");
        byte[] head = (field(edge, "parent_dir", dir) + field(edge, "replace", "0")
            + "--" + edge + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"" + name + "\"\r\nContent-Type: application/octet-stream\r\n\r\n").getBytes(StandardCharsets.UTF_8);
        byte[] tail = ("\r\n--" + edge + "--\r\n").getBytes(StandardCharsets.UTF_8);
        long size = from.length();
        HttpURLConnection c = null;
        try (InputStream in = new FileInputStream(from)) {
            c = connect(url, 180_000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setFixedLengthStreamingMode(head.length + size + tail.length);
            c.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + edge);
            OutputStream out;
            try {
                out = c.getOutputStream();
            } catch (IOException e) {
                throw new Refused("NET");
            }
            out.write(head);
            if (pipe(in, out) != size) throw new Refused("CUT");
            out.write(tail);
            out.close();
            int status = c.getResponseCode();
            if (status == 403) throw new Refused("SEA_DENIED");
            if (status == 443 || status == 442) throw new Refused("SEA_FULL");
            if (status != 200) throw new Refused("SERVER");
            ByteArrayOutputStream body = new ByteArrayOutputStream();
            try (InputStream r = c.getInputStream()) {
                pipe(r, body);
            }
            JSONObject done = new JSONArray(new String(body.toByteArray(), StandardCharsets.UTF_8)).getJSONObject(0);
            if (done.getLong("size") != size) throw new Refused("CUT");
            return done.getString("name");
        } catch (IOException e) {
            throw new Refused("CUT");
        } catch (JSONException e) {
            throw new Refused("SERVER");
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String field(String edge, String name, String value) {
        return "--" + edge + "\r\nContent-Disposition: form-data; name=\"" + name + "\"\r\n\r\n" + value + "\r\n";
    }
}
