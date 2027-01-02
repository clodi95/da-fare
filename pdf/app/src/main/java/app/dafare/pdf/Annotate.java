package app.dafare.pdf;

import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.*;
import android.text.InputType;
import android.view.*;
import android.widget.*;
import java.util.*;

/** Annotare la pagina aperta: barra degli strumenti e gesti. Si crea la prima volta che serve. */
final class Annotate implements PageView.Pen {

    private static final int[] BRIGHT = { 0xffffe34d, 0xffa6f08c, 0xff8fdcff, 0xffffb0d6, 0xffffc56b, 0xffd6b8ff };
    private static final int[] DEEP = { 0xffd92d20, 0xff2b4bd6, 0xff16803c, 0xff16202b, 0xffe06c00, 0xff8a3ffc, 0xff8a94a0, 0xffffffff };
    private static final int[] LIGHT = { 0xffffffff, 0xfffff3b0, 0xffd9f7cd, 0xffd3efff, 0xffffdcec, 0xffffe2b8, 0xffe9dcff, 0xffe3e7ec, 0xff16202b, 0xffd92d20, 0xff2b4bd6 };
    private static final String[] BRIGHT_NAMES = { "Giallo", "Verde", "Azzurro", "Rosa", "Arancione", "Viola" }, DEEP_NAMES = { "Rosso", "Blu", "Verde", "Nero", "Arancione", "Viola", "Grigio", "Bianco" },
        LIGHT_NAMES = { "Bianco", "Giallo", "Verde", "Azzurro", "Rosa", "Arancione", "Viola", "Grigio", "Nero", "Rosso", "Blu" };
    private static final String[] TOOLS = { "Evidenzia", "Sottolinea", "Barra", "Testo" }, CHOSEN = { "Evidenziazione", "Sottolineatura", "Barratura" };
    private static final int INK = 0, EDGE = 1, GROUND = 2; // cosa si colora nella casella
    private static final float FREE = 14; // altezza di una riga segnata dove non c'è testo, in punti

    private final EditActivity a;
    private final Ui ui;
    private final PageView view;
    private final SharedPreferences kept;
    final LinearLayout panel;
    private final TextView hint;
    private final View bin;
    private final LinearLayout parts, dots;
    private final TextView[] part = new TextView[3];
    private final View[] tools = new View[4];

    private int tool, ground = INK;
    private Mark chosen;
    private Notes.Look look; // solo nel filo di lavoro
    private final Map<Integer, List<Word>> words = new HashMap<>();
    private final Set<Integer> asked = new HashSet<>();
    private int turn; // cambia quando il file non è più lo stesso: le risposte in ritardo non contano

    // il gesto in corso
    private boolean grabbed, moving, waiting;
    private int grip = -1; // 0-3: angolo della casella, 4: tutta
    private float x0, y0, x1, y1;
    private RectF from;
    private Mark live;

    Annotate(EditActivity a, Ui ui, PageView view) {
        this.a = a;
        this.ui = ui;
        this.view = view;
        kept = a.getSharedPreferences("stile", Context.MODE_PRIVATE);
        tool = kept.getInt("strumento", Mark.HIGH);
        Mark.face(a);
        hint = ui.label("", 14, ui.soft, false);
        hint.setMaxLines(2);
        hint.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        parts = ui.row();
        String[] names = { "Testo", "Bordo", "Riempimento" };
        for (int i = 0; i < 3; i++) {
            int k = i;
            part[i] = ui.label(names[i], 14, ui.ink, true);
            part[i].setGravity(Gravity.CENTER);
            part[i].setPadding(ui.dp(9), 0, ui.dp(9), 0);
            part[i].setMinimumHeight(ui.dp(40));
            part[i].setOnClickListener((v) -> {
                ground = k;
                refresh();
            });
            parts.addView(part[i]);
        }
        View gap = new View(a);
        parts.addView(gap, new LinearLayout.LayoutParams(0, 1, 1));
        for (int by : new int[] { -1, 1 }) {
            TextView t = ui.label(by < 0 ? "A−" : "A+", by < 0 ? 15 : 18, ui.ink, true);
            t.setGravity(Gravity.CENTER);
            t.setContentDescription(by < 0 ? "Testo più piccolo" : "Testo più grande");
            t.setBackground(ui.touch(0, 20));
            t.setOnClickListener((v) -> resize(by));
            parts.addView(t, new LinearLayout.LayoutParams(ui.dp(40), ui.dp(44)));
        }
        bin = ui.icon(R.drawable.i_trash, "Togli questa annotazione", (v) -> drop());
        LinearLayout first = ui.row(Ui.grow(hint), Ui.grow(parts), bin);
        first.setPadding(ui.dp(12), 0, ui.dp(4), 0);
        first.setMinimumHeight(ui.dp(48));
        dots = ui.row();
        HorizontalScrollView slide = new HorizontalScrollView(a);
        slide.setHorizontalScrollBarEnabled(false);
        slide.setPadding(ui.dp(8), 0, ui.dp(8), 0);
        slide.setClipToPadding(false);
        slide.addView(dots);
        int[] icons = { R.drawable.i_high, R.drawable.i_under, R.drawable.i_strike, R.drawable.i_text };
        LinearLayout row = ui.row();
        for (int i = 0; i < 4; i++) {
            int k = i;
            row.addView(tools[i] = ui.tool(icons[i], TOOLS[i], (v) -> pick(k)));
        }
        row.setPadding(ui.dp(4), ui.dp(4), ui.dp(4), ui.dp(4));
        panel = ui.column(first, slide, row);
    }

