package app.dafare.immagini;

import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.graphics.*;
import android.net.Uri;
import android.view.Gravity;
import android.view.View;
import android.widget.*;
import java.io.*;
import java.util.List;
import java.util.Locale;

/** Formato, qualità e dati della foto, con il peso vero del file: quello che si legge è il file già pronto, e salvare è solo consegnarlo. */
final class SaveBox {

    static final String JPEG = "image/jpeg", PNG = "image/png", WEBP = "image/webp", PDF = "application/pdf";
    private static final String[] TYPES = { JPEG, PNG, WEBP, PDF }, NAMES = { "JPEG", "PNG", "WebP", "PDF" };

    private final EditActivity a;
    private final Ui ui;
    private final SharedPreferences kept;
    private final Runnable closed;
    private final AlertDialog box;
    private final TextView[] chips = new TextView[4];
    private final TextView weight, how, data, note;
    private final SeekBar bar;
    private final LinearLayout go;
    private String type;
    private int quality;
    private volatile int turn;
    private volatile boolean gone;
    private File made;
    private final Runnable again = this::settled;
    // solo nel filo di lavoro
    private Bitmap full;
    private List<Ocr.Word> words;

    SaveBox(EditActivity a, Ui ui, Runnable closed) {
        this.a = a;
        this.ui = ui;
        this.closed = closed;
        kept = a.getSharedPreferences("stile", 0);
        quality = kept.getInt("qualita", 92);
        type = first(a.type);
        weight = ui.label("", 26, ui.ink, true);
        weight.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        note = ui.label("", 14, ui.soft, false);
        LinearLayout kinds = ui.row();
        for (int i = 0; i < 4; i++) {
            int k = i;
            chips[i] = ui.button(NAMES[i], false, (v) -> {
                type = TYPES[k];
                refresh();
                make();
            });
            chips[i].setPadding(0, 0, 0, 0);
            kinds.addView(ui.gap(Ui.grow(chips[i]), i == 0 ? 0 : 6, 0, 0, 0));
        }
        how = ui.label("", 15, ui.ink, true);
        bar = ui.seek(90, quality - 10, (v) -> {
            quality = v + 10;
            how.setText("Qualità " + quality + "%");
            ready(false);
            a.main.removeCallbacks(again);
            a.main.postDelayed(again, 250);
        }, () -> {});
        data = ui.button("", false, (v) -> a.metadata(() -> {
            refresh();
            make();
        }));
        data.setGravity(Gravity.CENTER_VERTICAL);
        data.setPadding(ui.dp(16), ui.dp(10), ui.dp(16), ui.dp(10));
        data.setMaxLines(3);
        go = ui.column();
        LinearLayout all = ui.column(weight, ui.gap(note, 0, 2, 0, 14), kinds, ui.gap(how, 0, 14, 0, 0), bar, ui.gap(data, 0, 8, 0, 14), go);
        all.setPadding(ui.dp(22), ui.dp(20), ui.dp(22), ui.dp(16));
        ScrollView s = new ScrollView(a);
        s.addView(all);
        box = ui.dialog().setView(s).setOnDismissListener((d) -> close()).create();
        refresh();
        box.show();
        make();
    }

    /** Il formato da cui si parte: quello dell'originale, se si può riscrivere. */
    static String first(String type) {
        return type.equals(JPEG) || type.equals(PNG) || type.equals(WEBP) ? type : type.startsWith("image/hei") || type.equals("image/avif") || type.contains("dng") || type.contains("raw") ? JPEG : PNG;
    }

    /** La qualità è ferma: si rifà il file. */
    private void settled() {
        kept.edit().putInt("qualita", quality).apply();
        if (!gone) make();
    }

