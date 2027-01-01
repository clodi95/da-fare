package app.dafare.todo;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Un video su un server, letto a pezzi con Range. Il WebView salta da solo al punto che gli serve (skip), e la
 * richiesta parte alla prima lettura da lì. Se la rete cade (VPN, Wi-Fi) riprende da dove era.
 */
class RemoteVideo extends InputStream {

    static class Status extends IOException {

        final int code;

        Status(int code) {
            super("HTTP " + code);
            this.code = code;
        }
    }

    static final int TRIES = 5;
    static int pause = 500; // ms prima del secondo tentativo, poi raddoppia
    private final String url;
    private final long size;
    private final java.util.function.Consumer<String> failed;
    private long at = 0;
    private HttpURLConnection link;
    private InputStream in;
    private volatile boolean closed = false;

    RemoteVideo(String url, long size, java.util.function.Consumer<String> failed) {
        this.url = url;
        this.size = size;
        this.failed = failed;
    }

    static HttpURLConnection ask(String url, long from, String to) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection(); // la rete predefinita, VPN compresa
        c.setConnectTimeout(12000);
        c.setReadTimeout(20000);
        c.setRequestProperty("Accept-Encoding", "identity");
        c.setRequestProperty("Range", "bytes=" + from + "-" + to);
        return c;
    }

    /** Dimensione del file se il server sa mandarne un pezzo. Altrimenti Status: 200 vuol dire che manda solo tutto. */
    static long probe(String url) throws IOException {
        HttpURLConnection c = ask(url, 0, "1");
        try {
            if (c.getResponseCode() != 206) throw new Status(c.getResponseCode());
            String range = String.valueOf(c.getHeaderField("Content-Range"));
            return Long.parseLong(range.substring(range.lastIndexOf('/') + 1).trim());
        } catch (NumberFormatException e) {
            throw new Status(206);
        } finally {
            c.disconnect();
        }
    }

    @Override
    public int available() {
        return size > Integer.MAX_VALUE ? 0 : (int) Math.max(0, size - at); // 0: il WebView non controlla e si fida delle intestazioni
    }

    @Override
    public long skip(long n) {
        long by = Math.max(0, Math.min(n, size - at));
        if (by > 0) {
            drop();
            at += by;
        }
        return by;
    }

    @Override
    public int read() throws IOException {
        byte[] one = new byte[1];
        return read(one, 0, 1) < 0 ? -1 : one[0] & 255;
    }

    @Override
    public int read(byte[] b, int off, int len) throws IOException {
        if (len == 0) return 0;
        for (int i = 1; ; i++) {
            if (closed) throw new IOException("chiuso");
            if (at >= size) return -1;
            try {
                if (in == null) open();
                int n = in.read(b, off, (int) Math.min(len, size - at));
                if (n < 0) throw new IOException("interrotto");
                at += n;
                return n;
            } catch (IOException e) {
                drop();
                if (closed) throw e;
                int code = e instanceof Status ? ((Status) e).code : 500;
                if (code < 500 || i >= TRIES) {
                    failed.accept(reason(e));
                    throw e;
                }
                try {
                    Thread.sleep((long) pause << (i - 1));
                } catch (InterruptedException x) {
                    throw e;
                }
            }
        }
    }

    private void open() throws IOException {
        link = ask(url, at, "");
        int code = link.getResponseCode();
        if (code != 206 && !(code == 200 && at == 0)) throw new Status(code);
        in = new java.io.BufferedInputStream(link.getInputStream(), 65536);
    }

    private void drop() {
        if (link != null) link.disconnect(); // non close(): leggerebbe il resto del file
        link = null;
        in = null;
    }

    @Override
    public void close() {
        closed = true;
        drop();
    }

    /** Solo il tipo di errore: il messaggio di Java può contenere l'indirizzo. */
    static String reason(Exception e) {
        return e instanceof Status ? e.getMessage() : e.getClass().getSimpleName();
    }
}
