package app.dafare.immagini;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.*;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.util.DisplayMetrics;
import android.view.*;
import android.widget.*;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import java.io.*;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * L'editor. Da "Da fare" arriva con startActivityForResult: sta nella sua stessa finestra di attività, e salvando ci riporta
 * con l'immagine modificata. Da solo salva una copia, o sostituisce l'originale se chi l'ha dato lo permette.
 */
public class EditActivity extends Activity implements Stage.Owner {

    static final String FROM_DAFARE = "app.dafare.immagini.MODIFICA";
    private static final int[] COLORS = { 0xffd92d20, 0xffffd60a, 0xff16803c, 0xff2b4bd6, 0xff16202b, 0xffffffff, 0xffe06c00, 0xff8a3ffc, 0xffff7ab8, 0xff8a94a0 };
    private static final String[] COLOR_NAMES = { "Rosso", "Giallo", "Verde", "Blu", "Nero", "Bianco", "Arancione", "Viola", "Rosa", "Grigio" };

    final Handler main = new Handler(Looper.getMainLooper());
    final ExecutorService worker = Executors.newSingleThreadExecutor();
    private Ui ui;
    boolean guest; // aperta da "Da fare"
    private Uri uri;
    ImageDecoder.Source source;
    String name = "Immagine", type = "";
    long weight; // dell'originale, 0 se non si sa
    private boolean animated;

    private final ArrayList<Edit> past = new ArrayList<>();
    private int at;
    Edit now;
    private Edit saved;
    private boolean told; // i dati della foto sono già letti
    private boolean hid; // si è nascosta una zona, e non si è ancora chiesto dei dati

    private Stage stage;
    private TextView title, sub, save, message;
    private ImageView undo, redo;
    private FrameLayout panel;
    private LinearLayout top;
    private final View[] tools = new View[7];
    private SaveBox box;