    private void refresh() {
        for (int i = 0; i < 4; i++) {
            boolean on = TYPES[i].equals(type);
            chips[i].setBackground(ui.touch(on ? ui.accent : ui.line, 14));
            chips[i].setTextColor(on ? ui.onAccent : ui.ink);
            chips[i].setSelected(on);
        }
        boolean free = type.equals(PNG);
        bar.setEnabled(!free);
        bar.setAlpha(free ? .35f : 1);
        how.setText(free ? "PNG non perde qualità" : "Qualità " + quality + "%");
        boolean pdf = type.equals(PDF);
        data.setVisibility(pdf ? View.GONE : View.VISIBLE);
        String d = a.contents();
        data.setText(d.isEmpty() ? "Dati della foto: nessuno" : "Dati della foto: " + d);
        go.removeAllViews();
        if (a.guest) go.addView(ui.button(pdf ? "Aggiungi il PDF a Da fare" : "Salva in Da fare", true, (v) -> a.give(made, type)));
        else {
            go.addView(ui.button(pdf ? "Salva il PDF" : "Salva una copia", true, (v) -> a.copy(made, type)));
            if (a.replaceable(type)) go.addView(ui.gap(ui.button("Sostituisci l'originale", false, (v) -> a.replace(made)), 0, 8, 0, 0));
        }
        go.addView(ui.gap(ui.button("Condividi", false, (v) -> a.send(made, type)), 0, 8, 0, 0));
        ready(false);
    }

    private void ready(boolean on) {
        for (int i = 0; i < go.getChildCount(); i++) {
            go.getChildAt(i).setEnabled(on);
            go.getChildAt(i).setAlpha(on ? 1 : .4f);
        }
    }

    private void make() {
        int mine = ++turn;
        String type = this.type;
        int quality = this.quality;
        Edit e = a.now;
        ready(false);
        weight.setText("Calcolo…");
        note.setText(e.outW() + " × " + e.outH() + " px");
        File to = Files.ready(a, Files.named(a.name, type));
        a.worker.execute(() -> {
            if (gone || mine != turn) return;
            String wrong = null;
            boolean text = false;
            try {
                if (full == null) full = Out.render(a.source, e);
                if (type.equals(PDF)) {
                    if (words == null) words = a.read(full, new Matrix());
                    File j = Files.temp(a);
                    Out.encode(Out.plain(full), JPEG, quality, Meta.NONE, j, () -> mine != turn);
                    try (InputStream f = a.getAssets().open("vuoto.ttf")) {
                        ByteArrayOutputStream font = new ByteArrayOutputStream();
                        Files.pour(f, font);
                        Out.pdf(j, full.getWidth(), full.getHeight(), words, font.toByteArray(), to);
                    }
                    j.delete();
                    text = !words.isEmpty();
                } else Out.encode(full, type, quality, e.info, to, () -> mine != turn);
            } catch (InterruptedIOException x) {
                to.delete();
                return;
            } catch (OutOfMemoryError x) {
                full = null;
                wrong = "L'immagine è troppo grande per questo telefono: riducila in Misure.";
            } catch (Exception x) {
                android.util.Log.w("DaFareImmagini", x);
                wrong = "Non riesco a preparare il file.";
            }
            String bad = wrong;
            boolean found = text;
            long n = to.length();
            a.main.post(() -> {
                if (gone || mine != turn) {
                    to.delete();
                    return;
                }
                if (bad != null) {
                    weight.setText("Non riuscito");
                    note.setText(bad);
                    return;
                }
                if (made != null) made.delete();
                made = to;
                weight.setText(size(n));
                note.setText(e.outW() + " × " + e.outH() + " px" + (type.equals(PDF) ? found ? ", con il testo da cercare e copiare" : ", senza testo: non ne ho trovato" : a.weight > 0 ? ". L'originale pesa " + size(a.weight) : ""));
                ready(true);
            });
        });
    }

    static String size(long n) {
        return n < 1000 ? n + " byte" : n < 1_000_000 ? Math.round(n / 1e3) + " KB" : String.format(Locale.ITALY, n < 10_000_000 ? "%.2f MB" : "%.1f MB", n / 1e6);
    }

    void dismiss() {
        box.dismiss();
    }

    private void close() {
        if (gone) return;
        gone = true;
        turn++;
        a.worker.execute(() -> {
            full = null;
            words = null;
        });
        closed.run();
    }
}
