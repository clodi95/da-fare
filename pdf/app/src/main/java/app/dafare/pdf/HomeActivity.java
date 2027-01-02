package app.dafare.pdf;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.*;

/** Quando si apre dall'icona: scegliere un PDF, o riprenderne uno recente. */
public class HomeActivity extends Activity {

    private static final int PICK = 1, MAX = 8;
    private Ui ui;
    private LinearLayout recent, update;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        ui = new Ui(this, null);
        recent = ui.column();
        update = ui.column();
        LinearLayout all = ui.column(
            ui.label("Da fare PDF", 34, ui.ink, true),
            ui.gap(ui.label("Ruota, ritaglia, riordina, annota, estrai ed elimina pagine, riconosci il testo. I file restano sul telefono.", 17, ui.soft, false), 0, 6, 0, 22),
            ui.gap(ui.button("Apri un PDF", true, (v) -> pick()), 0, 0, 0, 28), recent, ui.gap(update, 0, 20, 0, 0));
        all.setPadding(ui.dp(20), ui.dp(28), ui.dp(20), ui.dp(28));
        ScrollView s = new ScrollView(this);
        s.addView(all);
        s.setClipToPadding(false);
        setContentView(s);
        ui.window(s);
    }

    @Override
    protected void onResume() {
        super.onResume();
        showUpdate("");
        Update.look(this, () -> showUpdate(""));
        recent.removeAllViews();
        List<String[]> l = list(this);
        if (l.isEmpty()) return;
        recent.addView(ui.gap(ui.label("Recenti", 16, ui.soft, true), 4, 0, 0, 8));
        for (String[] f : l) {
            TextView t = ui.label(f[1], 17, ui.ink, false);
            t.setGravity(Gravity.CENTER_VERTICAL);
            t.setMinHeight(ui.dp(56));
            t.setPadding(ui.dp(16), ui.dp(8), ui.dp(16), ui.dp(8));
            t.setBackground(ui.touch(ui.panel, 14));
            t.setOnClickListener((v) -> open(Uri.parse(f[0])));
            recent.addView(ui.gap(t, 0, 0, 0, 8));
        }
    }

    /** La versione installata, e quella nuova se c'è. */
    private void showUpdate(String said) {
        String fresh = Update.fresh(this), mine = Update.mine(this).versionName;
        update.removeAllViews();
        update.addView(ui.gap(ui.label("Aggiornamenti", 16, ui.soft, true), 4, 0, 0, 8));
        LinearLayout card = ui.column(ui.label(fresh == null ? "Versione " + mine : "C'è la versione " + fresh, 17, ui.ink, true));
        String note = !said.isEmpty() ? said : fresh == null ? "" : "Hai la " + mine + ". Si scarica nel browser: poi aprila e installala sopra questa.";
        if (!note.isEmpty()) card.addView(ui.gap(ui.label(note, 15, ui.soft, false), 0, 4, 0, 0));
        card.addView(ui.gap(fresh != null ? ui.button("Scarica APK", true, (v) -> Update.download(this)) : ui.button("Cerca aggiornamenti", false, (v) -> {
            showUpdate("Cerco…");
            Update.ask(this, (ok) -> showUpdate(!ok ? "Non riesco a controllare. Sei in rete?" : Update.fresh(this) == null ? "È l'ultima." : ""));
        }), 0, 12, 0, 0));
        card.setPadding(ui.dp(16), ui.dp(14), ui.dp(16), ui.dp(14));
        card.setBackground(ui.touch(ui.panel, 14));
        update.addView(card);
    }

    private void pick() {
        try {
            startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/pdf"), PICK);
        } catch (ActivityNotFoundException e) {
            ui.dialog().setMessage("Su questo telefono non c'è un selettore di file. Apri il PDF da un'altra app con Condividi.").setPositiveButton("Ho capito", null).show();
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code != PICK || result != RESULT_OK || data == null || data.getData() == null) return;
        Uri u = data.getData();
        try {
            getContentResolver().takePersistableUriPermission(u, data.getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION));
            remember(u);
        } catch (SecurityException ignored) {} // si apre lo stesso, ma non resta tra i recenti
        open(u);
    }

    private void open(Uri u) {
        startActivity(new Intent(Intent.ACTION_EDIT).setClass(this, EditActivity.class).setDataAndType(u, "application/pdf"));
    }

    private void remember(Uri u) {
        List<String[]> l = list(this);
        l.removeIf((f) -> f[0].equals(u.toString()));
        l.add(0, new String[] { u.toString(), Source.nameOf(this, u) });
        while (l.size() > MAX) {
            String[] old = l.remove(l.size() - 1);
            try {
                getContentResolver().releasePersistableUriPermission(Uri.parse(old[0]), Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            } catch (SecurityException ignored) {}
        }
        save(l);
    }

    private void save(List<String[]> l) {
        StringBuilder s = new StringBuilder();
        for (String[] f : l) s.append(f[0]).append('\t').append(f[1].replaceAll("[\\t\\n]", " ")).append('\n');
        prefs(this).edit().putString("recenti", s.toString()).apply();
    }

    private static List<String[]> list(Activity c) {
        List<String[]> l = new ArrayList<>();
        for (String s : prefs(c).getString("recenti", "").split("\n")) if (s.indexOf('\t') > 0) l.add(s.split("\t", 2));
        return l;
    }

    private static SharedPreferences prefs(Activity c) {
        return c.getSharedPreferences("app", MODE_PRIVATE);
    }
}
