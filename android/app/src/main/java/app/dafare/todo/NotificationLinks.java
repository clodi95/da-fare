package app.dafare.todo;

import android.app.ActivityOptions;
import android.app.PendingIntent;
import android.content.Context;
import android.os.Build;
import android.os.Bundle;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Dove porta il tocco su ogni notifica. Android non permette di salvarlo su disco: vale finché il processo è vivo.
 * Se la notifica è ancora nella tendina, NotificationReader lo ritrova quando riparte.
 */
final class NotificationLinks {

    private static final int MAX = 500;
    private static final Map<String, PendingIntent> LINKS = new LinkedHashMap<>() {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, PendingIntent> e) {
            return size() > MAX;
        }
    };

    private NotificationLinks() {}

    static synchronized void put(String id, PendingIntent p) {
        if (id == null || p == null) return;
        LINKS.remove(id);
        LINKS.put(id, p);
    }

    static synchronized boolean has(String id) {
        return LINKS.containsKey(id);
    }

    /** false se non c'è più, o se l'app che l'ha creato l'ha annullato. */
    static synchronized boolean open(Context c, String id) {
        PendingIntent p = LINKS.get(id);
        if (p == null) return false;
        try {
            p.send(c, 0, null, null, null, null, options());
            return true;
        } catch (PendingIntent.CanceledException e) {
            LINKS.remove(id);
            return false;
        }
    }

    /** Da Android 14 chi apre il collegamento deve dire che lo permette: qui l'app è sempre visibile. */
    @SuppressWarnings("deprecation")
    private static Bundle options() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return null;
        return ActivityOptions.makeBasic().setPendingIntentBackgroundActivityStartMode(
            Build.VERSION.SDK_INT >= 36 ? ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOW_IF_VISIBLE : ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED).toBundle();
    }
}
