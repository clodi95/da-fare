package app.dafare.immagini;

import android.app.Activity;
import android.content.*;
import android.net.Uri;
import android.view.View;
import android.widget.LinearLayout;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.function.Consumer;
import org.json.JSONObject;

/**
 * Se è uscito un APK nuovo, l'app lo dice e lo fa scaricare; a installarlo è l'utente, e Android accetta solo quelli con la stessa firma.
 * Legge solo l'elenco degli APK pubblicati (scripts/apk-list.mjs). Da sola al massimo due volte al giorno, a schermata già pronta.
 */
final class Update {

    private static final String SITE = "https://raw.githubusercontent.com/clodi95/da-fare/gh-pages/app/", LIST = SITE + "apk.json", APK = SITE + "da-fare-immagini.apk";
    private static final long REST = 12 * 3600_000L;

    private static SharedPreferences kept(Context c) {
        return c.getSharedPreferences("versione", Context.MODE_PRIVATE);
    }

    /** Il codice e il nome della versione pubblicata. null se l'elenco non è quello che ci si aspetta. */
    static Object[] parse(String json) {
        try {
            JSONObject o = new JSONObject(json).getJSONObject("da-fare-immagini");
            String name = o.getString("version");
            return name.matches("\\d+(\\.\\d+){1,3}") && o.getInt("code") > 0 ? new Object[] { o.getInt("code"), name } : null;
        } catch (org.json.JSONException e) {
            return null;
        }
    }

    /** Il controllo che l'app fa da sola: then solo se ha chiesto davvero, e ha avuto risposta. */
    static void look(Activity a, Runnable then) {
        long last = kept(a).getLong("chiesto", 0), now = System.currentTimeMillis();
        if (now < last || now - last > REST) ask(a, (ok) -> {
            if (ok) then.run();
        });
    }

    /** Chiede adesso. then(false): non c'è riuscita. */
    static void ask(Activity a, Consumer<Boolean> then) {
        Context c = a.getApplicationContext();
        Thread t = new Thread(() -> {
            Object[] got = null;
            try {
                HttpURLConnection h = (HttpURLConnection) new URL(LIST).openConnection();
                h.setConnectTimeout(8000);
                h.setReadTimeout(8000);
                h.setUseCaches(false);
                h.setRequestProperty("User-Agent", "DaFareImmagini");
                try (InputStream in = h.getInputStream()) {
                    byte[] b = new byte[4096];
                    int n = 0;
                    for (int k; n < b.length && (k = in.read(b, n, b.length - n)) > 0; ) n += k;
                    got = parse(new String(b, 0, n, "UTF-8"));
                } finally {
                    h.disconnect();
                }
            } catch (IOException | RuntimeException e) {
                android.util.Log.i("DaFareImmagini", "aggiornamenti: " + e);
            }
            if (got != null) kept(c).edit().putLong("chiesto", System.currentTimeMillis()).putInt("codice", (Integer) got[0]).putString("nome", (String) got[1]).apply();
            boolean ok = got != null;
            a.runOnUiThread(() -> {
                if (!a.isDestroyed()) then.accept(ok);
            });
        });
        t.setPriority(Thread.MIN_PRIORITY);
        t.start();
    }

    /** La versione da scaricare, o null se questa è l'ultima che si conosce. */
    static String fresh(Context c) {
        return kept(c).getInt("codice", 0) > mine(c).versionCode ? kept(c).getString("nome", "") : null;
    }

    static void download(Activity a) {
        try {
            a.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(APK)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException ignored) {} // senza browser non c'è modo
    }

    /** La riga per l'editor, o null se non c'è niente di nuovo o l'utente l'ha già chiusa per questa versione. */
    static View bar(Activity a, Ui ui) {
        String name = fresh(a);
        int code = kept(a).getInt("codice", 0);
        if (name == null || code == kept(a).getInt("nascosto", 0)) return null;
        View get = ui.button("Scarica APK", true, (v) -> download(a));
        get.setLayoutParams(new LinearLayout.LayoutParams(-2, -2));
        LinearLayout[] row = { null };
        View no = ui.icon(R.drawable.i_close, "Chiudi fino alla prossima versione", (v) -> {
            kept(a).edit().putInt("nascosto", code).apply();
            row[0].setVisibility(View.GONE);
        });
        row[0] = ui.row(Ui.grow(ui.label("C'è la versione " + name, 16, ui.ink, true)), get, no);
        row[0].setPadding(ui.dp(16), ui.dp(6), ui.dp(4), ui.dp(6));
        return row[0];
    }

    static android.content.pm.PackageInfo mine(Context c) {
        try {
            return c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
        } catch (android.content.pm.PackageManager.NameNotFoundException e) {
            throw new IllegalStateException(e);
        }
    }
}
