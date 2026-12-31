package app.dafare.todo;

import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.HashSet;
import java.util.Map;
import java.util.TreeMap;
import org.json.JSONException;

/** Il ponte tra l'app e NotificationReader. */
@CapacitorPlugin(name = "Arrivals")
public class ArrivalsPlugin extends Plugin {

    private ArrivalStore store() {
        return ArrivalStore.get(getContext());
    }

    private ComponentName reader() {
        return new ComponentName(getContext(), NotificationReader.class);
    }

    private boolean granted() {
        return NotificationManagerCompat.getEnabledListenerPackages(getContext()).contains(getContext().getPackageName());
    }

    @Override
    public void load() {
        ArrivalStore.onChange = () -> notifyListeners("change", new JSObject());
        // Se il telefono ha fermato il servizio, chiede di riavviarlo.
        if (granted() && store().isOn()) NotificationListenerService.requestRebind(reader());
    }

    @Override
    protected void handleOnDestroy() {
        ArrivalStore.onChange = null;
    }

    @PluginMethod
    public void state(PluginCall call) {
        call.resolve(new JSObject().put("granted", granted()).put("on", store().isOn()).put("all", store().isAll()).put("except", new JSArray(store().except())));
    }

    @PluginMethod
    public void configure(PluginCall call) throws JSONException {
        store().configure(call.getBoolean("on", false), call.getBoolean("all", true), new HashSet<>(call.getArray("except", new JSArray()).<String>toList()));
        if (granted() && store().isOn()) NotificationListenerService.requestRebind(reader());
        call.resolve();
    }

    @PluginMethod
    public void openAccess(PluginCall call) {
        Intent list = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            start(list, call);
            return;
        }
        Intent mine = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
            .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, reader().flattenToString());
        try {
            getContext().startActivity(mine.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            call.resolve();
        } catch (ActivityNotFoundException | SecurityException e) {
            start(list, call);
        }
    }

    @PluginMethod
    public void openInfo(PluginCall call) {
        start(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null)), call);
    }

    private void start(Intent i, PluginCall call) {
        try {
            getContext().startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Impostazioni non trovate");
        }
    }

    @PluginMethod
    public void apps(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        Map<String, String> names = new TreeMap<>();
        for (ResolveInfo r : pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)) {
            names.put(r.activityInfo.packageName, r.activityInfo.applicationInfo.loadLabel(pm).toString());
        }
        names.remove(getContext().getPackageName());
        JSArray out = new JSArray();
        names.forEach((pkg, name) -> out.put(new JSObject().put("pkg", pkg).put("name", name)));
        call.resolve(new JSObject().put("apps", out));
    }

    @PluginMethod
    public void list(PluginCall call) throws JSONException {
        call.resolve(new JSObject().put("items", store().list(System.currentTimeMillis())));
    }

    @PluginMethod
    public void remove(PluginCall call) throws JSONException {
        store().remove(new HashSet<>(call.getArray("ids").<String>toList()), System.currentTimeMillis());
        call.resolve();
    }

    @PluginMethod
    public void putBack(PluginCall call) throws JSONException {
        store().putBack(call.getArray("items"), System.currentTimeMillis());
        call.resolve();
    }
}