    // pannelli, creati la prima volta che servono
    private final View[] panels = new View[7];
    private TextView degrees, brushSize, readHint;
    private Dial dial;
    private View pen, rubber, blur, cover, binHide, binText, copyText, noteText;
    private SeekBar brushBar, scaleBar;
    private LinearLayout inks, covers, textColors;
    private final TextView[] parts = new TextView[3];
    private int part;
    private boolean erasing, locked = true, filling;
    private EditText wide, high;
    private ImageView lock;
    private SharedPreferences kept;
    private Edit readFor;
    private boolean reading;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        Intent i = getIntent();
        guest = FROM_DAFARE.equals(i.getAction()) && getCallingActivity() != null;
        uri = Intent.ACTION_SEND.equals(i.getAction()) ? i.getParcelableExtra(Intent.EXTRA_STREAM) : i.getData();
        // Solo contenuti dati da altre app: un percorso potrebbe indicare i file privati di questa.
        boolean good = uri != null && "content".equals(uri.getScheme()) && !"app.dafare.immagini.file".equals(uri.getAuthority());
        if (good) open(b == null ? null : b.getString("stato")); // si decodifica mentre si crea la schermata
        ui = new Ui(this, i.getStringExtra("tema"));
        kept = getSharedPreferences("stile", MODE_PRIVATE);
        build();
        if (i.getStringExtra("nome") != null) title.setText(i.getStringExtra("nome"));
        if (!good) fatal("Non riesco ad aprire questa immagine.");
    }

    /* ---------- apertura ---------- */

    private void open(String state) {
        source = ImageDecoder.createSource(getContentResolver(), uri);
        DisplayMetrics d = getResources().getDisplayMetrics();
        String given = getIntent().getStringExtra("nome");
        worker.execute(() -> {
            int[] size = new int[2];
            String[] kind = { "" };
            boolean[] moves = { false };
            boolean[] shut = { false };
            Bitmap b = null;
            Edit e = null;
            try {
                b = ImageDecoder.decodeBitmap(source, (x, info, s) -> {
                    int w = size[0] = info.getSize().getWidth(), h = size[1] = info.getSize().getHeight();
                    kind[0] = info.getMimeType();
                    moves[0] = info.isAnimated();
                    // Quanto basta per riempire lo schermo, dritta o girata.
                    double k = Math.max(Math.min((double) d.widthPixels / w, (double) d.heightPixels / h), Math.min((double) d.widthPixels / h, (double) d.heightPixels / w));
                    if (k < 1) x.setTargetSize((int) Math.max(1, Math.round(w * k)), (int) Math.max(1, Math.round(h * k)));
                    x.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE); // serve leggerla per sfocare
                    x.setOnPartialImageListener((y) -> true);
                });
                if (state != null) try (DataInputStream in = new DataInputStream(new BufferedInputStream(new FileInputStream(state)))) {
                    e = Edit.read(in);
                    if (e.W != size[0] || e.H != size[1]) e = null;
                } catch (IOException | RuntimeException x) {
                    e = null;
                }
            } catch (Exception | OutOfMemoryError x) {
                shut[0] = x instanceof SecurityException;
                android.util.Log.w("DaFareImmagini", x);
            }
            Bitmap got = b;
            Edit was = e;
            main.post(() -> {
                if (isDestroyed()) return;
                if (got == null) {
                    fatal(shut[0] ? "Non ho il permesso di leggere questa immagine: aprila di nuovo dall'app in cui si trova." : "Non riesco ad aprire questa immagine: il file è rovinato, o il formato non si può modificare.");
                    return;
                }
                type = kind[0] == null ? "" : kind[0];
                animated = moves[0];
                Item.face(this);
                Edit first = Edit.of(size[0], size[1]);
                past.clear();
                past.add(first);
                at = 0;
                saved = now = first;
                message.setVisibility(View.GONE);
                stage.open(got, first);
                if (was != null) {
                    told = true;
                    now = was;
                    commit();
                    stage.show(was, false);
                }
                refresh();
                if (animated) say("È un'immagine animata: si modifica solo il primo fotogramma.");
                main.postDelayed(() -> Update.look(this, this::news), 1500);
                news();
            });
            // Il resto si legge con l'immagine già in vista.
            String n = given != null ? given : Files.nameOf(this, uri);
            long bytes = 0;
            Meta info = Meta.NONE;
            try (android.content.res.AssetFileDescriptor f = getContentResolver().openAssetFileDescriptor(uri, "r")) {
                if (f != null) bytes = Math.max(0, f.getLength());
            } catch (IOException | RuntimeException ignored) {}
            if (was == null && got != null) try (InputStream in = getContentResolver().openInputStream(uri)) {
                info = Meta.read(in);
            } catch (IOException | RuntimeException x) {
                android.util.Log.w("DaFareImmagini", x);
            }
            long w = bytes;
            Meta m = info;
            main.post(() -> {
                name = n;
                title.setText(n);
                weight = w;
                if (was != null || now == null) return;
                told = true;
                saved = saved.info(m);
                for (int k = 0; k < past.size(); k++) past.set(k, k == 0 ? saved : past.get(k).info(m));
                boolean here = now.looks(past.get(at));
                now = here ? past.get(at) : now.info(m);
                if (here) stage.show(now, false);
                refresh();
            });
        });
    }

    private void fatal(String s) {
        ui.dialog().setMessage(s).setPositiveButton("Chiudi", null).setOnDismissListener((d) -> finish()).show();
    }

    private void news() {
        View bar = Update.bar(this, ui);
        if (bar != null && top.getChildCount() == 1) top.addView(bar);
    }

    void say(String s) {
        Toast.makeText(this, s, s.length() > 40 ? Toast.LENGTH_LONG : Toast.LENGTH_SHORT).show();
    }

    /* ---------- schermata ---------- */

    private void build() {
        title = ui.label("", 17, ui.ink, true);
        title.setSingleLine();
        title.setEllipsize(android.text.TextUtils.TruncateAt.MIDDLE);
        sub = ui.label("Apro…", 14, ui.soft, false);
        sub.setSingleLine();
        undo = ui.icon(R.drawable.i_undo, "Annulla", (v) -> step(-1));
        redo = ui.icon(R.drawable.i_redo, "Ripeti", (v) -> step(1));
        save = ui.button("Salva", true, (v) -> save());
        save.setSingleLine();
        LinearLayout row = ui.row(ui.icon(R.drawable.i_back, guest ? "Torna a Da fare" : "Indietro", (v) -> back()), Ui.grow(ui.column(title, sub)), undo, redo, save);
        row.setPadding(ui.dp(4), ui.dp(6), ui.dp(10), ui.dp(6));
        top = ui.column(row);
        stage = new Stage(ui, this);
        message = ui.label("", 16, ui.soft, false);
        FrameLayout mid = new FrameLayout(this);
        mid.addView(stage);
        mid.addView(message, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
        panel = new FrameLayout(this);
        panel.setBackgroundColor(ui.panel);
        int[] icons = { R.drawable.i_crop, R.drawable.i_right, R.drawable.i_mark, R.drawable.i_hide, R.drawable.i_text, R.drawable.i_ocr, R.drawable.i_size };
        String[] names = { "Ritaglia", "Ruota", "Disegna", "Nascondi", "Testo", "OCR", "Misure" };
        LinearLayout bar = ui.row();
        for (int i = 0; i < 7; i++) {
            int k = i;
            bar.addView(tools[i] = ui.tool(icons[i], names[i], (v) -> tool(stage.mode() == k ? Stage.LOOK : k)));
        }
        bar.setPadding(ui.dp(2), ui.dp(4), ui.dp(2), ui.dp(4));
        bar.setBackgroundColor(ui.panel);
        LinearLayout all = ui.column(top);
        all.addView(mid, new LinearLayout.LayoutParams(-1, 0, 1));
        all.addView(panel, new LinearLayout.LayoutParams(-1, -2));
        all.addView(bar, new LinearLayout.LayoutParams(-1, -2));
        setContentView(all);
        ui.window(all);
        refresh();
    }

    private void tool(int k) {
        if (now == null) return;
        int was = stage.mode();
        commit();
        hideKeys();
        panel.removeAllViews();
        stage.mode(k);
        for (int i = 0; i < 7; i++) {
            tools[i].setBackground(ui.touch(i == k ? ui.accent & 0xffffff | 0x33000000 : 0, 12));
            tools[i].setSelected(i == k);
        }
        if (k >= 0) {
            if (panels[k] == null) panels[k] = k == Stage.CROP ? cropPanel() : k == Stage.TURN ? turnPanel() : k == Stage.DRAW ? drawPanel() : k == Stage.HIDE ? hidePanel() : k == Stage.TEXT ? textPanel() : k == Stage.READ ? readPanel() : sizePanel();
            panel.addView(panels[k]);
            if (k == Stage.READ) readNow();
        }
        refresh();
        if (was == Stage.HIDE && k != Stage.HIDE) askData(null);
    }

    private LinearLayout pad(LinearLayout l) {
        l.setPadding(ui.dp(14), ui.dp(8), ui.dp(14), ui.dp(4));
        return l;
    }

    private TextView small(String s, View.OnClickListener on) {
        TextView t = ui.button(s, false, on);
        t.setLayoutParams(new LinearLayout.LayoutParams(-2, -2));
        return t;
    }

    private View cropPanel() {
        return pad(ui.row(Ui.grow(ui.label("Trascina i bordi. Con due dita ingrandisci.", 15, ui.soft, false)), small("Tutta", (v) -> change(now.whole()))));
    }

    private View turnPanel() {
        degrees = small("0°", (v) -> typeDegrees());
        degrees.setContentDescription("Scrivi i gradi");
        dial = new Dial(ui, (v) -> {
            now = now.tilt(v);
            stage.show(now, false);
            refresh();
        }, () -> {
            now = Stage.snap(now);
            stage.show(now, false);
            commit();
        });
        View space = new View(this), space2 = new View(this);
        LinearLayout row = ui.row(ui.icon(R.drawable.i_left, "Ruota a sinistra di 90 gradi", (v) -> change(now.turn(-1))), space, degrees, space2, ui.icon(R.drawable.i_right, "Ruota a destra di 90 gradi", (v) -> change(now.turn(1))));
        space.setLayoutParams(new LinearLayout.LayoutParams(0, 1, 1));
        space2.setLayoutParams(new LinearLayout.LayoutParams(0, 1, 1));
        TextView hint = ui.label("Sposta l'immagine nel riquadro con un dito, ingrandiscila con due.", 14, ui.soft, false);
        hint.setGravity(Gravity.CENTER);
        return pad(ui.column(row, dial, hint));
    }

    private void typeDegrees() {
        EditText in = field(degreesText(), InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL | InputType.TYPE_NUMBER_FLAG_SIGNED);
        in.setKeyListener(android.text.method.DigitsKeyListener.getInstance("0123456789-.,"));
        type("Gradi, in senso orario", in, () -> {
            try {
                double d = Double.parseDouble(in.getText().toString().replace(',', '.'));
                if (Math.abs(d) <= 360) change(Stage.snap(now.angle(d)));
            } catch (NumberFormatException ignored) {}
        });
    }

    private String degreesText() {
        double a = now == null ? 0 : now.angle() % 360;
        a = a > 180 ? a - 360 : a <= -180 ? a + 360 : a;
        return String.format(Locale.ITALY, Math.rint(a * 10) / 10 == Math.rint(a) ? "%.0f" : "%.1f", a + 0.0);
    }

    private EditText field(String s, int kind) {
        EditText in = new EditText(ui.menu());
        in.setInputType(kind);
        in.setTypeface(ui.text);
        in.setText(s);
        in.setSelection(in.length());
        return in;
    }

    private void type(String what, EditText in, Runnable then) {
        FrameLayout f = new FrameLayout(this);
        f.setPadding(ui.dp(20), ui.dp(6), ui.dp(20), 0);
        f.addView(in);
        AlertDialog d = ui.dialog().setTitle(what).setView(f).setPositiveButton("Fatto", (q, w) -> then.run()).setNegativeButton("Annulla", null).create();
        d.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        d.show();
        in.requestFocus();
    }

    /* ---------- pennarello ---------- */

    private double brush(int step) { // da un millesimo a un quinto del lato lungo: ogni passo ingrandisce in proporzione
        return Math.max(1, Math.max(now.W, now.H) * .001 * Math.pow(200, step / 100.0));
    }

    private View drawPanel() {
        pen = ui.icon(R.drawable.i_mark, "Pennarello", (v) -> erase(false));
        rubber = ui.icon(R.drawable.i_erase, "Gomma: cancella i disegni, non la foto", (v) -> erase(true));
        brushSize = ui.label("", 15, ui.ink, true);
        brushSize.setGravity(Gravity.END);
        brushSize.setMinWidth(ui.dp(58));
        brushBar = ui.seek(100, 0, (v) -> {
            kept.edit().putInt(erasing ? "gomma" : "punta", v).apply();
            brush();
            stage.brushing(true);
        }, () -> stage.brushing(false));
        inks = ui.row();
        LinearLayout l = ui.column(ui.row(pen, rubber, Ui.grow(brushBar), brushSize), slide(inks));
        erase(false);
        return pad(l);
    }

    private HorizontalScrollView slide(LinearLayout in) {
        HorizontalScrollView s = new HorizontalScrollView(this);
        s.setHorizontalScrollBarEnabled(false);
        s.addView(in);
        return s;
    }

    private void erase(boolean on) {
        erasing = on;
        brushBar.setProgress(kept.getInt(on ? "gomma" : "punta", on ? 62 : 42));
        pen.setBackground(ui.touch(on ? 0 : ui.line, 14));
        rubber.setBackground(ui.touch(on ? ui.line : 0, 14));
        pen.setSelected(!on);
        rubber.setSelected(on);
        brush();
        inks.setAlpha(on ? .4f : 1);
    }

    private void brush() {
        int c = kept.getInt("colore", COLORS[0]);
        stage.color = erasing ? 0 : c;
        stage.brush = brush(brushBar.getProgress());
        brushSize.setText(Math.round(stage.brush) + " px");
        dots(inks, c, false, (x) -> {
            kept.edit().putInt("colore", x).apply();
            erase(false);
        });
    }

    /** I colori tra cui scegliere, più quello fatto da sé. none: anche "nessuno". */
    private void dots(LinearLayout in, int now, boolean none, java.util.function.IntConsumer on) {
        String key = now + " " + none + " " + kept.getInt("mio", 0);
        if (key.equals(in.getTag())) return;
        in.setTag(key);
        in.removeAllViews();
        if (none) in.addView(new Dot(0, now == 0, "Nessuno", () -> on.accept(0)));
        boolean known = now == 0 && none;
        for (int i = 0; i < COLORS.length; i++) {
            int c = COLORS[i];
            known |= c == now;
            in.addView(new Dot(c, c == now, COLOR_NAMES[i], () -> on.accept(c)));
        }
        int mine = known ? kept.getInt("mio", 0) : now;
        if (mine != 0) in.addView(new Dot(mine, mine == now, "Il tuo colore", () -> on.accept(mine)));
        in.addView(new Dot(1, false, "Altro colore", () -> {
            Picker p = new Picker(ui, now == 0 ? COLORS[0] : now);
            ui.dialog().setTitle("Altro colore").setView(p).setPositiveButton("Usa questo", (d, w) -> {
                kept.edit().putInt("mio", p.color()).apply();
                on.accept(p.color());
            }).setNegativeButton("Annulla", null).show();
        }));
    }

    private final class Dot extends View {

        private final int color; // 0: nessuno, 1: altro
        private final boolean on;
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);

        Dot(int color, boolean on, String what, Runnable run) {
            super(EditActivity.this);
            this.color = color;
            this.on = on;
            setContentDescription(what);
            setSelected(on);
            setLayoutParams(new LinearLayout.LayoutParams(ui.dp(44), ui.dp(48)));
            setOnClickListener((v) -> run.run());
        }

        @Override
        protected void onDraw(Canvas c) {
            float x = getWidth() / 2f, y = getHeight() / 2f, r = ui.dp(13);
            p.setStyle(Paint.Style.FILL);
            if (color == 1) p.setShader(new SweepGradient(x, y, new int[] { 0xffff0000, 0xffffff00, 0xff00ff00, 0xff00ffff, 0xff0000ff, 0xffff00ff, 0xffff0000 }, null)); else p.setColor(color == 0 ? ui.panel : color);
            c.drawCircle(x, y, r, p);
            p.setShader(null);
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(ui.dp(1));
            p.setColor(ui.soft & 0xffffff | 0x80000000);
            c.drawCircle(x, y, r, p);
            if (color == 0) {
                p.setColor(ui.late);
                p.setStrokeWidth(ui.dp(2));
                c.drawLine(x - r * .7f, y + r * .7f, x + r * .7f, y - r * .7f, p);
            }
            if (!on) return;
            p.setColor(ui.accent);
            p.setStrokeWidth(ui.dp(2.5f));
            c.drawCircle(x, y, ui.dp(18), p);
        }
    }

    /* ---------- zone nascoste ---------- */

    private View hidePanel() {
        blur = small("Sfoca", (v) -> veil(Item.BLUR));
        cover = small("Copri", (v) -> veil(Item.COVER));
        binHide = ui.icon(R.drawable.i_trash, "Togli questa zona", (v) -> drop());
        covers = ui.row();
        TextView hint = ui.label("Trascina sulla zona da nascondere. Per numeri e testi Copri è più sicuro.", 14, ui.soft, false);
        LinearLayout l = ui.column(ui.row(blur, ui.gap(cover, 8, 0, 8, 0), Ui.grow(slide(covers)), binHide), ui.gap(hint, 0, 6, 0, 4));
        stage.model = new Item(kept.getInt("velo", Item.BLUR), kept.getInt("copri", 0xff16202b), 0, 0, 0, 0, 1, 1, 0, 0, "");
        return pad(l);
    }

    private void veil(int kind) {
        kept.edit().putInt("velo", kind).apply();
        stage.model = stage.model.kind(kind);
        if (stage.picked >= 0) change(now.put(stage.picked, now.items[stage.picked].kind(kind)));
        refresh();
    }

    private void drop() {
        int i = stage.picked;
        if (i < 0) return;
        stage.pick(-1);
        change(now.put(i, null));
    }

    /* ---------- casella di testo ---------- */

    private View textPanel() {
        LinearLayout first = ui.row();
        String[] names = { "Testo", "Bordo", "Riempimento" };
        for (int i = 0; i < 3; i++) {
            int k = i;
            parts[i] = ui.label(names[i], 14, ui.ink, true);
            parts[i].setGravity(Gravity.CENTER);
            parts[i].setPadding(ui.dp(9), 0, ui.dp(9), 0);
            parts[i].setMinimumHeight(ui.dp(40));
            parts[i].setOnClickListener((v) -> {
                part = k;
                refresh();
            });
            first.addView(parts[i]);
        }
        View gap = new View(this);
        first.addView(gap, new LinearLayout.LayoutParams(0, 1, 1));
        for (int by : new int[] { -1, 1 }) {
            TextView t = ui.label(by < 0 ? "A−" : "A+", by < 0 ? 15 : 18, ui.ink, true);
            t.setGravity(Gravity.CENTER);
            t.setContentDescription(by < 0 ? "Testo più piccolo" : "Testo più grande");
            t.setBackground(ui.touch(0, 20));
            t.setOnClickListener((v) -> body(by));
            first.addView(t, new LinearLayout.LayoutParams(ui.dp(40), ui.dp(44)));
        }
        binText = ui.icon(R.drawable.i_trash, "Togli questa casella", (v) -> drop());
        first.addView(binText);
        textColors = ui.row();
        return pad(ui.column(first, slide(textColors), ui.label("Tocca l'immagine dove vuoi scrivere. Tocca due volte una casella per cambiarne il testo.", 14, ui.soft, false)));
    }

    private int style(int k) {
        return kept.getInt("testo" + k, k == 0 ? 0xff16202b : k == 1 ? 0xff2b4bd6 : 0xffffffff);
    }

    private double body() {
        return Math.max(4, Math.min(now.w, now.h) * kept.getFloat("corpo", .05f));
    }

    private void body(int by) {
        float f = Math.max(.012f, Math.min(.5f, kept.getFloat("corpo", .05f) * (by > 0 ? 1.15f : 1 / 1.15f)));
        kept.edit().putFloat("corpo", f).apply();
        if (stage.picked < 0) return;
        Item i = now.items[stage.picked];
        double s = Math.max(2, i.size * (by > 0 ? 1.15 : 1 / 1.15));
        kept.edit().putFloat("corpo", (float) Math.max(.012, Math.min(.5, s / Math.min(now.w, now.h)))).apply();
        change(now.put(stage.picked, i.written(i.text, s)));
    }

    private void tint(int c) {
        kept.edit().putInt("testo" + part, c).apply();
        if (stage.picked >= 0) {
            Item i = now.items[stage.picked];
            change(now.put(stage.picked, i.colors(part == 0 ? c : i.color, part == 1 ? c : i.border, part == 2 ? c : i.fill)));
        }
        refresh();
    }

    @Override
    public void write(int which, double x, double y) {
        Item was = which < 0 ? null : now.items[which];
        EditText in = field(was == null ? "" : was.text, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        in.setMinLines(2);
        in.setMaxLines(7);
        in.setGravity(Gravity.TOP);
        in.setHint("Scrivi qui");
        type(was == null ? "Casella di testo" : "Cambia il testo", in, () -> {
            String s = in.getText().toString().replace("\r", "").replaceAll("\\s+$", "");
            if (was != null) {
                if (which != stage.picked || now.items[which] != was) return;
                if (s.isEmpty()) drop(); else if (!s.equals(was.text)) change(now.put(which, was.written(s, was.size)));
                return;
            }
            if (s.isEmpty()) return;
            double size = body(), a = Math.toRadians(-now.angle());
            Item n = new Item(Item.TEXT, style(0), style(1), style(2), x, y, size * 2, size * 1.7, -now.angle(), size, s);
            double wide = Math.min(n.natural(), now.w * .9), high = size * 1.7;
            // Dove si è toccato, ma tutta dentro l'immagine se ci sta.
            Matrix m = now.matrix(), back = new Matrix();
            m.invert(back);
            float[] p = { (float) x, (float) y };
            m.mapPoints(p);
            n = n.at(x, y, wide, high).snug();
            double ow = n.w * now.sx, oh = n.h * now.sy;
            p[0] = (float) Math.max(0, Math.min(p[0], now.outW() - ow));
            p[1] = (float) Math.max(0, Math.min(p[1] - size * now.sy / 2, now.outH() - oh));
            p[0] += ow / 2;
            p[1] += oh / 2;
            back.mapPoints(p);
            change(now.put(-1, n.at(p[0], p[1], n.w, n.h)));
            stage.pick(now.items.length - 1);
        });
    }

    /* ---------- OCR ---------- */

    private View readPanel() {
        readHint = ui.label("", 15, ui.soft, false);
        copyText = small("Copia", (v) -> {
            String s = chosenText();
            if (s.isEmpty()) return;
            getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Testo", s));
            if (Build.VERSION.SDK_INT < 33) say("Copiato"); // dopo lo dice Android
        });
        noteText = small("Nella descrizione", (v) -> describe(chosenText()));
        LinearLayout l = ui.column(readHint, ui.gap(ui.row(small("Tutto", (v) -> {
            if (stage.words == null || stage.words.isEmpty()) return;
            stage.wordA = 0;
            stage.wordB = stage.words.size() - 1;
            stage.invalidate();
            chosen();
        }), ui.gap(copyText, 8, 0, 8, 0), noteText), 0, 8, 0, 4));
        return pad(l);
    }

    private String chosenText() {
        if (stage.words == null || stage.wordA < 0) return "";
        return Ocr.text(stage.words, Math.min(stage.wordA, stage.wordB), Math.max(stage.wordA, stage.wordB));
    }

    /** Legge quello che si vede: le zone nascoste restano nascoste anche qui. */
    private void readNow() {
        if (reading || readFor != null && readFor.looks(now)) return;
        stage.words = null;
        reading = true;
        Edit e = now;
        refresh();
        worker.execute(() -> {
            List<Ocr.Word> got = null;
            try {
                double s = Math.min(1, Ocr.SIDE / Math.max(e.w * e.sx, e.h * e.sy));
                Edit small = e.scale(e.sx * s, e.sy * s);
                Matrix back = new Matrix();
                small.matrix().invert(back);
                got = read(Out.render(source, small), back);
            } catch (Exception | OutOfMemoryError x) {
                android.util.Log.w("DaFareImmagini", x);
            }
            List<Ocr.Word> l = got;
            main.post(() -> {
                reading = false;
                if (isDestroyed()) return;
                readFor = l == null ? null : e;
                stage.words = l;
                stage.wordA = stage.wordB = -1;
                stage.invalidate();
                if (stage.mode() == Stage.READ && l != null && !e.looks(now)) readNow();
                refresh();
                if (l == null && stage.mode() == Stage.READ) readHint.setText("Non riesco a leggere il testo.");
            });
        });
    }

    /** Nel filo di lavoro. */
    List<Ocr.Word> read(Bitmap b, Matrix back) throws Exception {
        double s = (double) Ocr.SIDE / Math.max(b.getWidth(), b.getHeight());
        if (s < 1) {
            Bitmap small = Bitmap.createScaledBitmap(b, (int) Math.max(1, b.getWidth() * s), (int) Math.max(1, b.getHeight() * s), true);
            back.preScale((float) b.getWidth() / small.getWidth(), (float) b.getHeight() / small.getHeight());
            b = small;
        }
        if (b.getWidth() < 32 || b.getHeight() < 32) return new ArrayList<>(); // ML Kit non ne accetta di più piccole
        return Ocr.read(this, b, back);
    }

    private void describe(String s) {
        if (s.isEmpty()) return;
        String had = now.info.description;
        if (had.isEmpty()) {
            put(s);
            return;
        }
        ui.dialog().setTitle("C'è già una descrizione").setMessage(had.length() > 300 ? had.substring(0, 300) + "…" : had).setPositiveButton("Aggiungi sotto", (d, w) -> put(had + "\n\n" + s)).setNeutralButton("Sostituisci", (d, w) -> put(s)).setNegativeButton("Annulla", null).show();
    }

    private void put(String s) {
        change(now.info(now.info.describe(Meta.cut(s, 30_000))));
        say("Messo nella descrizione della foto. Resta nel file quando salvi.");
    }

    /* ---------- dati della foto ---------- */

    /** Le voci presenti, in breve. */
    String contents() {
        List<String> l = new ArrayList<>();
        if (now.info.description.length() > 0) l.add("descrizione");
        for (int i = 0; i < Meta.NAMES.length; i++) if (now.info.says(i) != null) l.add(Meta.NAMES[i].toLowerCase(Locale.ITALY));
        return String.join(", ", l);
    }

    void metadata(Runnable then) {
        LinearLayout rows = ui.column();
        EditText text = field(now.info.description, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        text.setHint("Nessuna descrizione");
        text.setMaxLines(6);
        Meta[] m = { now.info };
        TextView all = ui.button("Togli tutti", false, null);
        Runnable[] draw = { null };
        draw[0] = () -> {
            rows.removeAllViews();
            for (int i = 0; i < Meta.NAMES.length; i++) {
                int k = i;
                String s = m[0].says(i);
                if (s == null) continue;
                TextView what = ui.label(s, 15, ui.soft, false);
                what.setMaxLines(3);
                what.setEllipsize(android.text.TextUtils.TruncateAt.END);
                LinearLayout r = ui.row(Ui.grow(ui.column(ui.label(Meta.NAMES[i], 16, ui.ink, true), what)), ui.icon(R.drawable.i_trash, "Togli " + Meta.NAMES[i].toLowerCase(Locale.ITALY), (v) -> {
                    m[0] = m[0].without(k);
                    draw[0].run();
                }));
                r.setMinimumHeight(ui.dp(56));
                rows.addView(r);
            }
            if (rows.getChildCount() == 0) rows.addView(ui.gap(ui.label("Non c'è altro.", 15, ui.soft, false), 0, 10, 0, 10));
        };
        draw[0].run();
        all.setOnClickListener((v) -> {
            m[0] = Meta.NONE;
            text.setText("");
            draw[0].run();
        });
        LinearLayout in = ui.column(ui.label("Descrizione", 16, ui.ink, true), text, ui.gap(rows, 0, 8, 0, 0), ui.gap(all, 0, 10, 0, 0),
            ui.gap(ui.label("Miniature e dati nascosti del produttore si tolgono sempre, perché possono mostrare la foto di prima.", 14, ui.soft, false), 0, 12, 0, 0));
        in.setPadding(ui.dp(22), ui.dp(8), ui.dp(22), ui.dp(8));
        ScrollView s = new ScrollView(this);
        s.addView(in);
        ui.dialog().setTitle("Dati della foto").setView(s).setPositiveButton("Fatto", (d, w) -> {
            Meta n = m[0].describe(Meta.cut(text.getText().toString().trim(), 30_000));
            if (n != now.info) change(now.info(n));
            if (then != null) then.run();
        }).setNegativeButton("Annulla", null).show();
    }

    /** Dopo aver nascosto una zona: anche i dati possono dire quello che non si vuole far sapere. */
    private boolean askData(Runnable then) {
        if (!hid) return false;
        boolean any = false;
        for (Item i : now.items) any |= i.hides();
        hid = false;
        if (!any || now.info.empty()) return false;
        ui.dialog().setTitle("Rivedere i dati della foto?")
            .setMessage("Hai nascosto una zona, ma nel file ci sono anche: " + contents() + "." + (now.info.description.isEmpty() ? "" : "\n\nControlla la descrizione: può contenere il testo che hai nascosto."))
            .setPositiveButton("Rivedi", (d, w) -> metadata(then)).setNeutralButton("Togli tutti", (d, w) -> {
                change(now.info(Meta.NONE));
                if (then != null) then.run();
            }).setNegativeButton("Lascia così", (d, w) -> {
                if (then != null) then.run();
            }).show();
        return true;
    }

    /* ---------- misure ---------- */

    private View sizePanel() {
        int kind = InputType.TYPE_CLASS_NUMBER;
        wide = field("", kind);
        high = field("", kind);
        for (EditText t : new EditText[] { wide, high }) {
            t.setTextSize(20);
            t.setTextColor(ui.ink);
            t.setGravity(Gravity.CENTER);
            t.setSelectAllOnFocus(true);
            t.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
            t.setContentDescription(t == wide ? "Larghezza in pixel" : "Altezza in pixel");
            t.addTextChangedListener(new TextWatcher() {
                @Override
                public void beforeTextChanged(CharSequence s, int a, int b, int c) {}

                @Override
                public void onTextChanged(CharSequence s, int a, int b, int c) {}

                @Override
                public void afterTextChanged(Editable s) {
                    if (!filling) typed(t == wide);
                }
            });
            t.setOnEditorActionListener((v, a, k) -> {
                commit();
                hideKeys();
                return true;
            });
        }
        lock = ui.icon(R.drawable.i_lock, "Mantieni le proporzioni", (v) -> {
            locked = !locked;
            refresh();
        });
        scaleBar = ui.seek(99, 99, (v) -> {
            double s = (v + 1) / 100.0;
            now = now.scale(s, s);
            stage.show(now, false);
            refresh();
        }, this::commit);
        LinearLayout row = ui.row(Ui.grow(wide), lock, Ui.grow(high), ui.gap(ui.label("px", 16, ui.soft, false), 4, 0, 0, 0), ui.gap(small("Originali", (v) -> {
            hideKeys();
            change(now.scale(1, 1));
        }), 10, 0, 0, 0));
        ((LinearLayout.LayoutParams) row.getChildAt(3).getLayoutParams()).width = -2;
        return pad(ui.column(row, scaleBar));
    }

    private void typed(boolean w) {
        int n;
        try {
            n = Integer.parseInt((w ? wide : high).getText().toString());
        } catch (NumberFormatException x) {
            return;
        }
        if (n < 1) return;
        double s = n / (w ? now.w : now.h), ratio = now.sy / now.sx;
        Edit e = w ? now.scale(s, locked ? s * ratio : now.sy) : now.scale(locked ? s / ratio : now.sx, s);
        if (e.w * e.sx > 16384 || e.h * e.sy > 16384 || e.w * e.sx * e.h * e.sy > 1e8) {
            say("È troppo grande: al massimo 16384 pixel per lato e 100 megapixel.");
            return;
        }
        now = e;
        stage.show(now, false);
        filling = true;
        if (w) high.setText(String.valueOf(now.outH())); else wide.setText(String.valueOf(now.outW()));
        filling = false;
        refresh();
    }

    private void hideKeys() {
        View f = getCurrentFocus();
        if (f == null) return;
        getSystemService(android.view.inputmethod.InputMethodManager.class).hideSoftInputFromWindow(f.getWindowToken(), 0);
        f.clearFocus();
    }

    /* ---------- storia ---------- */

    @Override
    public void live(Edit e) {
        now = e.info(now.info); // la schermata non li conosce: possono arrivare a gesto cominciato
        refresh();
    }

    @Override
    public void done(Edit e) {
        if (e.items.length > now.items.length && e.items[e.items.length - 1].hides()) hid = true;
        now = e.info == now.info ? e : e.info(now.info);
        commit();
    }

    @Override
    public void chosen() {
        refresh();
    }

    /** L'anteprima più definita, una volta sola e quando serve. */
    @Override
    public void blurry() {
        Edit e = now;
        worker.execute(() -> {
            try {
                double k = Math.min(1, Math.min(Math.sqrt(2e7 / ((double) e.W * e.H)), 8192.0 / Math.max(e.W, e.H)));
                Bitmap b = ImageDecoder.decodeBitmap(source, (x, info, s) -> {
                    if (k < 1) x.setTargetSize((int) Math.max(1, e.W * k), (int) Math.max(1, e.H * k));
                    x.setOnPartialImageListener((y) -> true);
                });
                main.post(() -> {
                    if (!isDestroyed() && now != null && now.W == e.W && now.H == e.H) stage.sharpen(b);
                });
            } catch (Exception | OutOfMemoryError x) {
                android.util.Log.w("DaFareImmagini", x); // resta l'anteprima
            }
        });
    }

    private void change(Edit e) {
        now = e;
        stage.show(e, true);
        commit();
    }

    /** Quello che si vede diventa un passo da annullare. */
    private void commit() {
        if (now == null) return;
        if (!now.same(past.get(at))) {
            while (past.size() > at + 1) past.remove(past.size() - 1);
            past.add(now);
            if (past.size() > 300) past.remove(0);
            at = past.size() - 1;
        }
        refresh();
    }

    private void step(int by) {
        if (now == null) return;
        commit();
        int to = at + by;
        if (to < 0 || to >= past.size()) return;
        at = to;
        now = past.get(at);
        stage.pick(-1);
        stage.show(now, true);
        refresh();
        if (stage.mode() == Stage.READ) readNow();
    }

    private boolean dirty() {
        return now != null && !now.same(saved);
    }

    private void enable(View v, boolean on) {
        v.setEnabled(on);
        v.setAlpha(on ? 1 : .35f);
    }

    private void refresh() {
        boolean open = now != null;
        enable(undo, open && (at > 0 || !now.same(past.get(at))));
        enable(redo, open && at < past.size() - 1);
        enable(save, open && told);
        backState();
        if (!open) return;
        sub.setText(now.outW() + " × " + now.outH() + " px");
        int k = stage.mode();
        if (k == Stage.TURN) {
            degrees.setText(degreesText() + "°");
            dial.set(now.fine);
        } else if (k == Stage.HIDE) {
            Item i = stage.picked >= 0 ? now.items[stage.picked] : stage.model;
            for (View v : new View[] { blur, cover }) {
                boolean on = (v == cover) == (i.kind == Item.COVER);
                v.setBackground(ui.touch(on ? ui.accent : ui.line, 14));
                ((TextView) v).setTextColor(on ? ui.onAccent : ui.ink);
                v.setSelected(on);
            }
            covers.setVisibility(i.kind == Item.COVER ? View.VISIBLE : View.INVISIBLE);
            dots(covers, i.color, false, (c) -> {
                kept.edit().putInt("copri", c).apply();
                stage.model = stage.model.colors(c, 0, 0);
                if (stage.picked >= 0) change(now.put(stage.picked, now.items[stage.picked].colors(c, 0, 0)));
                refresh();
            });
            binHide.setVisibility(stage.picked >= 0 ? View.VISIBLE : View.INVISIBLE);
        } else if (k == Stage.TEXT) {
            Item i = stage.picked >= 0 ? now.items[stage.picked] : null;
            for (int n = 0; n < 3; n++) {
                parts[n].setBackground(ui.touch(part == n ? ui.line : 0, 12));
                parts[n].setSelected(part == n);
            }
            dots(textColors, i == null ? style(part) : part == 0 ? i.color : part == 1 ? i.border : i.fill, part > 0, this::tint);
            binText.setVisibility(i != null ? View.VISIBLE : View.INVISIBLE);
        } else if (k == Stage.READ) {
            boolean any = stage.words != null && !stage.words.isEmpty(), some = stage.wordA >= 0;
            readHint.setText(stage.words == null ? "Leggo il testo…" : !any ? "Non ho trovato testo." : some ? "Scelto: " + chosenText().replace('\n', ' ') : "Passa il dito sulle parole, o toccane una.");
            readHint.setMaxLines(2);
            readHint.setEllipsize(android.text.TextUtils.TruncateAt.END);
            enable(copyText, some);
            enable(noteText, some);
        } else if (k == Stage.SIZE) {
            filling = true;
            if (!wide.hasFocus()) wide.setText(String.valueOf(now.outW()));
            if (!high.hasFocus()) high.setText(String.valueOf(now.outH()));
            filling = false;
            lock.setImageResource(locked ? R.drawable.i_lock : R.drawable.i_unlock);
            lock.setImageTintList(ColorStateList.valueOf(locked ? ui.accent : ui.soft));
            lock.setSelected(locked);
            scaleBar.setProgress((int) Math.max(0, Math.min(99, Math.round(now.sx * 100) - 1)));
        }
    }

    /* ---------- salvare ---------- */

    private void save() {
        if (now == null || box != null) return;
        commit();
        hideKeys();
        if (!askData(this::openBox)) openBox();
    }

    private void openBox() {
        if (box == null && !isDestroyed()) box = new SaveBox(this, ui, () -> {
            box = null;
            leave = false;
        });
    }

    boolean replaceable(String as) {
        return !guest && !animated && as.equals(type) && checkUriPermission(uri, android.os.Process.myPid(), android.os.Process.myUid(), Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    /** Torna a "Da fare" con il file pronto. */
    void give(File f, String as) {
        setResult(RESULT_OK, new Intent().setDataAndType(Files.share(this, f), as).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        box.dismiss();
        finish();
    }

    void send(File f, String as) {
        Uri u = Files.share(this, f);
        Intent i = new Intent(Intent.ACTION_SEND).setType(as).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        i.setClipData(ClipData.newUri(getContentResolver(), f.getName(), u));
        startActivity(Intent.createChooser(i, null));
    }

    private interface Work {
        void run() throws IOException;
    }

    private void deliver(Work w, String said, Runnable then) {
        boolean out = leave;
        Edit e = now;
        box.dismiss();
        worker.execute(() -> {
            boolean ok = false;
            try {
                w.run();
                ok = true;
            } catch (IOException | RuntimeException x) {
                android.util.Log.w("DaFareImmagini", x);
            }
            boolean good = ok;
            main.post(() -> {
                if (isDestroyed()) return;
                say(good ? said : "Non sono riuscito a salvare. Prova con una copia, o con Condividi.");
                if (!good) return;
                saved = e;
                if (out) finish(); else if (then != null) then.run();
                refresh();
            });
        });
    }

    void copy(File f, String as) {
        boolean pdf = as.equals(SaveBox.PDF);
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, pdf ? f.getName() : Files.named(Files.stem(name) + " (modificata)", as));
        v.put(MediaStore.MediaColumns.MIME_TYPE, as);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, pdf ? "Documents/Da fare" : "Pictures/Da fare");
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        deliver(() -> {
            ContentResolver r = getContentResolver();
            Uri to = r.insert(pdf ? MediaStore.Files.getContentUri("external") : MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
            if (to == null) throw new IOException("insert");
            try {
                Files.write(this, f, to);
            } catch (IOException | RuntimeException x) {
                r.delete(to, null, null);
                throw x;
            }
            ContentValues end = new ContentValues();
            end.put(MediaStore.MediaColumns.IS_PENDING, 0);
            r.update(to, end, null, null);
        }, pdf ? "PDF salvato in Documenti, cartella Da fare" : "Copia salvata in Immagini, cartella Da fare", null);
    }

    /** L'originale ora è quello che si vede: si riparte da lì. */
    void replace(File f) {
        deliver(() -> Files.write(this, f, uri), "Originale sostituito", () -> {
            tool(Stage.LOOK);
            now = null;
            told = false;
            readFor = null;
            open(null);
        });
    }

    /* ---------- indietro ---------- */

    private boolean leave, backOn;
    private Object backCall;

    /** Il gesto "indietro" si intercetta solo quando serve: altrimenti Android mostra l'anteprima di dove si torna. */
    private void backState() {
        if (Build.VERSION.SDK_INT < 33) return;
        boolean need = dirty() || stage != null && stage.mode() != Stage.LOOK;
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
        if (stage.picked >= 0) {
            stage.pick(-1);
            return;
        }
        if (stage.mode() != Stage.LOOK) {
            tool(Stage.LOOK);
            return;
        }
        if (!dirty()) {
            finish();
            return;
        }
        ui.dialog().setTitle("Salvare le modifiche?").setPositiveButton("Salva", (d, x) -> {
            save();
            leave = true;
        }).setNegativeButton("Non salvare", (d, x) -> finish()).setNeutralButton("Annulla", null).show();
    }

    @Override
    protected void onSaveInstanceState(Bundle b) {
        super.onSaveInstanceState(b);
        if (!dirty()) return;
        File f = Files.temp(this);
        try (DataOutputStream o = new DataOutputStream(new BufferedOutputStream(new FileOutputStream(f)))) {
            now.write(o);
            b.putString("stato", f.getPath());
        } catch (IOException ignored) {}
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (box != null) box.dismiss();
        worker.shutdown();
    }
}
