package app.dafare.pdf;

import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.RectF;
import android.graphics.pdf.PdfRenderer;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.util.LruCache;
import java.io.IOException;
import java.util.*;
import java.util.concurrent.*;

/**
 * Disegna le pagine con il motore di Android, in un solo filo perché il motore ne ammette uno. Prima ciò che si guarda adesso:
 * la pagina aperta passa avanti alla griglia, e le richieste uscite dallo schermo si tolgono.
 */
final class Render {

    interface Got {
        void page(Bitmap b);
    }

    interface Job<T> {
        T run() throws Exception;
    }

    private static final int SMALL = 0, BIG = 1, NOW = 2;

    private final class Task implements Runnable, Comparable<Task> {

        final Object owner;
        final int rank;
        final long turn;
        final Runnable work;

        Task(Object owner, int rank, Runnable work) {
            this.owner = owner;
            this.rank = rank;
            this.work = work;
            turn = turns.incrementAndGet();
        }

        @Override
        public void run() {
            work.run();
        }

        @Override
        public int compareTo(Task o) {
            return rank != o.rank ? o.rank - rank : Long.compare(turn, o.turn);
        }
    }

    private final java.util.concurrent.atomic.AtomicLong turns = new java.util.concurrent.atomic.AtomicLong();
    private final PriorityBlockingQueue<Runnable> queue = new PriorityBlockingQueue<>();
    private final ThreadPoolExecutor line = new ThreadPoolExecutor(1, 1, 0, TimeUnit.SECONDS, queue, (r) -> new Thread(r, "pagine"));
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final LruCache<Long, Bitmap> cache = new LruCache<Long, Bitmap>((int) Math.min(160 << 20, Runtime.getRuntime().maxMemory() / 4)) {
        @Override
        protected int sizeOf(Long k, Bitmap b) {
            return b.getByteCount();
        }
    };
    private PdfRenderer pdf; // solo nel filo "pagine"
    private volatile boolean closed;
    final int count;
    final float[] sizes; // larghezza e altezza in punti, 0 se non si sa ancora

    /** Da chiamare fuori dal filo principale. SecurityException: serve la password. */
    Render(ParcelFileDescriptor file) throws IOException {
        try {
            pdf = new PdfRenderer(file); // se riesce, il file lo chiude lui
        } catch (IOException | RuntimeException e) {
            try {
                file.close();
            } catch (IOException ignored) {}
            throw e;
        }
        count = pdf.getPageCount();
        sizes = new float[count * 2];
        if (count > 0) measure(0); // la prima griglia ha già le proporzioni giuste
    }

    private void measure(int i) {
        try (PdfRenderer.Page p = pdf.openPage(i)) {
            sizes[i * 2] = p.getWidth();
            sizes[i * 2 + 1] = p.getHeight();
        } catch (RuntimeException ignored) {}
    }

    float wide(int i) {
        return sizes[i * 2] > 0 ? sizes[i * 2] : sizes[0] > 0 ? sizes[0] : 595;
    }

    float high(int i) {
        return sizes[i * 2 + 1] > 0 ? sizes[i * 2 + 1] : sizes[1] > 0 ? sizes[1] : 842;
    }

    private static long key(int page, int side) {
        return (long) page << 32 | side;
    }

    Bitmap cached(int page, int side) {
        return cache.get(key(page, side));
    }

    /** La pagina intera, com'è nel file, con il lato lungo di side pixel. Risponde nel filo principale; null se è rovinata. */
    void want(Object owner, int page, int side, boolean big, Got got) {
        add(new Task(owner, big ? BIG : SMALL, () -> {
            Bitmap b = cached(page, side);
            if (b == null && (b = draw(page, side, null)) != null) cache.put(key(page, side), b);
            Bitmap done = b;
            ui.post(() -> {
                if (!closed) got.page(done);
            });
        }));
    }

    /** Solo una parte, ingrandita: area in frazioni della pagina, w x h pixel. */
    void part(Object owner, int page, RectF area, int w, int h, Got got) {
        add(new Task(owner, NOW, () -> {
            Bitmap b = region(page, area, w, h);
            ui.post(() -> {
                if (!closed) got.page(b);
            });
        }));
    }

    void drop(Object owner) {
        queue.removeIf((r) -> ((Task) r).owner == owner);
    }

