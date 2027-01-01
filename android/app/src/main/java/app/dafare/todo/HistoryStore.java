package app.dafare.todo;

import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import java.io.File;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * La cronologia delle notifiche, spenta finché l'utente non la accende. Sta in un database nella cartella
 * che Android esclude dal backup su Google, e non entra nella copia dei dati di Da fare.
 */
final class HistoryStore {

    /** Che fine ha fatto: l'ordine è quello con cui si raggruppa. */
    static final List<String> OUTCOMES = Arrays.asList("arrivo", "todo", "tolta", "scartata", "esclusa");
    private static HistoryStore instance;

    static synchronized HistoryStore get(Context c) {
        if (instance == null) instance = new HistoryStore(c.getApplicationContext());
        return instance;
    }

    private final SQLiteDatabase db;
    private final SharedPreferences prefs;
    private long purged = 0;

    HistoryStore(Context c) {
        prefs = c.getSharedPreferences("ascolto", Context.MODE_PRIVATE);
        db = SQLiteDatabase.openOrCreateDatabase(new File(c.getNoBackupFilesDir(), "cronologia.db"), null);
        // akey, tkey e find: senza accenti e maiuscole, per ordinare e cercare. seen: ultima volta che Android l'ha riproposta.
        db.execSQL("CREATE TABLE IF NOT EXISTS n (id TEXT PRIMARY KEY, content TEXT, pkg TEXT, app TEXT, title TEXT, body TEXT, at INTEGER, posted INTEGER, seen INTEGER, day TEXT, outcome INTEGER, akey TEXT, tkey TEXT, find TEXT, place TEXT)");
        db.execSQL("CREATE INDEX IF NOT EXISTS n_at ON n (at)");
        db.execSQL("CREATE INDEX IF NOT EXISTS n_content ON n (content)");
    }

    synchronized boolean isOn() {
        return prefs.getBoolean("storia", false);
    }

    /** true: anche quelle scartate o di app escluse. */
    synchronized boolean isAll() {
        return prefs.getBoolean("storia-tutte", false);
    }

    /** 0 = per sempre. */
    synchronized int days() {
        return prefs.getInt("storia-giorni", 30);
    }

    synchronized Set<String> except() {
        return new HashSet<>(prefs.getStringSet("storia-mai", new HashSet<>()));
    }

    synchronized void configure(boolean on, boolean all, int days, Set<String> except, long now) {
        prefs.edit().putBoolean("storia", on).putBoolean("storia-tutte", all).putInt("storia-giorni", Math.max(0, days)).putStringSet("storia-mai", except).commit();
        purge(now);
    }

    synchronized int count() {
        return number("SELECT COUNT(*) FROM n");
    }

    synchronized int olderThan(int days, long now) {
        return days == 0 ? 0 : number("SELECT COUNT(*) FROM n WHERE at < " + (now - days * 86_400_000L));
    }

    private int number(String sql) {
        try (Cursor c = db.rawQuery(sql, null)) {
            return c.moveToFirst() ? c.getInt(0) : 0;
        }
    }

    synchronized boolean has(String id) {
        try (Cursor c = db.rawQuery("SELECT 1 FROM n WHERE id = ?", new String[] { String.valueOf(id) })) {
            return c.moveToFirst();
        }
    }

    private void purge(long now) {
        if (days() > 0) db.delete("n", "at < " + (now - days() * 86_400_000L), null);
        purged = now;
    }

    /** id: quello in "In arrivo", o null. Risponde con l'id della riga, o null se non si salva. */
    synchronized String add(String id, String key, String pkg, String app, String title, String text, long when, long now, String outcome, JSONObject place) {
        boolean shown = outcome.equals("arrivo");
        if (!isOn() || (!isAll() && !shown) || except().contains(pkg)) return null;
        if (now - purged > 3_600_000L) purge(now);
        String content = ArrivalStore.contentId(key, title, text);
        try (Cursor c = db.rawQuery("SELECT id, posted, seen FROM n WHERE content = ? ORDER BY seen DESC LIMIT 1", new String[] { content })) {
            if (c.moveToFirst() && (c.getLong(1) == when || now - c.getLong(2) < ArrivalStore.REPEAT)) {
                db.execSQL("UPDATE n SET seen = ?, posted = ? WHERE id = ?", new Object[] { now, when, c.getString(0) });
                return c.getString(0);
            }
        }
        String row = id != null ? id : UUID.randomUUID().toString();
        ContentValues v = row(row, pkg, app, title, text, now, outcome, place);
        v.put("content", content);
        v.put("posted", when);
        v.put("seen", now);
        db.insertWithOnConflict("n", null, v, SQLiteDatabase.CONFLICT_REPLACE);
        return row;
    }