    /* ---------- stato ---------- */

    /** La pagina che si vede è cambiata, o ne sono cambiate le annotazioni. */
    void page() {
        chosen = null;
        cancel();
        fetch();
        refresh();
    }

    /** Il file aperto non è più quello di prima. */
    void forget() {
        turn++;
        words.clear();
        asked.clear();
        a.worker.execute(this::shut);
    }

    private void shut() {
        try {
            if (look != null) look.close();
        } catch (java.io.IOException ignored) {}
        look = null;
    }

    boolean back() {
        if (chosen == null) return false;
        choose(null);
        return true;
    }

    private void fetch() {
        int src = a.page().src, when = turn;
        if (!asked.add(src)) return;
        Source s = a.source;
        String pass = a.password;
        a.worker.execute(() -> {
            List<Word> w = new ArrayList<>();
            boolean[] may = { true };
            try {
                if (look == null) look = new Notes.Look(a, s.original(), pass);
                may[0] = look.allowed;
                w = look.words(src);
            } catch (Exception | OutOfMemoryError e) {
                android.util.Log.w("DaFarePdf", e); // si può comunque annotare a mano libera
            }
            List<Word> gotW = w;
            a.main.post(() -> {
                if (when != turn || a.isDestroyed()) return;
                words.put(src, gotW);
                if (!a.annotating()) return;
                if (!may[0]) {
                    a.say("Chi ha creato questo PDF non permette di annotarlo.");
                    a.annotateEnd();
                    return;
                }
                if (a.page().src == src) {
                    if (waiting) done(); else if (moving && grip < 0) follow();
                    refresh();
                }
            });
        });
    }

    /** Le parole della pagina: quelle del PDF, o quelle appena riconosciute con l'OCR. null: non si sa ancora. */
    private List<Word> text() {
        int src = a.page().src;
        List<Word> w = words.get(src);
        return w != null && w.isEmpty() && a.words.containsKey(src) ? a.words.get(src) : w;
    }

    private void pick(int k) {
        tool = tool == k && chosen == null ? -1 : k;
        kept.edit().putInt("strumento", tool).apply();
        chosen = null;
        cancel();
        refresh();
        if (tool == Mark.TEXT) a.say("Tocca la pagina dove vuoi scrivere");
    }

    private void choose(Mark m) {
        chosen = m;
        if (m != null && m.kind == Mark.TEXT && tool != Mark.TEXT) ground = INK;
        refresh();
        a.backState();
    }

    private int kind() {
        return chosen != null ? chosen.kind : tool;
    }