    /** Un lavoro nel filo delle pagine, aspettandone la fine. Non dal filo principale. */
    <T> T wait(Job<T> job) throws Exception {
        FutureTask<T> f = new FutureTask<>(job::run);
        add(new Task(this, SMALL, f));
        if (closed) f.cancel(false);
        try {
            return f.get();
        } catch (ExecutionException e) {
            throw e.getCause() instanceof Exception ? (Exception) e.getCause() : e;
        }
    }

    private void add(Task t) {
        if (!closed) line.execute(t); // il primo parte senza passare dalla coda, gli altri in ordine
    }

    /** Nel filo "pagine". turn: rotazione da applicare, oppure null per la pagina com'è. */
    Bitmap draw(int i, int side, int[] turn) {
        if (pdf == null) return null;
        try (PdfRenderer.Page p = pdf.openPage(i)) {
            float w = p.getWidth(), h = p.getHeight(), k = side / Math.max(w, h);
            sizes[i * 2] = w;
            sizes[i * 2 + 1] = h;
            int rot = turn == null ? 0 : turn[0];
            boolean lying = rot % 180 != 0;
            Bitmap b = Bitmap.createBitmap(Math.max(1, Math.round((lying ? h : w) * k)), Math.max(1, Math.round((lying ? w : h) * k)), Bitmap.Config.ARGB_8888);
            b.eraseColor(Color.WHITE);
            Matrix m = new Matrix();
            m.postTranslate(-w / 2, -h / 2);
            m.postRotate(rot);
            m.postScale(k, k);
            m.postTranslate(b.getWidth() / 2f, b.getHeight() / 2f);
            p.render(b, null, m, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
            return b;
        } catch (RuntimeException | OutOfMemoryError e) {
            return null;
        }
    }

    private Bitmap region(int i, RectF a, int w, int h) {
        if (pdf == null) return null;
        try (PdfRenderer.Page p = pdf.openPage(i)) {
            Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            b.eraseColor(Color.WHITE);
            Matrix m = new Matrix();
            m.postTranslate(-a.left * p.getWidth(), -a.top * p.getHeight());
            m.postScale(w / (a.width() * p.getWidth()), h / (a.height() * p.getHeight()));
            p.render(b, null, m, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
            return b;
        } catch (RuntimeException | OutOfMemoryError e) {
            return null;
        }
    }

    void trim() {
        cache.trimToSize(cache.maxSize() / 4);
    }

    void close() {
        if (closed) return;
        for (Runnable r; (r = queue.poll()) != null; ) if (((Task) r).work instanceof Future) ((Future<?>) ((Task) r).work).cancel(false);
        line.execute(new Task(this, NOW, () -> {
            if (pdf != null) pdf.close();
            pdf = null;
        }));
        closed = true;
        line.shutdown();
        cache.evictAll();
    }

    /** Il riquadro che contiene tutto ciò che non è sfondo, con un piccolo margine. null se la pagina è vuota. */
    static Doc.Crop content(Bitmap b) {
        int w = b.getWidth(), h = b.getHeight(), l = w, t = h, r = -1, d = -1;
        int[] px = new int[w * h];
        b.getPixels(px, 0, w, 0, 0, w, h);
        // Lo sfondo è il colore più chiaro comune agli angoli: le scansioni non sono mai bianche del tutto.
        int ground = Math.min(Math.min(light(px[0]), light(px[w - 1])), Math.min(light(px[w * (h - 1)]), light(px[w * h - 1])));
        int limit = Math.max(90, ground - 40);
        int[] rows = new int[h], cols = new int[w];
        for (int y = 0, i = 0; y < h; y++) for (int x = 0; x < w; x++, i++) if (light(px[i]) < limit) {
            rows[y]++;
            cols[x]++;
        }
        for (int y = 0; y < h; y++) if (rows[y] > 0) {
            t = Math.min(t, y);
            d = y;
        }
        for (int x = 0; x < w; x++) if (cols[x] > 0) {
            l = Math.min(l, x);
            r = x;
        }
        if (r < 0) return null;
        float m = .015f;
        return new Doc.Crop(Math.max(0, (float) l / w - m), Math.max(0, (float) t / h - m), Math.min(1, (r + 1f) / w + m), Math.min(1, (d + 1f) / h + m));
    }

    private static int light(int c) {
        return (Color.red(c) * 3 + Color.green(c) * 6 + Color.blue(c)) / 10;
    }
}
