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
        call.resolve(new JSObject().put("granted", granted()).put("on", store().isOn()).put("all", store().isAll()).put("except", new JSArray(store().except())).put("open", true)
            .put("history", new JSObject().put("on", past().isOn()).put("all", past().isAll()).put("days", past().days()).put("except", new JSArray(past().except())).put("count", past().count())));
    }

    private HistoryStore past() {
        return HistoryStore.get(getContext());
    }

    /** Servono anche ad app chiusa, per scartare subito. */
    @PluginMethod
    public void rules(PluginCall call) {
        store().setRules(call.getArray("rules", new JSArray()));
        call.resolve();
    }

    @PluginMethod
    public void history(PluginCall call) throws JSONException {
        past().configure(call.getBoolean("on", false), call.getBoolean("all", false), call.getInt("days", 30), new HashSet<>(call.getArray("except", new JSArray()).<String>toList()), System.currentTimeMillis());
        call.resolve();
    }

    /** Quante se ne cancellerebbero conservandole solo per questi giorni. */
    @PluginMethod
    public void older(PluginCall call) {
        call.resolve(new JSObject().put("n", past().olderThan(call.getInt("days", 0), System.currentTimeMillis())));
    }

    @PluginMethod
    public void past(PluginCall call) throws JSONException {
        String find = call.getString("find", ""), pkg = call.getString("pkg");
        int limit = Math.min(500, call.getInt("limit", 100));
        call.resolve(new JSObject()
            .put("items", past().list(find, pkg, call.getArray("group", new JSArray()).toList(), call.getArray("sort", new JSArray()).toList(), call.getInt("offset", 0), limit, System.currentTimeMillis()))
            .put("total", past().total(find, pkg)).put("apps", past().apps()));
    }

    /** ids: alcune. pkg: quelle di un'app. all: tutte. */
    @PluginMethod
    public void forget(PluginCall call) throws JSONException {
        if (call.getBoolean("all", false)) past().forgetAll(null);
        else if (call.getString("pkg") != null) past().forgetAll(call.getString("pkg"));
        else past().forget(call.getArray("ids", new JSArray()).<String>toList());
        call.resolve();
    }

    @PluginMethod
    public void restore(PluginCall call) throws JSONException {
        past().restore(call.getArray("items"));
        call.resolve();
    }

    /** Di queste notifiche, quali si possono ancora aprire dove porterebbe il tocco, e quali app ci sono. */
    @PluginMethod
    public void links(PluginCall call) throws JSONException {
        JSArray ids = new JSArray(), apps = new JSArray();
        for (String id : call.getArray("ids", new JSArray()).<String>toList()) if (NotificationLinks.has(id)) ids.put(id);
        for (String pkg : call.getArray("pkgs", new JSArray()).<String>toList()) if (getContext().getPackageManager().getLaunchIntentForPackage(pkg) != null) apps.put(pkg);
        call.resolve(new JSObject().put("ids", ids).put("pkgs", apps));
    }

    /** Un solo tentativo: id (dove porta la notifica), kind (il ripiego di Place) o pkg (l'app). Il prossimo lo sceglie la parte web. */
    @PluginMethod
    public void open(PluginCall call) {
        String id = call.getString("id"), kind = call.getString("kind"), pkg = call.getString("pkg");
        if (id != null) {
            if (NotificationLinks.open(getActivity(), id)) call.resolve(); else call.reject("Collegamento scaduto", "GONE");
            return;
        }
        Intent to = kind != null ? Place.intent(getContext(), kind, pkg, call.getString("tel"), call.getString("link"), call.getLong("at", System.currentTimeMillis()))
            : pkg == null ? null : getContext().getPackageManager().getLaunchIntentForPackage(pkg);
        try {
            if (to == null) throw new ActivityNotFoundException();
            getActivity().startActivity(to.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            call.resolve();
        } catch (ActivityNotFoundException | SecurityException e) {
            call.reject("Non si apre", "GONE");
        }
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
        HashSet<String> ids = new HashSet<>(call.getArray("ids").<String>toList());
        store().remove(ids, System.currentTimeMillis());
        past().mark(ids, call.getString("outcome", "tolta"));
        call.resolve();
    }

    @PluginMethod
    public void putBack(PluginCall call) throws JSONException {
        JSArray items = call.getArray("items");
        store().putBack(items, System.currentTimeMillis());
        HashSet<String> ids = new HashSet<>();
        for (int i = 0; i < items.length(); i++) ids.add(items.getJSONObject(i).getString("id"));
        past().mark(ids, "arrivo");
        call.resolve();
    }
}
