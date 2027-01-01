package app.dafare.todo;

import android.app.Notification;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import org.json.JSONObject;

/** Legge le notifiche delle altre app, solo se l'utente ha dato il permesso e ha acceso la funzione. */
public class NotificationReader extends NotificationListenerService {

    private static final int MAX_TEXT = 4000;

    @Override
    public void onListenerConnected() {
        // Quelle arrivate mentre il servizio era fermo e ancora visibili.
        try {
            StatusBarNotification[] shown = getActiveNotifications();
            if (shown != null) for (StatusBarNotification n : shown) onNotificationPosted(n);
        } catch (RuntimeException e) {
            // Android può scollegare il servizio proprio ora: riproverà lui.
        }
    }

    @Override
    public void onNotificationPosted(StatusBarNotification n) {
        if (n == null || n.getPackageName().equals(getPackageName())) return;
        ArrivalStore store = ArrivalStore.get(this);
        if (!store.isOn() || !useful(n)) return;
        Bundle x = n.getNotification().extras;
        String title = string(x.getCharSequence(Notification.EXTRA_TITLE)), text = textOf(x);
        if (title == null && text == null) return;
        String key = n.getKey(), pkg = n.getPackageName(), app = appName(n);
        long when = n.getNotification().when, now = System.currentTimeMillis();
        JSONObject place = Place.of(this, n);
        boolean read = store.reads(pkg), keep = read && !Rules.discards(store.rules(), pkg, title, text);
        boolean added = keep && store.add(key, pkg, app, title, text, when, now, place);
        String id = keep ? store.idOf(key, title, text) : null;
        NotificationLinks.put(id, n.getNotification().contentIntent);
        try {
            // Quelle già viste prima di accendere la cronologia non ci entrano di nuovo.
            if (added || !keep || HistoryStore.get(this).has(id)) {
                String row = HistoryStore.get(this).add(id, key, pkg, app, title, text, when, now, keep ? "arrivo" : read ? "scartata" : "esclusa", place);
                NotificationLinks.put(row, n.getNotification().contentIntent);
            }
        } catch (RuntimeException e) { // disco pieno: "In arrivo" funziona lo stesso
            android.util.Log.e("DaFare", "Cronologia non salvata", e);
        }
        Runnable r = ArrivalStore.onChange;
        if (added && r != null) r.run();
    }

    /** Fuori musica, download, navigazione e i riepiloghi di gruppo, che ripetono le altre. */
    static boolean useful(StatusBarNotification n) {
        String c = n.getNotification().category;
        return !n.isOngoing()
            && (n.getNotification().flags & Notification.FLAG_GROUP_SUMMARY) == 0
            && !Notification.CATEGORY_TRANSPORT.equals(c)
            && !Notification.CATEGORY_PROGRESS.equals(c)
            && !Notification.CATEGORY_SERVICE.equals(c);
    }

    static String textOf(Bundle x) {
        // Nelle chat conta l'ultimo messaggio.
        Parcelable[] messages = x.getParcelableArray(Notification.EXTRA_MESSAGES);
        if (messages != null && messages.length > 0 && messages[messages.length - 1] instanceof Bundle) {
            String last = string(((Bundle) messages[messages.length - 1]).getCharSequence("text"));
            if (last != null) return last;
        }
        String big = string(x.getCharSequence(Notification.EXTRA_BIG_TEXT));
        if (big != null) return big;
        CharSequence[] lines = x.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
        if (lines != null && lines.length > 0) return string(android.text.TextUtils.join("\n", lines));
        return string(x.getCharSequence(Notification.EXTRA_TEXT));
    }

    private String appName(StatusBarNotification n) {
        PackageManager pm = getPackageManager();
        try {
            return pm.getApplicationLabel(pm.getApplicationInfo(n.getPackageName(), 0)).toString();
        } catch (PackageManager.NameNotFoundException e) {
            // App senza icona: Android la nasconde, ma la notifica ne porta i dati.
            Object info = n.getNotification().extras.get("android.appInfo");
            return info instanceof ApplicationInfo ? ((ApplicationInfo) info).loadLabel(pm).toString() : n.getPackageName();
        }
    }

    private static String string(CharSequence s) {
        if (s == null) return null;
        String t = s.toString().trim();
        return t.isEmpty() ? null : t.length() > MAX_TEXT ? t.substring(0, MAX_TEXT) : t;
    }
}
