package app.dafare.todo;

import java.text.Normalizer;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/** Le regole di filtro, come in src/arrivals.js: qui servono per scartare una notifica appena arriva. */
final class Rules {

    private Rules() {}

    static String plain(String s) {
        return s == null ? "" : Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT);
    }

    private static String text(JSONObject o, String key) {
        return o.isNull(key) ? "" : o.optString(key, "");
    }

    private static boolean hasWords(String list) {
        return !list.replace(",", "").trim().isEmpty();
    }

    private static boolean contains(String text, String list) {
        for (String w : list.split(",")) if (!w.trim().isEmpty() && text.contains(plain(w.trim()))) return true;
        return false;
    }

    static boolean matches(JSONObject rule, String pkg, String title, String text) {
        String only = text(rule, "pkg"), words = text(rule, "words"), all = plain((title == null ? "" : title) + "\n" + (text == null ? "" : text));
        if (!only.isEmpty() && !only.equals(pkg)) return false;
        if (contains(all, text(rule, "except"))) return false;
        return hasWords(words) ? contains(all, words) : !only.isEmpty();
    }

    /** Vince la regola più precisa (con parole); a parità, scartare vince. */
    static boolean discards(JSONArray rules, String pkg, String title, String text) {
        int best = -1;
        for (int i = 0; i < rules.length(); i++) {
            JSONObject r = rules.optJSONObject(i);
            if (r != null && matches(r, pkg, title, text)) best = Math.max(best, (hasWords(text(r, "words")) ? 2 : 0) + (r.optBoolean("hide") ? 1 : 0));
        }
        return best >= 0 && best % 2 == 1;
    }
}
