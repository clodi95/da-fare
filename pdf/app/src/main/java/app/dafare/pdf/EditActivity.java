package app.dafare.pdf;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.*;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.widget.*;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import androidx.recyclerview.widget.GridLayoutManager;
import androidx.recyclerview.widget.ItemTouchHelper;
import androidx.recyclerview.widget.RecyclerView;
import java.io.*;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * L'editor. Da "Da fare" arriva con startActivityForResult: sta nella sua stessa finestra di attività, e "Salva" ci riporta
 * con il file modificato. Da solo, "Salva" scrive nel file aperto.
 */
public class EditActivity extends Activity {

    static final String FROM_DAFARE = "app.dafare.pdf.MODIFICA";
    private static final int COPY = 1, EXTRACT = 2;

    private interface Work {
        void run() throws Exception;
    }

    final Handler main = new Handler(Looper.getMainLooper());
    final ExecutorService worker = Executors.newSingleThreadExecutor();
    private Ui ui;
    private boolean guest; // aperta da "Da fare"
    private Uri uri;
    Source source;
    String password;
    private Render render;
    private Doc doc;
    private final Set<Integer> chosen = new HashSet<>();
    final Map<Integer, List<Word>> words = new HashMap<>(); // testo riconosciuto, per pagina nel file
    private boolean newWords;
    private final ArrayList<Uri> extracted = new ArrayList<>(); // da riportare a "Da fare"
    private String restore;
    private boolean lifted; // le pagine hanno già anche le annotazioni che erano nel file
    private boolean dragging;

    private FrameLayout root;
    private TextView title, sub, scope, all, save, message, busyText;
    private ImageView undo, redo;
    private LinearLayout grid, big, texts;
    private View busy, busyStop, scopeRow, tools;
    private RecyclerView list;
    private GridLayoutManager spans;
    private final Pages pages = new Pages();
    private int side = 512;

