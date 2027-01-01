package app.dafare.todo;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.AtomicFile;
import android.util.Log;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Le notifiche lette dalle altre app, in attesa che l'utente le trasformi in todo.
 * Stanno in una cartella che Android esclude dal backup su Google. Durano 7 giorni, al massimo 300.
 */
final class ArrivalStore {

    static final int MAX = 300;
    static final long KEEP = 7 * 86_400_000L, REPEAT = 10 * 60_000L;
    private static ArrivalStore instance;

    static synchronized ArrivalStore get(Context c) {
        if (instance == null) instance = new ArrivalStore(c.getApplicationContext());
        return instance;
    }

    /** Avvisa l'app aperta che è arrivato qualcosa. */
    static volatile Runnable onChange;

    private final AtomicFile file;
    private final SharedPreferences prefs;
    private JSONArray items = new JSONArray();
    private JSONObject seen = new JSONObject(); // contenuto -> [ora della notifica, ultima volta vista, id]

    ArrivalStore(Context c) {
        file = new AtomicFile(new File(c.getNoBackupFilesDir(), "arrivi.json"));
        prefs = c.getSharedPreferences("ascolto", Context.MODE_PRIVATE);
        try {
            JSONObject o = new JSONObject(new String(file.readFully(), StandardCharsets.UTF_8));
            items = o.getJSONArray("items");
            seen = o.getJSONObject("seen");
        } catch (Exception e) {
            // Prima volta, o file rovinato: si riparte da vuoto.
        }
    }

    synchronized boolean isOn() {
        return prefs.getBoolean("on", false);
    }

    synchronized boolean isAll() {
        return prefs.getBoolean("all", true);
    }

    /** Le app che fanno eccezione: escluse se si leggono tutte, incluse altrimenti. */
    synchronized Set<String> except() {
        return new HashSet<>(prefs.getStringSet("except", new HashSet<>()));
    }

    synchronized void configure(boolean on, boolean all, Set<String> except) {
        prefs.edit().putBoolean("on", on).putBoolean("all", all).putStringSet("except", except).commit();
    }

    synchronized boolean reads(String pkg) {
        return isOn() && isAll() != except().contains(pkg);
    }

    /** Le regole di filtro, come le scrive la parte web. */
    synchronized JSONArray rules() {
        try {
            return new JSONArray(prefs.getString("regole", "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    synchronized void setRules(JSONArray rules) {
        prefs.edit().putString("regole", rules.toString()).commit();
    }

    static String contentId(String key, String title, String text) {
        return UUID.nameUUIDFromBytes((key + "\n" + title + "\n" + text).getBytes(StandardCharsets.UTF_8)).toString();
    }

    /** L'id dato l'ultima volta a questa notifica, anche se nel frattempo è stata tolta. */
    synchronized String idOf(String key, String title, String text) {
        JSONArray last = seen.optJSONArray(contentId(key, title, text));
        return last == null || last.isNull(2) ? null : last.optString(2, null);
    }

    /** when resta uguale se Android ripropone la stessa notifica, per esempio dopo un riavvio. */
    synchronized boolean add(String key, String pkg, String app, String title, String text, long when, long now, JSONObject place) {
        try {
            String content = contentId(key, title, text), id = UUID.randomUUID().toString();
            JSONArray last = seen.optJSONArray(content);
            boolean again = last != null && (last.getLong(0) == when || now - last.getLong(1) < REPEAT);
            seen.put(content, new JSONArray().put(when).put(now).put(again ? last.opt(2) : id));
            if (again) return false;
            items.put(new JSONObject().put("id", id).put("pkg", pkg).put("app", app).put("title", title).put("text", text).put("at", now).putOpt("place", place));
            save(now);
            return true;
        } catch (JSONException e) {
            Log.e("DaFare", "Notifica non salvata", e);
            return false;
        }
    }

    synchronized JSONArray list(long now) throws JSONException {
        JSONArray out = new JSONArray();
        for (int i = 0; i < items.length(); i++) if (now - items.getJSONObject(i).getLong("at") < KEEP) out.put(items.getJSONObject(i));
        return out;
    }

    synchronized void remove(Set<String> ids, long now) throws JSONException {
        JSONArray left = new JSONArray();
        for (int i = 0; i < items.length(); i++) if (!ids.contains(items.getJSONObject(i).getString("id"))) left.put(items.getJSONObject(i));
        items = left;
        save(now);
    }

    /** Per "Annulla". */
    synchronized void putBack(JSONArray back, long now) throws JSONException {
        Set<String> ids = new HashSet<>();
        for (int i = 0; i < back.length(); i++) ids.add(back.getJSONObject(i).getString("id"));
        remove(ids, now);
        for (int i = 0; i < back.length(); i++) items.put(back.getJSONObject(i));
        save(now);
    }

    private void save(long now) throws JSONException {
        items = list(now);
        while (items.length() > MAX) items.remove(0);
        for (Iterator<String> k = seen.keys(); k.hasNext(); ) if (now - seen.getJSONArray(k.next()).getLong(1) > KEEP) k.remove();
        FileOutputStream out = null;
        try {
            out = file.startWrite();
            out.write(new JSONObject().put("items", items).put("seen", seen).toString().getBytes(StandardCharsets.UTF_8));
            file.finishWrite(out);
        } catch (java.io.IOException e) {
            Log.e("DaFare", "Notifiche non salvate", e);
            if (out != null) file.failWrite(out);
        }
    }
}