    private void refresh() {
        int k = kind();
        parts.setVisibility(k == Mark.TEXT ? View.VISIBLE : View.GONE);
        hint.setVisibility(k == Mark.TEXT ? View.GONE : View.VISIBLE);
        List<Word> w = text();
        hint.setText(k == Mark.TEXT ? "" : chosen != null ? CHOSEN[k] + " scelta" : k < 0 ? "Tocca un'annotazione per cambiarla, o scegli uno strumento" : w == null ? "Leggo il testo della pagina…"
            : w.isEmpty() ? "Qui il testo è un'immagine: con l'OCR il dito segue le parole" : "Passa il dito sulle parole. Con due dita ingrandisci");
        bin.setVisibility(chosen != null ? View.VISIBLE : k == Mark.TEXT ? View.INVISIBLE : View.GONE); // A+ non deve spostarsi al posto del cestino
        for (int i = 0; i < 4; i++) {
            boolean on = chosen == null && tool == i;
            tools[i].setBackground(ui.touch(on ? ui.accent & 0xffffff | 0x33000000 : 0, 12));
            tools[i].setSelected(on);
        }
        for (int i = 0; i < 3; i++) {
            part[i].setBackground(ui.touch(ground == i ? ui.line : 0, 12));
            part[i].setSelected(ground == i);
        }
        dots.removeAllViews();
        if (k >= 0) {
            int[] colors = k == Mark.HIGH ? BRIGHT : k != Mark.TEXT || ground != GROUND ? DEEP : LIGHT;
            String[] names = k == Mark.HIGH ? BRIGHT_NAMES : k != Mark.TEXT || ground != GROUND ? DEEP_NAMES : LIGHT_NAMES;
            int now = now(k);
            if (k == Mark.TEXT && ground != INK) dots.addView(new Dot(0, now == 0, "Nessuno"));
            for (int i = 0; i < colors.length; i++) dots.addView(new Dot(colors[i], (colors[i] & 0xffffff) == (now & 0xffffff) && now != 0, names[i]));
        } else dots.addView(new View(a), new LinearLayout.LayoutParams(1, ui.dp(44)));
        view.edit(chosen, live);
    }

    private String key(int k) {
        return k == Mark.TEXT ? "testo" + ground : "colore" + k;
    }

    private int now(int k) {
        if (chosen != null) return k != Mark.TEXT || ground == INK ? chosen.color : ground == EDGE ? chosen.border : chosen.fill;
        return style(k, ground);
    }

    private int style(int k, int part) {
        return k == Mark.TEXT ? kept.getInt("testo" + part, part == INK ? 0xff16202b : part == EDGE ? 0xff2b4bd6 : 0xffffffff) : kept.getInt("colore" + k, k == Mark.HIGH ? BRIGHT[0] : DEEP[0]);
    }

    private void paint(int color) {
        int k = kind();
        kept.edit().putInt(key(k), color).apply();
        if (chosen != null) swap(k != Mark.TEXT || ground == INK ? chosen.color(color) : ground == EDGE ? chosen.border(color) : chosen.fill(color)); else refresh();
    }

    private void resize(int by) {
        float s = chosen != null ? chosen.size : kept.getFloat("corpo", 14);
        s = Math.max(6, Math.min(96, s + by * (s < 20 || s == 20 && by < 0 ? 1 : s < 40 || s == 40 && by < 0 ? 2 : 4)));
        kept.edit().putFloat("corpo", s).apply();
        if (chosen == null) {
            a.say("Testo da " + Math.round(s) + " punti");
            return;
        }
        swap(fit(chosen, chosen.size(s)));
    }

    /** Se il testo stava tutto senza andare a capo, la casella resta della sua misura. */
    private Mark fit(Mark was, Mark now) {
        float pw = view.wide(), ph = view.high();
        RectF r = was.frame(pw, ph);
        if (Math.abs(r.width() - was.natural()) < 2) r.right = r.left + Math.min(now.natural(), (now.rot % 180 == 0 ? pw : ph) - Math.max(0, r.left));
        if (r.height() < was.layout(r.width()).getHeight() + 2 * Mark.PAD + 2) r.bottom = r.top;
        return now.framed(r, pw, ph);
    }

    private void drop() {
        if (chosen == null) return;
        List<Mark> l = new ArrayList<>(a.page().marks);
        l.remove(chosen);
        chosen = null;
        live = null;
        a.note(l);
        refresh();
        a.backState();
    }

    private void swap(Mark next) {
        List<Mark> l = new ArrayList<>(a.page().marks);
        int i = l.indexOf(chosen);
        if (i < 0) return;
        l.set(i, next);
        chosen = next;
        live = null;
        a.note(l);
        refresh();
    }

