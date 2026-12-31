package app.dafare.todo;

import android.Manifest;
import android.content.ContentResolver;
import android.database.Cursor;
import android.provider.ContactsContract.CommonDataKinds.Email;
import android.provider.ContactsContract.CommonDataKinds.Phone;
import android.provider.ContactsContract.Data;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.LinkedHashMap;
import java.util.Map;

/** I contatti del telefono, letti solo quando l'utente chiede di completare la rubrica. */
@CapacitorPlugin(name = "Contacts", permissions = @Permission(alias = "contacts", strings = { Manifest.permission.READ_CONTACTS }))
public class ContactsPlugin extends Plugin {

    @PluginMethod
    public void list(PluginCall call) {
        if (getPermissionState("contacts") == PermissionState.GRANTED) send(call);
        else requestPermissionForAlias("contacts", call, "asked");
    }

    @PermissionCallback
    private void asked(PluginCall call) {
        if (getPermissionState("contacts") == PermissionState.GRANTED) send(call);
        else call.reject("Permesso negato", "DENIED");
    }

    private void send(PluginCall call) {
        new Thread(() -> {
            try {
                call.resolve(new JSObject().put("contacts", read(getContext().getContentResolver())));
            } catch (RuntimeException e) {
                call.reject("Contatti non letti", e);
            }
        }).start();
    }

    static JSArray read(ContentResolver r) {
        Map<Long, JSObject> people = new LinkedHashMap<>();
        String[] columns = { Data.CONTACT_ID, Data.DISPLAY_NAME, Data.MIMETYPE, Data.DATA1 };
        String where = Data.MIMETYPE + " IN (?, ?)";
        String[] types = { Phone.CONTENT_ITEM_TYPE, Email.CONTENT_ITEM_TYPE };
        try (Cursor c = r.query(Data.CONTENT_URI, columns, where, types, Data.DISPLAY_NAME)) {
            while (c != null && c.moveToNext()) {
                String name = c.getString(1), value = c.getString(3);
                if (value == null) continue;
                JSObject p = people.computeIfAbsent(c.getLong(0), (id) ->
                    new JSObject().put("name", name == null ? "" : name).put("phones", new JSArray()).put("emails", new JSArray()));
                ((JSArray) p.opt(Phone.CONTENT_ITEM_TYPE.equals(c.getString(2)) ? "phones" : "emails")).put(value);
            }
        }
        JSArray out = new JSArray();
        for (JSObject p : people.values()) out.put(p);
        return out;
    }
}
