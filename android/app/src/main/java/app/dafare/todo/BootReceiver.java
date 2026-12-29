package app.dafare.todo;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;
import com.capacitorjs.plugins.localnotifications.LocalNotification;
import com.capacitorjs.plugins.localnotifications.LocalNotificationManager;
import com.capacitorjs.plugins.localnotifications.NotificationStorage;
import com.getcapacitor.CapConfig;
import com.getcapacitor.JSObject;
import java.util.ArrayList;
import org.json.JSONArray;

/**
 * Rimette i todo fissati tra le notifiche dopo un riavvio o un aggiornamento dell'app.
 * Le scadenze le ripristina già il plugin; la lista "pins" la scrive notify-native.js.
 */
public class BootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action) && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) return;
        String json = context.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE).getString("pins", "[]");
        try {
            JSONArray pins = new JSONArray(json);
            ArrayList<LocalNotification> list = new ArrayList<>();
            for (int i = 0; i < pins.length(); i++) {
                list.add(LocalNotification.Companion.buildNotificationFromJSObject(JSObject.fromJSONObject(pins.getJSONObject(i))));
            }
            new LocalNotificationManager(new NotificationStorage(context), null, context, CapConfig.loadDefault(context)).schedule(null, list);
        } catch (Exception e) {
            Log.e("DaFare", "Ripristino dei todo fissati non riuscito", e);
        }
    }
}
