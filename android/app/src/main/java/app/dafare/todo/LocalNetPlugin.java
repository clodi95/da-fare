package app.dafare.todo;

import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** Il permesso di Android 17 per raggiungere un server Seafile nella rete di casa. Chiesto solo se serve. */
@CapacitorPlugin(name = "LocalNet", permissions = @Permission(alias = "lan", strings = { "android.permission.ACCESS_LOCAL_NETWORK" }))
public class LocalNetPlugin extends Plugin {

    @PluginMethod
    public void ask(PluginCall call) {
        // asked: il permesso è appena arrivato, quindi vale la pena riprovare.
        if (Build.VERSION.SDK_INT < 37 || getPermissionState("lan") == PermissionState.GRANTED) call.resolve(new JSObject().put("asked", false));
        else requestPermissionForAlias("lan", call, "answered");
    }

    @PermissionCallback
    private void answered(PluginCall call) {
        call.resolve(new JSObject().put("asked", getPermissionState("lan") == PermissionState.GRANTED));
    }
}