    private void add(Mark m, boolean choose) {
        List<Mark> l = new ArrayList<>(a.page().marks);
        l.add(m);
        live = null;
        if (choose) chosen = m;
        a.note(l);
        refresh();
        a.backState();
    }

    /** Un colore tra cui scegliere. */
    private final class Dot extends View {

        private final int color;
        private final boolean on;
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);

        Dot(int color, boolean on, String name) {
            super(a);
            this.color = color;
            this.on = on;
            setContentDescription(name);
            setSelected(on);
            setLayoutParams(new LinearLayout.LayoutParams(ui.dp(44), ui.dp(44)));
            setOnClickListener((v) -> paint(color));
        }

        @Override
        protected void onDraw(Canvas c) {
            float x = getWidth() / 2f, y = getHeight() / 2f, r = ui.dp(13);
            p.setStyle(Paint.Style.FILL);
            p.setColor(color == 0 ? ui.panel : color);
            c.drawCircle(x, y, r, p);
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

    /* ---------- gesti ---------- */

    @Override
    public boolean down(float x, float y) {
        x0 = x1 = x;
        y0 = y1 = y;
        moving = waiting = false;
        live = null;
        grip = -1;
        if (chosen != null && chosen.kind == Mark.TEXT) {
            RectF r = view.onScreen(chosen);
            float near = ui.dp(22), best = near;
            for (int i = 0; i < 4; i++) {
                float d = (float) Math.hypot(x - (i % 2 == 0 ? r.left : r.right), y - (i < 2 ? r.top : r.bottom));
                // In una casella piccola gli angoli lasciano il centro per spostarla.
                if (d < best && (d < ui.dp(12) || !r.contains(x, y) || Math.min(r.width(), r.height()) > ui.dp(60))) {
                    best = d;
                    grip = i;
                }
            }
            if (grip < 0 && r.contains(x, y)) grip = 4;
            if (grip >= 0) {
                from = chosen.frame(view.wide(), view.high());
                return grabbed = true;
            }
        }
        return grabbed = tool >= 0 && tool != Mark.TEXT;
    }

    @Override
    public void move(float x, float y) {
        x1 = x;
        y1 = y;
        if (!moving && Math.hypot(x1 - x0, y1 - y0) < ui.dp(8)) return;
        if (!moving) {
            moving = true;
            view.getParent().requestDisallowInterceptTouchEvent(true);
            if (grip < 0 && chosen != null) choose(null);
        }
        follow();
    }

    @Override
    public void up() {
        if (!grabbed) return;
        grabbed = false;
        if (!moving) {
            tap(x0, y0);
            return;
        }
        if (grip < 0 && text() == null) waiting = true; // il testo sta arrivando: si segna appena c'è
        else done();
    }

    @Override
    public void cancel() {
        grabbed = moving = waiting = false;
        live = null;
        grip = -1;
        view.edit(chosen, null);
    }

    private void done() {
        follow();
        Mark m = live;
        boolean mine = grip >= 0;
        moving = waiting = false;
        grip = -1;
        live = null;
        if (m == null) view.edit(chosen, null); else if (mine) swap(m); else add(m, false);
    }

    /** L'annotazione secondo dove è arrivato il dito. */
    private void follow() {
        float pw = view.wide(), ph = view.high();
        if (grip >= 0) {
            // Nelle coordinate della casella dritta, anche se la pagina è stata girata dopo.
            Matrix up = Mark.upright(chosen.rot, pw, ph);
            float[] p = view.toPage(x0, y0), q = view.toPage(x1, y1);
            up.mapPoints(p);
            up.mapPoints(q);
            float dx = q[0] - p[0], dy = q[1] - p[1], least = chosen.size + 2 * Mark.PAD;
            RectF r = new RectF(from);
            if (grip == 4) r.offset(dx, dy);
            else {
                int k = corner(grip, a.page().rot - chosen.rot);
                boolean left = k % 2 == 0, top = k < 2;
                float w = chosen.rot % 180 == 0 ? pw : ph, h = chosen.rot % 180 == 0 ? ph : pw;
                if (left) r.left = Math.max(0, Math.min(r.right - least, r.left + dx)); else r.right = Math.min(w, Math.max(r.left + least, r.right + dx));
                if (top) r.top = Math.max(0, r.top + dy); else r.bottom = Math.min(h, r.bottom + dy);
                float need = chosen.layout(r.width()).getHeight() + 2 * Mark.PAD;
                if (r.height() < need) {
                    if (top) r.top = r.bottom - need; else r.bottom = r.top + need;
                }
            }
            live = chosen.framed(r, pw, ph);
            view.edit(chosen, live);
            return;
        }
        List<Word> w = text();
        if (w == null) return;
        int color = style(tool, 0);
        float[] quads;
        if (w.isEmpty()) {
            float high = view.toScreen(FREE), t = Math.min(y0, y1), b = Math.max(y0, y1), l = Math.min(x0, x1), r = Math.max(x0, x1);
            if (b - t < high) {
                t = y0 - high / 2;
                b = y0 + high / 2;
            }
            quads = new float[8];
            float[] s = { l, t, r, t, l, b, r, b };
            for (int i = 0; i < 8; i += 2) {
                float[] p = view.toPage(s[i], s[i + 1]);
                quads[i] = Math.max(0, Math.min(1, p[0] / pw));
                quads[i + 1] = Math.max(0, Math.min(1, p[1] / ph));
            }
        } else {
            int i = nearest(w, x0, y0, pw, ph), j = nearest(w, x1, y1, pw, ph);
            quads = rows(w.subList(Math.min(i, j), Math.max(i, j) + 1), pw, ph);
        }
        live = Mark.line(tool, color, quads);
        view.edit(null, live);
    }

    /** L'angolo preso sullo schermo, se la pagina è stata girata dopo, nella casella è un altro. 0-3: alto sx, alto dx, basso sx, basso dx. */
    static int corner(int grip, int turned) {
        int[][] map = { { 0, 1, 2, 3 }, { 2, 0, 3, 1 }, { 3, 2, 1, 0 }, { 1, 3, 0, 2 } };
        return map[Math.floorMod(turned, 360) / 90][grip];
    }

    private int nearest(List<Word> w, float x, float y, float pw, float ph) {
        float[] p = view.toPage(x, y);
        float best = Float.MAX_VALUE;
        int at = 0;
        for (int i = 0; i < w.size(); i++) {
            Word o = w.get(i);
            float d = Mark.away(o.x0 * pw, o.y0 * ph, o.x1 * pw, o.y1 * ph, (o.x0 + o.ux) * pw, (o.y0 + o.uy) * ph, p[0], p[1]);
            if (d < best) {
                best = d;
                at = i;
            }
        }
        return at;
    }

    /** Un riquadro per riga: le parole vicine sulla stessa riga si uniscono. */
    static float[] rows(List<Word> w, float pw, float ph) {
        List<float[]> out = new ArrayList<>();
        Word was = null;
        for (Word o : w) {
            float[] q = { o.x0 + o.ux, o.y0 + o.uy, o.x1 + o.ux, o.y1 + o.uy, o.x0, o.y0, o.x1, o.y1 };
            boolean joined = false;
            if (was != null) {
                float[] l = out.get(out.size() - 1);
                float bx = (was.x1 - was.x0) * pw, by = (was.y1 - was.y0) * ph, n = (float) Math.hypot(bx, by), high = (float) Math.hypot(was.ux * pw, was.uy * ph);
                float dx = (o.x0 - was.x1) * pw, dy = (o.y0 - was.y1) * ph, ahead = (dx * bx + dy * by) / n, aside = Math.abs(dx * by - dy * bx) / n;
                float tall = (float) Math.hypot(o.ux * pw, o.uy * ph);
                if (n > 0 && aside < high * .35f && ahead > -high && ahead < high * 4 && tall > high * .6f && tall < high * 1.7f) {
                    // La fine della riga segue la sua stessa base: con gli apici non si inclina.
                    float u = ((q[6] - l[4]) * pw * bx + (q[7] - l[5]) * ph * by) / n;
                    float ex = bx / n * u / pw, ey = by / n * u / ph;
                    l[2] = l[0] + ex;
                    l[3] = l[1] + ey;
                    l[6] = l[4] + ex;
                    l[7] = l[5] + ey;
                    joined = true;
                }
            }
            if (!joined) out.add(q);
            was = o;
        }
        float[] all = new float[out.size() * 8];
        for (int i = 0; i < out.size(); i++) System.arraycopy(out.get(i), 0, all, i * 8, 8);
        return all;
    }

    private static Mark top(List<Mark> l, float[] p, float near, float pw, float ph) {
        for (int i = l.size() - 1; i >= 0; i--) if (l.get(i).hit(p[0], p[1], near, pw, ph)) return l.get(i);
        return null;
    }

    @Override
    public void tap(float x, float y) {
        float pw = view.wide(), ph = view.high(), near = ui.dp(6) / view.toScreen(1);
        float[] p = view.toPage(x, y);
        List<Mark> mine = a.page().marks;
        Mark m = chosen != null && chosen.hit(p[0], p[1], near, pw, ph) ? chosen : top(mine, p, near, pw, ph);
        if (m != null) {
            if (m == chosen && m.kind == Mark.TEXT) write(m, 0, 0); else choose(m);
            return;
        }
        if (chosen != null) {
            choose(null);
            return;
        }
        if (tool == Mark.TEXT) {
            if (p[0] >= 0 && p[1] >= 0 && p[0] <= pw && p[1] <= ph) write(null, p[0], p[1]);
        }
    }

    /** Scrive una casella nuova in (x, y), o cambia il testo di m. */
    private void write(Mark m, float x, float y) {
        EditText in = new EditText(ui.menu());
        in.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        in.setMinLines(2);
        in.setMaxLines(7);
        in.setGravity(Gravity.TOP);
        in.setHint("Scrivi qui");
        in.setTypeface(ui.text);
        if (m != null) in.setText(m.text);
        in.setSelection(in.length());
        AlertDialog d = ui.dialog().setTitle(m == null ? "Casella di testo" : "Cambia il testo").setView(a.wrap(in)).setPositiveButton("Fatto", (q, w) -> wrote(m, x, y, in.getText().toString())).setNegativeButton("Annulla", null).create();
        d.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        d.show();
        in.requestFocus();
    }

    private void wrote(Mark m, float x, float y, String raw) {
        String s = plain(raw.replace("\r", "").replaceAll("\\s+$", ""));
        if (!s.equals(raw.replace("\r", "").replaceAll("\\s+$", ""))) a.say("Le faccine non si possono scrivere nel PDF: le ho tolte.");
        if (m != null) {
            if (s.isEmpty()) drop(); else if (!s.equals(m.text) && m == chosen) swap(fit(m, m.text(s)));
            return;
        }
        if (s.isEmpty()) return;
        float pw = view.wide(), ph = view.high();
        int rot = a.page().rot;
        float size = kept.getFloat("corpo", 14);
        Mark n = new Mark(Mark.TEXT, style(Mark.TEXT, INK), style(Mark.TEXT, EDGE), style(Mark.TEXT, GROUND), size, rot, -1, s, new float[4]);
        float[] p = { x, y };
        Mark.upright(rot, pw, ph).mapPoints(p);
        float w = rot % 180 == 0 ? pw : ph, wide = Math.min(n.natural(), w * .9f);
        // Parte da dove si è toccato, ma se a destra c'è poco posto si sposta invece di andare a capo.
        float l = Math.max(0, Math.min(p[0] - Mark.PAD, w - Math.min(wide, w * .6f))), t = p[1] - Mark.PAD - size * .6f;
        add(n.framed(new RectF(l, t, Math.min(w, l + wide), t), pw, ph), true);
    }

    /** Senza i simboli che non hanno un contorno, come le faccine: nel PDF sparirebbero. */
    static String plain(String s) {
        Paint p = Mark.pen(64, 0xff000000);
        StringBuilder out = new StringBuilder();
        Path path = new Path();
        for (int i = 0; i < s.length(); ) {
            int c = s.codePointAt(i), n = Character.charCount(c);
            boolean ok = c < 0x250 || Character.isWhitespace(c) || Character.getType(c) == Character.NON_SPACING_MARK;
            if (!ok) {
                p.getTextPath(s, i, i + n, 0, 0, path);
                ok = !path.isEmpty();
            }
            if (ok && c != 0xfe0f && c != 0x200d) out.appendCodePoint(c);
            i += n;
        }
        return out.toString();
    }
}
