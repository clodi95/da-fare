package app.dafare.todo;

import android.Manifest;
import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import android.provider.ContactsContract.CommonDataKinds.Email;
import android.provider.ContactsContract.CommonDataKinds.Phone;
import android.provider.ContactsContract.Contacts;
import android.provider.ContactsContract.Data;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONException;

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

    /** La foto di un contatto, in base64. */
    @PluginMethod
    public void photo(PluginCall call) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            call.reject("Permesso negato", "DENIED");
            return;
        }
        String key = call.getString("key", "");
        new Thread(() -> {
            try {
                call.resolve(new JSObject().put("data", image(getContext().getContentResolver(), key)));
            } catch (IOException | RuntimeException e) {
                call.reject("Foto non letta", e);
            }
        }).start();
    }

    /** Senza chiedere il permesso: quale foto ha ora ogni contatto. Serve ad accorgersi se cambia. */
    @PluginMethod
    public void photos(PluginCall call) throws JSONException {
        List<String> keys = call.getArray("keys", new JSArray()).toList();
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            call.resolve(new JSObject().put("granted", false));
            return;
        }
        new Thread(() -> {
            try {
                call.resolve(new JSObject().put("granted", true).put("photos", signs(getContext().getContentResolver(), keys)));
            } catch (RuntimeException e) {
                call.reject("Contatti non letti", e);
            }
        }).start();
    }

    /** Cambia ogni volta che si modifica il contatto: la data serve alle foto piccole, che tengono lo stesso indirizzo. */
    static JSObject signs(ContentResolver r, List<String> keys) {
        JSObject out = new JSObject();
        for (String key : keys) {
            Uri contact = contact(r, key); // trova il contatto anche se la sua chiave nel frattempo è cambiata
            if (contact == null) continue;
            try (Cursor c = r.query(contact, new String[] { Contacts.PHOTO_URI, Contacts.CONTACT_LAST_UPDATED_TIMESTAMP }, null, null, null)) {
                if (c != null && c.moveToFirst() && c.getString(0) != null) out.put(key, c.getString(0) + " " + c.getLong(1));
            }
        }
        return out;
    }

    private static Uri contact(ContentResolver r, String key) {
        return Contacts.lookupContact(r, Uri.withAppendedPath(Contacts.CONTENT_LOOKUP_URI, Uri.encode(key)));
    }

    static String image(ContentResolver r, String key) throws IOException {
        Uri contact = contact(r, key);
        if (contact == null) return null;
        try (InputStream in = Contacts.openContactPhotoInputStream(r, contact, true)) {
            if (in == null) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] part = new byte[16384];
            for (int n; (n = in.read(part)) > 0; ) out.write(part, 0, n);
            return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
        }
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
        String[] columns = { Data.CONTACT_ID, Data.DISPLAY_NAME, Data.MIMETYPE, Data.DATA1, Data.LOOKUP_KEY };
        String where = Data.MIMETYPE + " IN (?, ?)";
        String[] types = { Phone.CONTENT_ITEM_TYPE, Email.CONTENT_ITEM_TYPE };
        try (Cursor c = r.query(Data.CONTENT_URI, columns, where, types, Data.DISPLAY_NAME)) {
            while (c != null && c.moveToNext()) {
                String name = c.getString(1), value = c.getString(3);
                if (value == null) continue;
                JSObject p = people.computeIfAbsent(c.getLong(0), (id) ->
                    new JSObject().put("name", name == null ? "" : name).put("phones", new JSArray()).put("emails", new JSArray()).put("key", c.getString(4)));
                ((JSArray) p.opt(Phone.CONTENT_ITEM_TYPE.equals(c.getString(2)) ? "phones" : "emails")).put(value);
            }
        }
        JSArray out = new JSArray();
        for (JSObject p : people.values()) out.put(p);
        return out;
    }
}