    private static ContentValues row(String id, String pkg, String app, String title, String text, long at, String outcome, JSONObject place) {
        ContentValues v = new ContentValues();
        v.put("id", id);
        v.put("pkg", pkg);
        v.put("app", app);
        v.put("title", title);
        v.put("body", text);
        v.put("at", at);
        v.put("day", new SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(new Date(at)));
        v.put("outcome", Math.max(0, OUTCOMES.indexOf(outcome)));
        v.put("akey", Rules.plain(app));
        v.put("tkey", Rules.plain(title));
        v.put("find", Rules.plain(app + "\n" + (title == null ? "" : title) + "\n" + (text == null ? "" : text)));
        v.put("place", place == null ? null : place.toString());
        return v;
    }

    synchronized void mark(Collection<String> ids, String outcome) {
        int o = OUTCOMES.indexOf(outcome);
        if (o < 0) return;
        for (String id : ids) db.execSQL("UPDATE n SET outcome = ? WHERE id = ?", new Object[] { o, id });
    }

    private static String column(String key, boolean oldFirst) {
        switch (key) {
            case "app": return "akey, pkg";
            case "day": return oldFirst ? "day" : "day DESC";
            case "title": return "tkey";
            case "outcome": return "outcome";
            case "recent": return "at DESC";
            case "old": return "at";
            default: return null;
        }
    }

    /** group e sort: al massimo due voci ciascuno, come in src/arrivals.js (arrange). */
    synchronized JSONArray list(String find, String pkg, List<String> group, List<String> sort, int offset, int limit, long now) throws JSONException {
        purge(now);
        List<String> args = new ArrayList<>(), order = new ArrayList<>();
        String where = where(find, pkg, args);
        int recent = sort.indexOf("recent"), old = sort.indexOf("old");
        boolean oldFirst = old >= 0 && (recent < 0 || old < recent);
        for (List<String> keys : Arrays.asList(group, sort)) for (String k : keys) {
            String c = column(k, oldFirst);
            if (c != null) order.add(c);
        }
        order.add("at DESC");
        order.add("rowid DESC");
        JSONArray out = new JSONArray();
        try (Cursor c = db.rawQuery("SELECT id, pkg, app, title, body, at, outcome, place FROM n" + where + " ORDER BY " + String.join(", ", order) + " LIMIT " + limit + " OFFSET " + offset, args.toArray(new String[0]))) {
            while (c.moveToNext()) {
                out.put(new JSONObject().put("id", c.getString(0)).put("pkg", c.getString(1)).put("app", c.getString(2)).put("title", c.getString(3)).put("text", c.getString(4))
                    .put("at", c.getLong(5)).put("outcome", OUTCOMES.get(c.getInt(6)))
                    .putOpt("place", c.isNull(7) ? null : new JSONObject(c.getString(7))));
            }
        }
        return out;
    }

    synchronized int total(String find, String pkg) {
        List<String> args = new ArrayList<>();
        try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM n" + where(find, pkg, args), args.toArray(new String[0]))) {
            return c.moveToFirst() ? c.getInt(0) : 0;
        }
    }

    /** Tutte le parole cercate devono esserci, in qualunque ordine. */
    private static String where(String find, String pkg, List<String> args) {
        List<String> parts = new ArrayList<>();
        for (String w : Rules.plain(find).trim().split("\\s+")) {
            if (w.isEmpty()) continue;
            parts.add("instr(find, ?) > 0");
            args.add(w);
        }
        if (pkg != null && !pkg.isEmpty()) {
            parts.add("pkg = ?");
            args.add(pkg);
        }
        return parts.isEmpty() ? "" : " WHERE " + String.join(" AND ", parts);
    }

    synchronized JSONArray apps() throws JSONException {
        JSONArray out = new JSONArray();
        try (Cursor c = db.rawQuery("SELECT pkg, MAX(app), COUNT(*) FROM n GROUP BY pkg ORDER BY MAX(akey)", null)) {
            while (c.moveToNext()) out.put(new JSONObject().put("pkg", c.getString(0)).put("name", c.getString(1)).put("n", c.getInt(2)));
        }
        return out;
    }

    synchronized void forget(Collection<String> ids) {
        for (String id : ids) db.delete("n", "id = ?", new String[] { id });
    }

    /** Per "Annulla" dopo un'eliminazione. */
    synchronized void restore(JSONArray items) throws JSONException {
        for (int i = 0; i < items.length(); i++) {
            JSONObject o = items.getJSONObject(i);
            String app = o.optString("app"), title = o.isNull("title") ? null : o.getString("title"), text = o.isNull("text") ? null : o.getString("text");
            ContentValues v = row(o.getString("id"), o.getString("pkg"), app, title, text, o.getLong("at"), o.optString("outcome"), o.optJSONObject("place"));
            db.insertWithOnConflict("n", null, v, SQLiteDatabase.CONFLICT_IGNORE);
        }
    }

    /** pkg null: tutta la cronologia. VACUUM toglie dal file anche i testi cancellati. */
    synchronized void forgetAll(String pkg) {
        if (pkg == null) db.delete("n", null, null); else db.delete("n", "pkg = ?", new String[] { pkg });
        db.execSQL("VACUUM");
    }
}