    private PageView view;
    private TextView bigTitle, cutFor;
    private View viewTools, cutTools, viewPick, before, after, bigUndo;
    private Annotate annotate;
    private LinearLayout bigFoot;
    private boolean annotating, annotateFromGrid;
    private int at; // pagina aperta
    private boolean cutting, cutFromGrid;
    private Set<Integer> cutSet = new HashSet<>();
    private TextView textBody;
    private String textAll = "";
    private volatile boolean stop;
    private boolean working, backOn;
    private Object backCall;
    private File pending; // pronto da scrivere dove l'utente sceglie

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        Intent i = getIntent();
        guest = FROM_DAFARE.equals(i.getAction()) && getCallingActivity() != null;
        ui = new Ui(this, i.getStringExtra("tema"));
        build();
        if (b != null) {
            restore = b.getString("pagine");
            lifted = b.getBoolean("sciolte");
            ArrayList<Uri> had = b.getParcelableArrayList("estratti");
            if (had != null) extracted.addAll(had);
            String p = b.getString("pronto");
            pending = p == null ? null : new File(p);
        }
        String name = i.getStringExtra("nome");
        if (name != null) title.setText(Files.stem(name));
        uri = Intent.ACTION_SEND.equals(i.getAction()) ? i.getParcelableExtra(Intent.EXTRA_STREAM) : i.getData();
        // Solo contenuti dati da altre app: un percorso potrebbe indicare i file privati di questa.
        if (uri == null || !"content".equals(uri.getScheme()) || "app.dafare.pdf.file".equals(uri.getAuthority())) {
            fatal("Non riesco ad aprire questo file.");
            return;
        }
        open(null);
    }

    /* ---------- schermata ---------- */

    private void build() {
        title = ui.label("", 18, ui.ink, true);
        title.setSingleLine();
        title.setEllipsize(android.text.TextUtils.TruncateAt.END);
        sub = ui.label("Apro…", 14, ui.soft, false);
        sub.setSingleLine();
        undo = ui.icon(R.drawable.i_undo, "Annulla", (v) -> step(true));
        redo = ui.icon(R.drawable.i_redo, "Ripeti", (v) -> step(false));
        save = ui.button("Salva", true, (v) -> save());
        save.setSingleLine();
        ImageView more = ui.icon(R.drawable.i_more, "Altro", this::menu);
        LinearLayout top = ui.row(ui.icon(R.drawable.i_back, guest ? "Torna a Da fare" : "Indietro", (v) -> back()), Ui.grow(ui.column(title, sub)), undo, redo, save, more);
        top.setPadding(ui.dp(4), ui.dp(6), ui.dp(4), ui.dp(6));

        list = new RecyclerView(this);
        spans = new GridLayoutManager(this, 2);
        list.setLayoutManager(spans);
        list.setHasFixedSize(true);
        list.setItemAnimator(new androidx.recyclerview.widget.DefaultItemAnimator());
        ((androidx.recyclerview.widget.SimpleItemAnimator) list.getItemAnimator()).setSupportsChangeAnimations(false);
        list.getItemAnimator().setMoveDuration(150);
        list.getItemAnimator().setRemoveDuration(100);
        list.setPadding(ui.dp(6), 0, ui.dp(6), ui.dp(12));
        list.setClipToPadding(false);
        list.addOnLayoutChangeListener((v, l, t, r, bt, ol, ot, or, ob) -> {
            if (r - l != or - ol && r > l) columns(r - l);
        });
        list.setAdapter(pages);
        new ItemTouchHelper(new Drag()).attachToRecyclerView(list);

        scope = ui.label("", 15, ui.soft, false);
        all = ui.label("Tutte", 15, ui.accent, true);
        for (TextView t : new TextView[] { all }) {
            t.setPadding(ui.dp(12), ui.dp(12), ui.dp(12), ui.dp(12));
            t.setBackground(ui.touch(0, 12));
        }
        all.setOnClickListener((v) -> pickAll());
        TextView pick = ui.label("Scegli…", 15, ui.accent, true);
        pick.setPadding(ui.dp(12), ui.dp(12), ui.dp(12), ui.dp(12));
        pick.setBackground(ui.touch(0, 12));
        pick.setOnClickListener((v) -> askPages());
        scopeRow = ui.row(Ui.grow(scope), pick, all);
        scopeRow.setPadding(ui.dp(16), 0, ui.dp(4), 0);
        tools = ui.row(
            ui.tool(R.drawable.i_mark, "Annota", (v) -> annotateGrid()), ui.tool(R.drawable.i_right, "Ruota", (v) -> turn(chosen, 90)), ui.tool(R.drawable.i_crop, "Ritaglia", (v) -> cutGrid()), ui.tool(R.drawable.i_move, "Sposta", (v) -> askMove()),
            ui.tool(R.drawable.i_ocr, "OCR", (v) -> ocr(chosen)), ui.tool(R.drawable.i_extract, "Estrai", (v) -> extract()), ui.tool(R.drawable.i_trash, "Elimina", (v) -> delete(chosen)));
        tools.setPadding(ui.dp(4), 0, ui.dp(4), ui.dp(4));
        LinearLayout foot = ui.column(scopeRow, tools);
        foot.setBackgroundColor(ui.panel);
        list.setLayoutParams(new LinearLayout.LayoutParams(-1, 0, 1));
        grid = ui.column(top, list, foot);
        foot.setVisibility(View.INVISIBLE);
        tools.setTag(foot);

        root = new FrameLayout(this);
        root.addView(grid, new FrameLayout.LayoutParams(-1, -1));
        message = ui.label("", 15, ui.bg, true);
        message.setPadding(ui.dp(16), ui.dp(12), ui.dp(16), ui.dp(12));
        message.setBackground(ui.touch(ui.ink, 14));
        message.setVisibility(View.GONE);
        message.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        FrameLayout.LayoutParams low = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        low.setMargins(ui.dp(16), 0, ui.dp(16), ui.dp(124));
        root.addView(message, low);
        setContentView(root);
        ui.window(root);
        for (View v : new View[] { undo, redo }) v.setVisibility(View.GONE);
        enable(save, false);
    }

    private void columns(int width) {
        int n = Math.max(2, Math.round(width / (float) ui.dp(150)));
        spans.setSpanCount(n);
        side = Math.max(256, (int) Math.ceil(width * 1.25f / n / 128f) * 128);
        main.post(pages::notifyDataSetChanged);
    }

    private static void enable(View v, boolean on) {
        v.setEnabled(on);
        v.setAlpha(on ? 1 : .35f);
    }

    /** La pagina grande e il ritaglio: si creano la prima volta che servono. */
    private void buildBig() {
        if (big != null) return;
        bigTitle = ui.label("", 18, ui.ink, true);
        viewPick = ui.icon(R.drawable.i_check, "Scegli questa pagina", (v) -> {
            int src = doc.pages.get(at).src;
            if (!chosen.remove(src)) chosen.add(src);
            refresh();
            showPage();
        });
        LinearLayout top = ui.row(ui.icon(R.drawable.i_back, "Torna alle pagine", (v) -> back()), Ui.grow(bigTitle),
            bigUndo = ui.icon(R.drawable.i_undo, "Annulla", (v) -> step(true)), before = ui.icon(R.drawable.i_prev, "Pagina prima", (v) -> view.go(-1)), after = ui.icon(R.drawable.i_next, "Pagina dopo", (v) -> view.go(1)), viewPick);
        top.setPadding(ui.dp(4), ui.dp(6), ui.dp(8), ui.dp(6));
        view = new PageView(this, ui, (by) -> {
            if (at + by < 0 || at + by >= doc.pages.size()) return false;
            at += by;
            showPage();
            return true;
        });
        view.setLayoutParams(new LinearLayout.LayoutParams(-1, 0, 1));
        viewTools = ui.row(
            ui.tool(R.drawable.i_mark, "Annota", (v) -> annotate(false)), ui.tool(R.drawable.i_left, "Sinistra", (v) -> turn(here(), -90)), ui.tool(R.drawable.i_right, "Destra", (v) -> turn(here(), 90)), ui.tool(R.drawable.i_crop, "Ritaglia", (v) -> cut(here(), false)),
            ui.tool(R.drawable.i_ocr, "OCR", (v) -> ocr(here())), ui.tool(R.drawable.i_trash, "Elimina", (v) -> delete(here())));
        viewTools.setPadding(ui.dp(4), ui.dp(4), ui.dp(4), ui.dp(4));
        cutFor = ui.button("", false, this::cutScope);
        cutFor.setSingleLine();
        TextView auto = ui.button("Togli i margini", false, (v) -> margins()), whole = ui.button("Intera", false, (v) -> view.cut(Doc.Crop.ALL));
        for (TextView t : new TextView[] { auto, whole }) t.setSingleLine();
        cutTools = ui.column(
            cutFor, ui.gap(ui.row(ui.gap(Ui.grow(auto), 0, 0, 8, 0), Ui.grow(whole)), 0, 8, 0, 8),
            ui.row(ui.gap(Ui.grow(ui.button("Annulla", false, (v) -> back())), 0, 0, 8, 0), Ui.grow(ui.button("Ritaglia", true, (v) -> cutDone()))));
        cutTools.setPadding(ui.dp(12), ui.dp(12), ui.dp(12), ui.dp(12));
        LinearLayout foot = bigFoot = ui.column(viewTools, cutTools);
        foot.setBackgroundColor(ui.panel);
        big = ui.column(top, view, foot);
        big.setBackgroundColor(ui.bg);
        big.setClickable(true);
        root.addView(big, 1, new FrameLayout.LayoutParams(-1, -1));
    }

    private void buildBusy() {
        if (busy != null) return;
        busyText = ui.label("", 17, ui.ink, true);
        busyText.setGravity(Gravity.CENTER);
        busyText.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        busyStop = ui.button("Annulla", false, (v) -> {
            stop = true;
            busyText.setText("Mi fermo…");
        });
        ProgressBar spin = new ProgressBar(this);
        spin.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(ui.accent));
        LinearLayout box = ui.column(spin, ui.gap(busyText, 0, 14, 0, 14), busyStop);
        box.setPadding(ui.dp(24), ui.dp(24), ui.dp(24), ui.dp(24));
        box.setBackground(ui.touch(ui.panel, 18));
        FrameLayout f = new FrameLayout(this);
        f.setBackgroundColor(0x66000000);
        f.setClickable(true);
        f.addView(box, new FrameLayout.LayoutParams(ui.dp(280), -2, Gravity.CENTER));
        root.addView(busy = f, new FrameLayout.LayoutParams(-1, -1));
    }

    private final Runnable showBusy = () -> {
        if (working) busy.setVisibility(View.VISIBLE);
    };

    /** Un lavoro lungo, fuori dal filo principale. L'attesa si mostra solo se dura più di un attimo. */
    private void work(String text, boolean stoppable, Work job, Runnable then) {
        if (working) return;
        working = true;
        stop = false;
        buildBusy();
        busyText.setText(text);
        busyStop.setVisibility(stoppable ? View.VISIBLE : View.GONE);
        busy.setVisibility(View.GONE);
        main.postDelayed(showBusy, 150);
        worker.execute(() -> {
            Exception failed = null;
            try {
                job.run();
            } catch (Exception e) {
                failed = e;
            } catch (OutOfMemoryError e) {
                failed = new IOException("memoria", e);
            }
            Exception f = failed;
            main.post(() -> {
                working = false;
                main.removeCallbacks(showBusy);
                busy.setVisibility(View.GONE);
                if (isDestroyed()) return;
                backState();
                if (f == null) then.run(); else problem(f);
            });
        });
    }

    private void tell(String text) {
        main.post(() -> busyText.setText(text));
    }

    private final Runnable hideMessage = () -> message.setVisibility(View.GONE);

    void say(String s) {
        message.setText(s);
        message.setVisibility(View.VISIBLE);
        message.bringToFront();
        main.removeCallbacks(hideMessage);
        main.postDelayed(hideMessage, 3200);
    }

    private void fatal(String s) {
        ui.dialog().setMessage(s).setPositiveButton("Chiudi", null).setOnDismissListener((d) -> finish()).show();
    }

    private void problem(Exception e) {
        android.util.Log.w("DaFarePdf", e);
        String s = e instanceof Engine.Forbidden ? "Chi ha creato questo PDF non permette questa operazione. Serve la password del proprietario."
            : e instanceof SecurityException || e instanceof FileNotFoundException ? "Il file non si può più leggere o scrivere da qui. Prova con \"Salva una copia\"."
                : e.getCause() instanceof OutOfMemoryError ? "Il PDF è troppo grande per la memoria libera del telefono." : "Non ci sono riuscito. Il file originale non è cambiato.";
        ui.dialog().setMessage(s).setPositiveButton("Ho capito", null).show();
    }

    /* ---------- apertura ---------- */

    private void open(String pass) {
        String given = getIntent().getStringExtra("nome");
        worker.execute(() -> {
            try {
                if (source == null) source = new Source(this, uri, given);
                if (pass != null) {
                    File f = Files.temp(this);
                    try {
                        Engine.unlock(this, source.original(), pass, f);
                    } catch (IOException | RuntimeException e) {
                        f.delete();
                        throw e;
                    }
                    source.unlocked(f);
                    password = pass;
                }
                Map<Integer, List<Mark>> had = null;
                Render r = new Render(source.drawable());
                if (lifted) try {
                    had = Notes.all(this, source.original(), password);
                } catch (IOException | RuntimeException e) {
                    r.close();
                    throw e;
                }
                Map<Integer, List<Mark>> old = had;
                main.post(() -> opened(r, old));
            } catch (SecurityException e) {
                // Android la usa sia per i PDF con password sia per i file senza permesso.
                main.post(() -> {
                    if (isDestroyed()) return;
                    if (source == null) fatal("Il file non si può più leggere. Riaprilo da dove si trova."); else askPassword(false);
                });
            } catch (com.tom_roush.pdfbox.pdmodel.encryption.InvalidPasswordException e) {
                main.post(() -> {
                    if (!isDestroyed()) askPassword(true);
                });
            } catch (Exception | OutOfMemoryError e) {
                android.util.Log.w("DaFarePdf", e);
                main.post(() -> {
                    if (!isDestroyed()) fatal("Non riesco ad aprire questo PDF: forse è rovinato.");
                });
            }
        });
    }

    private void askPassword(boolean wrong) {
        EditText in = field("Password", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        AlertDialog d = ui.dialog().setTitle(wrong ? "Password sbagliata, riprova" : "Questo PDF ha una password").setView(wrap(in)).setPositiveButton("Apri", (x, w) -> open(in.getText().toString()))
            .setNegativeButton("Annulla", (x, w) -> finish()).setOnCancelListener((x) -> finish()).create();
        keyboard(d, in);
    }

    /** Le annotazioni che sono già nel file: a pagine già in vista, in un filo a parte, e da lì si possono anche cambiare. */
    private void readMarks() {
        Source s = source;
        String pass = password;
        Thread t = new Thread(() -> {
            try {
                Map<Integer, List<Mark>> had = Notes.all(this, s.original(), pass);
                if (!had.isEmpty()) main.post(() -> gotMarks(s, had));
            } catch (Exception | OutOfMemoryError e) {
                android.util.Log.w("DaFarePdf", e); // non si vedono, ma restano nel file
            }
        });
        t.setPriority(Thread.MIN_PRIORITY);
        t.start();
    }

    private void gotMarks(Source s, Map<Integer, List<Mark>> had) {
        if (isDestroyed() || s != source) return;
        if (working || dragging) { // mentre l'elenco delle pagine è in mano a qualcuno non si cambia
            main.postDelayed(() -> gotMarks(s, had), 200);
            return;
        }
        lifted = true;
        doc.lift(had);
        pages.now = new ArrayList<>(doc.pages);
        pages.notifyItemRangeChanged(0, pages.getItemCount());
        if (isBig()) view.update(render, page());
    }

    private void opened(Render r, Map<Integer, List<Mark>> had) {
        if (isDestroyed()) {
            r.close();
            return;
        }
        if (render != null) render.close();
        render = r;
        doc = new Doc(r.count);
        if (had != null) doc.lift(had);
        if (restore != null) doc.unpack(restore);
        restore = null;
        chosen.clear();
        words.clear();
        newWords = false;
        if (annotate != null) annotate.forget();
        title.setText(Files.stem(source.name));
        ((View) tools.getTag()).setVisibility(View.VISIBLE);
        pages.set(doc.pages);
        refresh();
        reportFullyDrawn();
        if (!lifted) readMarks();
        main.postDelayed(this::news, 800);
    }

    private View news; // l'avviso di un APK nuovo

    private void news() {
        if (isDestroyed() || news != null) return;
        news = Update.bar(this, ui);
        if (news != null) grid.addView(news, 1); else Update.look(this, () -> {
            if (Update.fresh(this) != null) news();
        });
    }

    /* ---------- griglia ---------- */

    private final class Cell extends RecyclerView.ViewHolder {

        final PageCell v;

        Cell(PageCell v) {
            super(v);
            this.v = v;
        }
    }

    private final class Pages extends RecyclerView.Adapter<Cell> {

        List<Doc.Page> now = new ArrayList<>();

        Pages() {
            setHasStableIds(true);
        }

        void set(List<Doc.Page> next) {
            List<Doc.Page> was = now;
            now = new ArrayList<>(next);
            if (was.size() > 1500 || now.size() > 1500) {
                notifyDataSetChanged();
                return;
            }
            androidx.recyclerview.widget.DiffUtil.calculateDiff(new androidx.recyclerview.widget.DiffUtil.Callback() {
                @Override
                public int getOldListSize() {
                    return was.size();
                }

                @Override
                public int getNewListSize() {
                    return now.size();
                }

                @Override
                public boolean areItemsTheSame(int a, int b) {
                    return was.get(a).src == now.get(b).src;
                }

                @Override
                public boolean areContentsTheSame(int a, int b) {
                    return a == b && was.get(a).equals(now.get(b));
                }
            }).dispatchUpdatesTo(this);
        }

        @Override
        public Cell onCreateViewHolder(ViewGroup p, int type) {
            PageCell v = new PageCell(EditActivity.this, ui);
            v.setLayoutParams(new RecyclerView.LayoutParams(-1, -2));
            Cell c = new Cell(v);
            float[] at = new float[2];
            v.setOnTouchListener((x, e) -> {
                if (e.getActionMasked() == MotionEvent.ACTION_DOWN) {
                    at[0] = e.getX();
                    at[1] = e.getY();
                }
                return false;
            });
            v.setOnClickListener((x) -> {
                int i = c.getBindingAdapterPosition();
                if (i < 0 || working) return;
                if (!chosen.isEmpty() || v.onTick(at[0], at[1])) toggle(i); else openPage(i);
            });
            return c;
        }

        @Override
        public void onBindViewHolder(Cell c, int i) {
            Doc.Page p = now.get(i);
            c.v.show(render, p, i, now.size(), chosen.contains(p.src), words.containsKey(p.src), side);
        }

        @Override
        public void onViewRecycled(Cell c) {
            c.v.free();
        }

        @Override
        public int getItemCount() {
            return now.size();
        }

        @Override
        public long getItemId(int i) {
            return now.get(i).src;
        }
    }

    /** Tenendo premuto si trascina una pagina; lasciandola dov'è, la si sceglie. */
    private final class Drag extends ItemTouchHelper.Callback {

        private boolean moved, held;

        @Override
        public int getMovementFlags(RecyclerView r, RecyclerView.ViewHolder h) {
            return makeMovementFlags(ItemTouchHelper.UP | ItemTouchHelper.DOWN | ItemTouchHelper.LEFT | ItemTouchHelper.RIGHT, 0);
        }

        @Override
        public boolean onMove(RecyclerView r, RecyclerView.ViewHolder a, RecyclerView.ViewHolder b) {
            int from = a.getBindingAdapterPosition(), to = b.getBindingAdapterPosition();
            if (from < 0 || to < 0) return false;
            pages.now.add(to, pages.now.remove(from));
            pages.notifyItemMoved(from, to);
            return moved = true;
        }

        @Override
        public void onSwiped(RecyclerView.ViewHolder h, int d) {}

        @Override
        public void onSelectedChanged(RecyclerView.ViewHolder h, int state) {
            super.onSelectedChanged(h, state);
            if (state != ItemTouchHelper.ACTION_STATE_DRAG || h == null) return;
            held = dragging = true;
            moved = false;
            h.itemView.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
            h.itemView.animate().scaleX(1.06f).scaleY(1.06f).setDuration(100).start();
        }

        @Override
        public void clearView(RecyclerView r, RecyclerView.ViewHolder h) {
            super.clearView(r, h);
            // Senza animazione: la interromperebbe a metà l'aggiornamento della griglia.
            h.itemView.animate().cancel();
            h.itemView.setScaleX(1);
            h.itemView.setScaleY(1);
            if (!held) return;
            held = dragging = false;
            if (moved) {
                doc.set(pages.now);
                main.post(() -> {
                    pages.notifyItemRangeChanged(0, pages.getItemCount()); // i numeri
                    refresh();
                });
            } else if (h.getBindingAdapterPosition() >= 0) {
                int i = h.getBindingAdapterPosition();
                main.post(() -> toggle(i));
            }
        }
    }

    private void toggle(int i) {
        if (i >= doc.pages.size()) return;
        int src = doc.pages.get(i).src;
        if (!chosen.remove(src)) chosen.add(src);
        pages.notifyItemChanged(i);
        refresh();
    }

    private void pickAll() {
        if (chosen.isEmpty()) for (Doc.Page p : doc.pages) chosen.add(p.src);
        else chosen.clear();
        pages.notifyItemRangeChanged(0, pages.getItemCount());
        refresh();
    }

    /** Scritte e pulsanti, secondo lo stato. */
    private void refresh() {
        if (doc == null) return;
        int n = doc.pages.size(), k = chosen.size();
        sub.setText(count(n));
        scope.setText(k == 0 ? "Vale per tutte le pagine" : k == 1 ? "1 pagina scelta" : k + " pagine scelte");
        all.setText(k == 0 ? "Tutte" : "Nessuna");
        // Quando non servono lasciano il posto al nome del file.
        undo.setVisibility(doc.canUndo() || doc.canRedo() ? View.VISIBLE : View.GONE);
        enable(undo, doc.canUndo());
        redo.setVisibility(doc.canRedo() ? View.VISIBLE : View.GONE);
        enable(save, dirty());
        backState();
    }

    private static String count(int n) {
        return n == 1 ? "1 pagina" : n + " pagine";
    }

    private boolean dirty() {
        return doc != null && (doc.changed() || newWords);
    }

    private void changed() {
        Set<Integer> left = new HashSet<>();
        for (Doc.Page p : doc.pages) left.add(p.src);
        chosen.retainAll(left);
        pages.set(doc.pages);
        refresh();
    }

    private void step(boolean back) {
        if (working || doc == null || !(back ? doc.canUndo() : doc.canRedo())) return;
        if (back) doc.undo(); else doc.redo();
        changed();
        if (isBig()) {
            at = Math.min(at, doc.pages.size() - 1);
            showPage();
        }
    }

    /* ---------- modifiche ---------- */

    private void turn(Set<Integer> set, int by) {
        doc.turn(set, by);
        changed();
        if (isBig()) showPage();
    }

    private void delete(Set<Integer> set) {
        if (set.isEmpty()) {
            say("Prima scegli le pagine da eliminare: tocca il cerchio.");
            return;
        }
        int n = set.size();
        if (!doc.delete(set)) {
            say("Un PDF deve avere almeno una pagina.");
            return;
        }
        changed();
        say(n == 1 ? "1 pagina eliminata" : n + " pagine eliminate");
        if (isBig()) {
            at = Math.min(at, doc.pages.size() - 1);
            showPage();
        }
    }

    private EditText field(String hint, int type) {
        EditText e = new EditText(ui.menu());
        e.setHint(hint);
        e.setSingleLine();
        e.setInputType(type); // dopo setSingleLine, che altrimenti mostrerebbe la password
        e.setImeOptions(EditorInfo.IME_ACTION_DONE | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        return e;
    }

    View wrap(View v) {
        FrameLayout f = new FrameLayout(this);
        f.setPadding(ui.dp(22), ui.dp(8), ui.dp(22), 0);
        f.addView(v);
        return f;
    }

    /** Mostra il dialogo con la tastiera aperta: il suo tasto Fine vale come quello di conferma. */
    private void keyboard(AlertDialog d, EditText in) {
        d.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        d.show();
        in.setOnEditorActionListener((v, action, key) -> {
            if (key != null && key.getAction() != KeyEvent.ACTION_DOWN) return true;
            d.getButton(AlertDialog.BUTTON_POSITIVE).performClick();
            return true;
        });
    }

    private void askPages() {
        EditText in = field("Per esempio 1-3, 8, 12-", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        List<Integer> on = new ArrayList<>();
        if (!chosen.isEmpty()) for (int i : doc.places(chosen)) on.add(i + 1);
        in.setText(Doc.describe(on));
        in.setSelectAllOnFocus(true);
        AlertDialog d = ui.dialog().setTitle("Quali pagine? (1-" + doc.pages.size() + ")").setView(wrap(in)).setPositiveButton("Scegli", null).setNegativeButton("Annulla", null).create();
        keyboard(d, in);
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener((v) -> {
            SortedSet<Integer> n = Doc.ranges(in.getText().toString(), doc.pages.size());
            if (n == null) {
                in.setError("Scrivi numeri da 1 a " + doc.pages.size() + ", per esempio 1-3, 8");
                return;
            }
            chosen.clear();
            for (int i : n) chosen.add(doc.pages.get(i - 1).src);
            pages.notifyItemRangeChanged(0, pages.getItemCount());
            refresh();
            list.scrollToPosition(n.first() - 1);
            d.dismiss();
        });
    }

    private void askMove() {
        if (chosen.isEmpty()) {
            say("Prima scegli le pagine da spostare. Una sola si può anche trascinare.");
            return;
        }
        EditText in = field("0 = all'inizio", InputType.TYPE_CLASS_NUMBER);
        AlertDialog d = ui.dialog().setTitle("Dopo quale pagina?").setMessage("0 le mette all'inizio, " + doc.pages.size() + " alla fine.").setView(wrap(in)).setPositiveButton("Sposta", null).setNegativeButton("Annulla", null).create();
        keyboard(d, in);
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener((v) -> {
            String s = in.getText().toString();
            int n = s.isEmpty() || s.length() > 6 ? -1 : Integer.parseInt(s);
            if (n < 0 || n > doc.pages.size()) {
                in.setError("Un numero da 0 a " + doc.pages.size());
                return;
            }
            doc.move(chosen, n);
            changed();
            list.scrollToPosition(doc.places(chosen).get(0));
            d.dismiss();
        });
    }

    /* ---------- pagina grande ---------- */

    private boolean isBig() {
        return big != null && big.getVisibility() == View.VISIBLE;
    }

    private Set<Integer> here() {
        return new HashSet<>(Collections.singleton(doc.pages.get(at).src));
    }

    private void openPage(int i) {
        buildBig();
        at = i;
        cutting = false;
        view.cut(null);
        big.setVisibility(View.VISIBLE);
        grid.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        showPage();
    }

    private void showPage() {
        Doc.Page p = doc.pages.get(at);
        bigTitle.setText(cutting ? "Ritaglia" : (annotating ? "" : "Pagina ") + (at + 1) + " di " + doc.pages.size());
        viewTools.setVisibility(cutting || annotating ? View.GONE : View.VISIBLE);
        if (annotate != null) annotate.panel.setVisibility(annotating ? View.VISIBLE : View.GONE);
        for (View v : new View[] { before, after, bigUndo }) v.setVisibility(annotating ? View.VISIBLE : View.GONE);
        enable(before, at > 0);
        enable(after, at < doc.pages.size() - 1);
        enable(bigUndo, doc.canUndo());
        cutTools.setVisibility(cutting ? View.VISIBLE : View.GONE);
        viewPick.setVisibility(cutting || annotating ? View.GONE : View.VISIBLE);
        boolean on = chosen.contains(p.src);
        viewPick.setBackground(ui.touch(on ? ui.accent : ui.line, 24));
        ((ImageView) viewPick).setImageTintList(android.content.res.ColorStateList.valueOf(on ? ui.onAccent : ui.soft));
        viewPick.setContentDescription(on ? "Pagina scelta: tocca per toglierla" : "Scegli questa pagina");
        view.setContentDescription("Pagina " + (at + 1));
        if (view.shows(render, p)) view.update(render, p); else view.show(render, p);
        if (annotating) annotate.page();
        if (!cutting) for (int i : new int[] { at + 1, at - 1 }) if (i >= 0 && i < doc.pages.size()) view.ahead(doc.pages.get(i).src);
        backState();
    }

    /* ---------- annotazioni ---------- */

    private void annotateGrid() {
        List<Integer> l = doc.places(chosen);
        int seen = spans.findFirstCompletelyVisibleItemPosition(), first = l.get(0);
        for (int i : l) if (i >= seen) {
            first = i;
            break;
        }
        openPage(first);
        annotate(true);
    }

    private void annotate(boolean fromGrid) {
        if (annotate == null) {
            annotate = new Annotate(this, ui, view);
            bigFoot.addView(annotate.panel);
        }
        annotating = true;
        annotateFromGrid = fromGrid;
        view.pen(annotate);
        showPage();
    }

    void annotateEnd() {
        annotating = false;
        view.pen(null);
        if (annotateFromGrid) closePage(); else showPage();
    }

    boolean annotating() {
        return annotating && isBig();
    }

    Doc.Page page() {
        return doc.pages.get(at);
    }

    /** Le annotazioni della pagina aperta diventano queste. */
    void note(List<Mark> marks) {
        if (!doc.note(at, marks)) return;
        changed();
        view.update(render, page());
        enable(bigUndo, true);
    }

    private void closePage() {
        big.setVisibility(View.GONE);
        annotating = false;
        view.pen(null);
        grid.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        view.stop();
        pages.notifyItemRangeChanged(0, pages.getItemCount());
        backState();
    }

    /* ---------- ritaglio ---------- */

    private void cutGrid() {
        List<Integer> l = doc.places(chosen);
        GridLayoutManager m = spans;
        int first = l.get(0), seen = m.findFirstCompletelyVisibleItemPosition();
        for (int i : l) if (i >= seen) { // si ritaglia guardando una pagina che si ha già sotto gli occhi
            first = i;
            break;
        }
        at = first;
        cut(new HashSet<>(chosen), true);
    }

    private void cut(Set<Integer> set, boolean fromGrid) {
        buildBig();
        cutting = true;
        cutFromGrid = fromGrid;
        cutSet = set;
        big.setVisibility(View.VISIBLE);
        Doc.Crop c = doc.pages.get(at).crop;
        view.cut(c == null ? new Doc.Crop(.04f, .04f, .96f, .96f) : c);
        cutLabel();
        showPage();
    }

    private void cutLabel() {
        int n = doc.places(cutSet).size();
        cutFor.setText(n == doc.pages.size() ? n == 1 ? "Vale per la pagina" : "Vale per tutte le pagine  ▾" : n == 1 ? "Vale solo per questa pagina  ▾" : "Vale per " + n + " pagine scelte  ▾");
        cutFor.setEnabled(doc.pages.size() > 1);
    }

    private void cutScope(View v) {
        PopupMenu m = new PopupMenu(ui.menu(), v);
        m.getMenu().add(0, 1, 0, "Solo questa pagina (" + (at + 1) + ")");
        if (!chosen.isEmpty()) m.getMenu().add(0, 2, 0, chosen.size() == 1 ? "La pagina scelta" : "Le " + chosen.size() + " pagine scelte");
        m.getMenu().add(0, 3, 0, "Tutte le pagine");
        m.setOnMenuItemClickListener((i) -> {
            cutSet = i.getItemId() == 1 ? here() : i.getItemId() == 2 ? new HashSet<>(chosen) : new HashSet<>();
            cutLabel();
            return true;
        });
        m.show();
    }

    /** Il riquadro più stretto che non taglia niente in nessuna delle pagine. */
    private void margins() {
        List<Integer> src = new ArrayList<>();
        for (int i : doc.places(cutSet)) src.add(doc.pages.get(i).src);
        Doc.Crop[] out = { null };
        work("Guardo i margini…", true, () -> {
            for (int i = 0; i < src.size() && !stop; i++) {
                int s = src.get(i);
                Doc.Crop c = render.wait(() -> {
                    Bitmap b = render.draw(s, 400, null);
                    return b == null ? Doc.Crop.ALL : Render.content(b);
                });
                if (c != null) out[0] = out[0] == null ? c : new Doc.Crop(Math.min(c.l, out[0].l), Math.min(c.t, out[0].t), Math.max(c.r, out[0].r), Math.max(c.b, out[0].b));
                if (src.size() > 20) tell("Guardo i margini: " + (i + 1) + " di " + src.size());
            }
        }, () -> {
            if (stop) return;
            if (out[0] == null || out[0].whole()) say("Non trovo margini da togliere."); else view.cut(out[0]);
        });
    }

    private void cutDone() {
        doc.cut(cutSet, view.cut());
        int n = doc.places(cutSet).size();
        changed();
        cutEnd();
        say(n == 1 ? "Pagina ritagliata" : n + " pagine ritagliate");
    }

    private void cutEnd() {
        cutting = false;
        view.cut(null);
        if (cutFromGrid) closePage(); else showPage();
    }

    /* ---------- OCR ---------- */

    private void ocr(Set<Integer> set) {
        List<Doc.Page> todo = new ArrayList<>();
        for (int i : doc.places(set)) todo.add(doc.pages.get(i));
        StringBuilder out = new StringBuilder();
        Map<Integer, List<Word>> found = new HashMap<>();
        int[] had = { 0 };
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        work(todo.size() == 1 ? "Riconosco il testo…" : "Riconosco il testo di " + todo.size() + " pagine…", true, () -> {
            try (Engine.Texts old = new Engine.Texts(this, source.original(), password); Ocr eye = new Ocr(this)) {
                for (int i = 0; i < todo.size() && !stop; i++) {
                    Doc.Page p = todo.get(i);
                    if (todo.size() > 1) tell("Riconosco il testo: pagina " + (i + 1) + " di " + todo.size());
                    String text = old.of(p.src);
                    // Una pagina che ha già il suo testo è più precisa di qualunque riconoscimento, e non va raddoppiata.
                    if (text.length() >= 40) had[0]++;
                    else {
                        Bitmap b = render.wait(() -> render.draw(p.src, Ocr.SIDE, new int[] { p.rot }));
                        if (b == null) continue;
                        Ocr.Result r = eye.read(b, p.rot, p.crop);
                        b.recycle();
                        text = r.text;
                        if (!r.words.isEmpty()) found.put(p.src, r.words);
                    }
                    if (todo.size() > 1) out.append(out.length() > 0 ? "\n\n" : "").append("Pagina ").append(places(p)).append("\n\n").append(text.isEmpty() ? "(nessun testo)" : text);
                    else out.append(text);
                }
            } finally {
                main.post(() -> getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON));
            }
        }, () -> {
            words.putAll(found);
            if (!found.isEmpty()) newWords = true;
            pages.notifyItemRangeChanged(0, pages.getItemCount());
            refresh();
            if (out.length() == 0) {
                if (!stop) say("Non ho trovato testo.");
                return;
            }
            String note = !found.isEmpty() ? "Salvando, il testo di " + count(found.size()) + " si potrà cercare e copiare anche nel PDF." : "";
            if (had[0] > 0) note += (note.isEmpty() ? "" : " ") + (had[0] == 1 ? "1 pagina aveva già il suo testo." : had[0] + " pagine avevano già il loro testo.");
            showText(out.toString(), note);
        });
    }

    private String places(Doc.Page p) {
        return String.valueOf(doc.pages.indexOf(p) + 1);
    }

    private TextView textNote;

    private void showText(String s, String note) {
        textAll = s;
        if (texts == null) {
            TextView h = ui.label("Testo", 18, ui.ink, true);
            LinearLayout top = ui.row(ui.icon(R.drawable.i_back, "Chiudi il testo", (v) -> back()), Ui.grow(h));
            top.setPadding(ui.dp(4), ui.dp(6), ui.dp(8), ui.dp(6));
            textNote = ui.label("", 15, ui.soft, false);
            textBody = ui.label("", 17, ui.ink, false);
            textBody.setTextIsSelectable(true);
            LinearLayout in = ui.column(ui.gap(textNote, 0, 0, 0, 14), textBody);
            in.setPadding(ui.dp(18), ui.dp(4), ui.dp(18), ui.dp(24));
            ScrollView scroll = new ScrollView(this);
            scroll.addView(in);
            scroll.setLayoutParams(new LinearLayout.LayoutParams(-1, 0, 1));
            LinearLayout foot = ui.row(ui.gap(Ui.grow(ui.button("Condividi", false, (v) -> sendText())), 0, 0, 8, 0), Ui.grow(ui.button("Copia", true, (v) -> copyText())));
            foot.setPadding(ui.dp(12), ui.dp(12), ui.dp(12), ui.dp(12));
            foot.setBackgroundColor(ui.panel);
            texts = ui.column(top, scroll, foot);
            texts.setBackgroundColor(ui.bg);
            texts.setClickable(true);
            root.addView(texts, root.indexOfChild(message), new FrameLayout.LayoutParams(-1, -1));
        }
        textNote.setText(note);
        textNote.setVisibility(note.isEmpty() ? View.GONE : View.VISIBLE);
        textBody.setText(s.length() > 60000 ? s.substring(0, 60000) + "\n\n… Il resto è in Condividi." : s);
        ((View) textBody.getParent().getParent()).scrollTo(0, 0);
        texts.setVisibility(View.VISIBLE);
        backState();
    }

    private void copyText() {
        if (textAll.length() > 200000) {
            say("È troppo lungo per gli appunti: usa Condividi.");
            return;
        }
        ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Testo del PDF", textAll));
        say("Testo copiato");
    }

    private void sendText() {
        File f = Files.ready(this, Files.stem(source.name) + ".txt");
        try (OutputStream o = new FileOutputStream(f)) {
            o.write(textAll.getBytes("UTF-8"));
        } catch (IOException e) {
            problem(e);
            return;
        }
        send(f, "text/plain");
    }

    /* ---------- salvare ---------- */

    private interface Ready {
        void file(File f);
    }

    /** Scrive il PDF in un file a parte e lo ricontrolla; l'originale non si tocca finché non è pronto. */
    private void make(List<Doc.Page> list, String name, boolean breakSignature, Ready then) {
        File f = Files.ready(this, name);
        boolean[] signed = { false };
        boolean had = lifted; // com'è adesso, insieme a list
        work("Preparo il PDF…", false, () -> {
            try {
                Map<Integer, List<Word>> w = new HashMap<>();
                for (Doc.Page p : list) if (words.containsKey(p.src)) w.put(p.src, words.get(p.src));
                Engine.write(this, source.original(), password, list, w, had, breakSignature, f);
                check(f, list.size());
            } catch (Engine.Signed e) {
                signed[0] = true;
            } catch (Exception e) {
                f.delete();
                throw e;
            }
        }, () -> {
            if (!signed[0]) then.file(f);
            else ui.dialog().setTitle("Questo PDF è firmato").setMessage("Modificandolo, la firma digitale non sarà più valida. Conviene tenere anche l'originale.")
                .setPositiveButton("Continua", (d, x) -> make(list, name, true, then)).setNegativeButton("Annulla", null).show();
        });
    }

    private void check(File f, int want) throws IOException {
        android.os.ParcelFileDescriptor p = android.os.ParcelFileDescriptor.open(f, android.os.ParcelFileDescriptor.MODE_READ_ONLY);
        int n;
        if (password != null) try (com.tom_roush.pdfbox.pdmodel.PDDocument d = Engine.load(this, p, password)) {
            n = d.getNumberOfPages();
        } else try (android.graphics.pdf.PdfRenderer r = new android.graphics.pdf.PdfRenderer(p)) {
            n = r.getPageCount();
        }
        if (n != want) throw new IOException("pagine: " + n + " invece di " + want);
    }

    private void save() {
        boolean leave = this.leave;
        this.leave = false;
        if (!dirty() || working) return;
        make(doc.pages, source.name, false, (f) -> {
            if (guest) {
                finishWith(Files.share(this, f));
                return;
            }
            if (checkUriPermission(uri, android.os.Process.myPid(), android.os.Process.myUid(), Intent.FLAG_GRANT_WRITE_URI_PERMISSION) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                pending = f;
                ask("Chi ti ha dato questo file non permette di cambiarlo: scegli dove salvare la copia modificata.");
                return;
            }
            work("Salvo…", false, () -> Files.write(this, f, uri), () -> {
                f.delete();
                if (leave) finish(); else reload();
            });
        });
    }

    private void ask(String why) {
        ui.dialog().setMessage(why).setPositiveButton("Scegli dove", (d, x) -> place(pending, COPY)).setNegativeButton("Annulla", null).show();
    }

    /** Il file su disco ora è quello che si vede: si riparte da lì. */
    private void reload() {
        Source old = source;
        render.close();
        source = null;
        newWords = false;
        lifted = false;
        int from = spans.findFirstVisibleItemPosition();
        worker.execute(old::close);
        doc.markSaved();
        open(password);
        main.post(() -> list.scrollToPosition(Math.max(0, from)));
        say("Salvato");
    }

    private void place(File f, int code) {
        pending = f;
        try {
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/pdf").putExtra(Intent.EXTRA_TITLE, f.getName()), code);
        } catch (ActivityNotFoundException e) {
            send(f, "application/pdf");
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if ((code != COPY && code != EXTRACT) || result != RESULT_OK || data == null || data.getData() == null || pending == null) return;
        File f = pending;
        pending = null;
        work("Salvo…", false, () -> Files.write(this, f, data.getData()), () -> {
            if (code == COPY && doc != null) {
                doc.markSaved();
                newWords = false;
                refresh();
            }
            say(code == COPY ? "Copia salvata" : "Pagine estratte e salvate");
        });
    }

    private void send(File f, String type) {
        Uri u = Files.share(this, f);
        Intent i = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        i.setClipData(ClipData.newUri(getContentResolver(), f.getName(), u));
        startActivity(Intent.createChooser(i, null));
    }

    private void extract() {
        if (chosen.isEmpty()) {
            say("Prima scegli le pagine da estrarre: tocca il cerchio.");
            return;
        }
        List<Integer> n = new ArrayList<>();
        for (int i : doc.places(chosen)) n.add(i + 1);
        String which = Doc.describe(n);
        String name = Files.stem(source.name) + (n.size() == 1 ? " - pagina " : " - pagine ") + (which.length() > 40 ? "scelte" : which) + ".pdf";
        List<Doc.Page> only = doc.only(chosen);
        String[] to = guest ? new String[] { "Aggiungi a Da fare", "Salva sul telefono", "Condividi" } : new String[] { "Salva sul telefono", "Condividi" };
        ui.dialog().setTitle("Estrai " + count(n.size())).setItems(to, (d, i) -> make(only, name, false, (f) -> {
            int what = guest ? i : i + 1;
            if (what == 0) {
                extracted.add(Files.share(this, f));
                say("Estratte. Le trovi in Da fare quando torni.");
                backState();
            } else if (what == 1) place(f, EXTRACT); else send(f, "application/pdf");
        })).setNegativeButton("Annulla", null).show();
    }

    private void menu(View v) {
        if (doc == null || working) return;
        PopupMenu m = new PopupMenu(ui.menu(), v);
        m.getMenu().add(0, 1, 0, guest ? "Salva sul telefono…" : "Salva una copia…");
        m.getMenu().add(0, 2, 0, "Condividi");
        String fresh = Update.fresh(this), mine = Update.mine(this).versionName;
        m.getMenu().add(0, 3, 0, fresh == null ? "Cerca aggiornamenti (hai la " + mine + ")" : "Scarica la versione " + fresh);
        m.setOnMenuItemClickListener((i) -> {
            if (i.getItemId() == 3) {
                if (fresh != null) Update.download(this); else {
                    say("Cerco…");
                    Update.ask(this, (ok) -> {
                        String now = Update.fresh(this);
                        if (!ok) say("Non riesco a controllare. Sei in rete?"); else if (now == null) say("Hai già l'ultima versione, la " + mine + "."); else
                            ui.dialog().setTitle("C'è la versione " + now).setMessage("Si scarica nel browser: poi aprila e installala sopra questa.").setPositiveButton("Scarica APK", (d, x) -> Update.download(this)).setNegativeButton("Non ora", null).show();
                    });
                }
                return true;
            }
            make(doc.pages, source.name, false, (f) -> {
                if (i.getItemId() == 1) place(f, guest ? EXTRACT : COPY); else send(f, "application/pdf");
            });
            return true;
        });
        m.show();
    }

    /** Torna a "Da fare" con il file modificato (o null) e gli estratti. */
    private void finishWith(Uri edited) {
        if (edited == null && extracted.isEmpty()) {
            finish();
            return;
        }
        Intent i = new Intent().addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if (edited != null) i.setDataAndType(edited, "application/pdf");
        if (!extracted.isEmpty()) {
            ClipData c = ClipData.newRawUri("estratti", extracted.get(0));
            for (int k = 1; k < extracted.size(); k++) c.addItem(new ClipData.Item(extracted.get(k)));
            i.setClipData(c);
        }
        setResult(RESULT_OK, i);
        finish();
    }

    /* ---------- indietro ---------- */

    private boolean needsBack() {
        return working || isBig() || (texts != null && texts.getVisibility() == View.VISIBLE) || !chosen.isEmpty() || dirty() || !extracted.isEmpty();
    }

    /** Il gesto "indietro" si intercetta solo quando serve: altrimenti Android mostra l'anteprima di dove si torna. */
    void backState() {
        if (Build.VERSION.SDK_INT < 33) return;
        boolean need = needsBack();
        if (need == backOn) return;
        backOn = need;
        if (backCall == null) backCall = (OnBackInvokedCallback) this::back;
        if (need) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, (OnBackInvokedCallback) backCall);
        else getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback((OnBackInvokedCallback) backCall);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        back(); // prima di Android 13
    }

    private void back() {
        if (working) {
            if (busyStop.getVisibility() == View.VISIBLE) stop = true;
            return;
        }
        if (texts != null && texts.getVisibility() == View.VISIBLE) {
            texts.setVisibility(View.GONE);
            backState();
            return;
        }
        if (isBig()) {
            if (cutting) cutEnd(); else if (!annotating) closePage(); else if (!annotate.back()) annotateEnd();
            return;
        }
        if (!chosen.isEmpty()) {
            pickAll();
            return;
        }
        if (!dirty()) {
            finishWith(null);
            return;
        }
        ui.dialog().setTitle("Salvare le modifiche?").setPositiveButton("Salva", (d, x) -> {
            leave = !guest;
            save();
        }).setNegativeButton("Non salvare", (d, x) -> finishWith(null)).setNeutralButton("Annulla", null).show();
    }

    private boolean leave; // dopo il salvataggio si esce

    @Override
    protected void onSaveInstanceState(Bundle b) {
        super.onSaveInstanceState(b);
        if (doc != null && doc.changed()) {
            String s = doc.pack();
            if (s.length() < 200_000) {
                b.putString("pagine", s);
                b.putBoolean("sciolte", lifted);
            }
        }
        if (!extracted.isEmpty()) b.putParcelableArrayList("estratti", extracted);
        if (pending != null) b.putString("pronto", pending.getPath());
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (render != null && level >= TRIM_MEMORY_BACKGROUND) render.trim();
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        stop = true;
        if (render != null) render.close();
        if (annotate != null) annotate.forget();
        Source s = source;
        worker.execute(() -> {
            if (s != null) s.close();
        });
        worker.shutdown();
    }
}
