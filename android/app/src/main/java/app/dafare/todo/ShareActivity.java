package app.dafare.todo;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;
import android.widget.Toast;
import java.util.UUID;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Riceve il testo condiviso da un'altra app (per esempio un'email da FairEmail) e lo mette da parte,
 * senza aprire l'app: così si resta nella posta. app.js lo trasforma in un todo da confermare.
 */
public class ShareActivity extends Activity {

    private static final int MAX_TEXT = 60_000;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent i = getIntent();
        if (savedInstanceState == null && Intent.ACTION_SEND.equals(i.getAction())) save(i);
        finish();
    }

    private void save(Intent i) {
        String subject = string(i.getCharSequenceExtra(Intent.EXTRA_SUBJECT));
        String text = string(i.getCharSequenceExtra(Intent.EXTRA_TEXT));
        String[] from = i.getStringArrayExtra(Intent.EXTRA_EMAIL);
        boolean ok = false;
        if (subject != null || text != null) {
            try {
                String json = new JSONObject()
                    .put("subject", subject)
                    .put("text", text)
                    .put("from", from != null && from.length > 0 ? from[0] : null)
                    .toString();
                ok = getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE)
                    .edit()
                    .putString("inbox-" + UUID.randomUUID(), json)
                    .commit();
            } catch (JSONException e) {
                Log.e("DaFare", "Condivisione non salvata", e);
            }
        }
        String msg = ok ? "Aggiunta in Da fare, sezione Da confermare" : "Da fare: non c’è testo da aggiungere";
        Toast.makeText(getApplicationContext(), msg, Toast.LENGTH_LONG).show();
    }

    private static String string(CharSequence s) {
        if (s == null || s.toString().trim().isEmpty()) return null;
        return s.length() > MAX_TEXT ? s.toString().substring(0, MAX_TEXT) : s.toString();
    }
}
