package app.dafare.todo;

import android.app.Notification;
import android.app.Person;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.provider.Telephony;
import android.service.notification.StatusBarNotification;
import android.telecom.TelecomManager;
import android.telephony.PhoneNumberUtils;
import android.telephony.TelephonyManager;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Il ripiego quando il collegamento della notifica non c'è più: un indirizzo che si può salvare.
 * { kind, tel?, link? }. Se manca il numero, la parte web lo cerca nella rubrica per nome.
 * Nessuno di questi manda messaggi o fa partire chiamate.
 */
final class Place {

    static final String FAIREMAIL = "eu.faircode.email", MESSAGE = "message://email.faircode.eu/link/#";

    private Place() {}

    static JSONObject of(Context c, StatusBarNotification n) {
        try {
            String pkg = n.getPackageName();
            Bundle x = n.getNotification().extras;
            if (pkg.equals(FAIREMAIL)) {
                // NotificationHelper.java di FairEmail: l'id della mail, negativo se non è ancora scaricata. 0 è il riepilogo.
                long id = Math.abs(x.getLong("id", 0));
                return id == 0 || n.getTag() == null || !n.getTag().startsWith("unseen.") ? null : new JSONObject().put("kind", "mail").put("link", MESSAGE + id);
            }
            String kind = kind(c, pkg);
            if (kind == null || x.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION)) return null;
            JSONObject out = new JSONObject().put("kind", kind);
            String tel = kind.equals("cal") ? null : number(x);
            return tel == null ? out : out.put("tel", tel);
        } catch (JSONException | RuntimeException e) { // extra di un'altra app: mai fermare la lettura
            return null;
        }
    }

    private static String kind(Context c, String pkg) {
        switch (pkg) {
            case "com.whatsapp": case "com.whatsapp.w4b": return "wa";
            case "com.google.android.calendar": case "com.samsung.android.calendar": return "cal";
            case "com.android.server.telecom": return "tel";
            default:
        }
        if (pkg.equals(Telephony.Sms.getDefaultSmsPackage(c))) return "sms";
        TelecomManager t = c.getSystemService(TelecomManager.class);
        return t != null && pkg.equals(t.getDefaultDialerPackage()) ? "tel" : null;
    }

    /** Il numero scritto nella notifica, solo se è uno. */
    @SuppressWarnings("deprecation")
    private static String number(Bundle x) {
        List<Object> people = new ArrayList<>();
        Parcelable[] messages = x.getParcelableArray(Notification.EXTRA_MESSAGES);
        if (messages != null && messages.length > 0 && messages[messages.length - 1] instanceof Bundle) people.add(((Bundle) messages[messages.length - 1]).get("sender_person"));
        if (Build.VERSION.SDK_INT >= 28 && x.getParcelableArrayList(Notification.EXTRA_PEOPLE_LIST) != null) people.addAll(x.getParcelableArrayList(Notification.EXTRA_PEOPLE_LIST));
        Set<String> found = new HashSet<>();
        for (Object p : people) {
            String uri = Build.VERSION.SDK_INT >= 28 && p instanceof Person ? ((Person) p).getUri() : null;
            if (uri != null && uri.startsWith("tel:")) found.add(Uri.decode(uri.substring(4)));
        }
        return found.size() == 1 ? found.iterator().next() : null;
    }

    /** null se non si può comporre: per esempio WhatsApp con un numero senza prefisso di cui non si conosce il Paese. */
    static Intent intent(Context c, String kind, String pkg, String tel, String link, long at) {
        switch (kind) {
            case "mail": return link == null || !link.startsWith(MESSAGE) ? null : new Intent(Intent.ACTION_VIEW, Uri.parse(link)).setPackage(FAIREMAIL);
            case "cal": return new Intent(Intent.ACTION_VIEW, Uri.parse("content://com.android.calendar/time/" + at)).setPackage(pkg);
            case "sms": return tel == null ? null : new Intent(Intent.ACTION_SENDTO, Uri.fromParts("smsto", tel, null));
            case "tel": return tel == null ? null : new Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", tel, null));
            case "wa": {
                TelephonyManager t = c.getSystemService(TelephonyManager.class);
                String full = tel == null ? null : PhoneNumberUtils.formatNumberToE164(tel.trim().startsWith("00") ? "+" + tel.trim().substring(2) : tel, t == null ? "" : t.getSimCountryIso().toUpperCase(Locale.ROOT));
                return full == null ? null : new Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/" + full.substring(1))).setPackage(pkg);
            }
            default: return null;
        }
    }
}
