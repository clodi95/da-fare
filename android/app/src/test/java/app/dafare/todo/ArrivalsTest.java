package app.dafare.todo;

import static org.junit.Assert.*;

import android.app.Application;
import android.app.Notification;
import android.app.PendingIntent;
import android.app.Person;
import android.content.Intent;
import android.os.Bundle;
import android.os.Process;
import android.service.notification.StatusBarNotification;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import org.robolectric.util.ReflectionHelpers;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 31, 35 })
public class ArrivalsTest {

    Application app = RuntimeEnvironment.getApplication();
    NotificationReader reader;
    ArrivalStore store;

    @Before
    public void setUp() {
        ReflectionHelpers.setStaticField(ArrivalStore.class, "instance", null);
        ReflectionHelpers.setStaticField(HistoryStore.class, "instance", null);
        store = ArrivalStore.get(app);
        reader = Robolectric.setupService(NotificationReader.class);
        store.configure(true, true, Set.of());
    }

    Notification.Builder n(String title, String text) {
        return new Notification.Builder(app, "c").setSmallIcon(1).setContentTitle(title).setContentText(text).setWhen(1000);
    }

    void post(String pkg, int id, Notification n) {
        reader.onNotificationPosted(new StatusBarNotification(pkg, pkg, id, null, 1, 1, 0, n, Process.myUserHandle(), 1));
    }

    JSONArray list() throws Exception {
        return store.list(System.currentTimeMillis());
    }

    @Test
    public void leggeSoloQuelloCheServe() throws Exception {
        post("a.posta", 1, n("Banca", "Fattura pronta").setStyle(new Notification.BigTextStyle().bigText("Fattura pronta, scade il 10")).build());
        assertEquals(1, list().length());
        assertEquals("Banca", list().getJSONObject(0).getString("title"));
        assertEquals("Fattura pronta, scade il 10", list().getJSONObject(0).getString("text"));
        assertEquals("a.posta", list().getJSONObject(0).getString("pkg"));
        assertEquals("Da fare", list().getJSONObject(0).getString("app")); // dai dati nella notifica, qui creata da questa app

        post("a.musica", 2, n("Canzone", "Artista").setOngoing(true).build());
        post("a.posta", 3, n("2 email", null).setGroup("g").setGroupSummary(true).build());
        post("a.store", 4, n("Scarico", "10%").setCategory(Notification.CATEGORY_PROGRESS).build());
        post("a.vuota", 5, new Notification.Builder(app, "c").setSmallIcon(1).build());
        post(app.getPackageName(), 6, n("Mia", "x").build());
        assertEquals(1, list().length());
    }

    @Test
    public void chatEDoppioni() throws Exception {
        Person anna = new Person.Builder().setName("Anna").build();
        Notification.MessagingStyle s = new Notification.MessagingStyle(anna).addMessage("Ciao", 1, anna).addMessage("Porti il pane?", 2, anna);
        Notification chat = n("Anna", "x").setStyle(s).build();
        post("a.chat", 1, chat);
        post("a.chat", 1, chat);
        assertEquals(1, list().length());
        assertEquals("Porti il pane?", list().getJSONObject(0).getString("text"));
        // Trasformata in todo, e poi riproposta da Android dopo un riavvio: non torna.
        store.remove(Set.of(list().getJSONObject(0).getString("id")), System.currentTimeMillis());
        ReflectionHelpers.setStaticField(ArrivalStore.class, "instance", null);
        store = ArrivalStore.get(app);
        assertFalse(store.add("k", "p", "P", "t", "x", 5, 1000, null) && store.add("k", "p", "P", "t", "x", 5, 1000 + 2 * ArrivalStore.REPEAT, null));
        post("a.chat", 1, chat);
        for (int i = 0; i < list().length(); i++) assertNotEquals("a.chat", list().getJSONObject(i).getString("pkg"));
    }

    @Test
    public void appScelte() throws Exception {
        store.configure(true, true, Set.of("a.giochi"));
        post("a.giochi", 1, n("Gioca", "x").build());
        assertEquals(0, list().length());
        store.configure(true, false, Set.of("a.giochi"));
        post("a.posta", 1, n("Email", "x").build());
        post("a.giochi", 1, n("Gioca", "x").build());
        assertEquals(1, list().length());
        store.configure(false, true, Set.of());
        post("a.posta", 1, n("Email", "y").build());
        assertEquals(1, list().length());
    }

    @Test
    public void limitiERipristino() throws Exception {
        long now = System.currentTimeMillis();
        store.add("v", "p", "P", "vecchia", null, 1, now - ArrivalStore.KEEP - 1, null);
        for (int i = 0; i < ArrivalStore.MAX + 5; i++) store.add("k" + i, "p", "P", "n" + i, null, i, now, null);
        assertEquals(ArrivalStore.MAX, list().length());
        JSONArray one = new JSONArray().put(list().getJSONObject(0));
        store.remove(Set.of(one.getJSONObject(0).getString("id")), now);
        assertEquals(ArrivalStore.MAX - 1, list().length());
        store.putBack(one, now);
        assertEquals(ArrivalStore.MAX, list().length());
        assertTrue(new java.io.File(app.getNoBackupFilesDir(), "arrivi.json").exists());
    }

    HistoryStore past() {
        return HistoryStore.get(app);
    }

    String titles(String find, List<String> group, List<String> sort) throws Exception {
        JSONArray l = past().list(find, null, group, sort, 0, 100, System.currentTimeMillis());
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < l.length(); i++) s.append(i == 0 ? "" : ",").append(l.getJSONObject(i).getString("title"));
        return s.toString();
    }

    @Test
    public void regoleDiScarto() throws Exception {
        JSONArray rules = new JSONArray("[{\"pkg\":\"a.negozio\",\"words\":\"\",\"except\":\"È spedito, ordine\",\"hide\":true},{\"pkg\":null,\"words\":\"fattura\",\"hide\":false},{\"pkg\":null,\"words\":\"sconti, saldi\",\"hide\":true}]");
        store.setRules(rules);
        post("a.negozio", 1, n("Novità", "Guarda").build()); // tutta l'app
        post("a.posta", 2, n("SALDI", "oggi").build()); // parola, qualunque app
        post("a.posta", 3, n("Fattura", "con sconti").build()); // a parità di precisione scartare vince
        assertEquals(0, list().length());
        post("a.negozio", 4, n("Pacco", "e spedito").build()); // eccezione, senza accenti
        post("a.negozio", 5, n("Fattura", "pronta").build()); // la regola con parole vale più di quella per l'app
        post("a.posta", 6, n("Ciao", "a te").build());
        assertEquals(3, list().length());
        assertFalse(Rules.discards(new JSONArray("[{\"pkg\":null,\"words\":\" , \",\"hide\":true},null,3]"), "p", "t", "x"));
    }

    @Test
    public void cronologia() throws Exception {
        long now = System.currentTimeMillis(), day = 86_400_000L;
        post("a.posta", 1, n("Prima", "x").build());
        assertEquals(0, past().count()); // spenta all'inizio
        past().configure(true, false, 30, Set.of(), now);
        store.setRules(new JSONArray("[{\"pkg\":null,\"words\":\"saldi\",\"hide\":true}]"));
        store.configure(true, true, Set.of("a.giochi"));
        post("a.posta", 1, n("Prima", "x").build());
        post("a.posta", 2, n("Dopo", "x").build());
        post("a.posta", 3, n("Saldi", "x").build());
        post("a.giochi", 4, n("Gioca", "x").build());
        assertEquals("Dopo", titles("", List.of(), List.of("recent"))); // solo quelle in arrivo
        past().configure(true, true, 30, Set.of("a.banca"), now);
        post("a.posta", 3, n("Saldi", "x").build());
        post("a.posta", 3, n("Saldi", "x").build());
        post("a.giochi", 4, n("Gioca", "x").build());
        post("a.banca", 5, n("Codice", "123").build());
        assertEquals("Dopo,Saldi,Gioca", titles("", List.of("outcome"), List.of("recent")));
        assertEquals(3, list().length()); // in "In arrivo" non cambia nulla: Prima, Dopo, Codice
        // lo stesso id dappertutto, così l'esito si aggiorna
        String id = list().getJSONObject(1).getString("id");
        past().mark(Set.of(id), "todo");
        assertEquals("todo", past().list("dopo", null, List.of(), List.of(), 0, 9, now).getJSONObject(0).getString("outcome"));
        // vecchie: si tolgono da sole, o mai
        past().configure(true, true, 0, Set.of(), now);
        past().add(null, "k", "a.b", "Àncora", "vecchia", null, 1, now - 400 * day, "esclusa", null);
        assertEquals(4, past().count());
        assertEquals(1, past().olderThan(365, now));
        past().configure(true, true, 365, Set.of(), now);
        assertEquals(3, past().count());
        JSONArray gone = past().list("saldi", null, List.of(), List.of(), 0, 9, now);
        past().forget(List.of(gone.getJSONObject(0).getString("id")));
        assertEquals(2, past().count());
        past().restore(gone);
        assertEquals(gone.toString(), past().list("saldi", null, List.of(), List.of(), 0, 9, now).toString());
        past().forgetAll("a.posta");
        assertEquals("Gioca", titles("", List.of(), List.of()));
        past().forgetAll(null);
        assertEquals(0, past().count());
    }

    @Test
    public void ordineERicerca() throws Exception {
        long now = System.currentTimeMillis(), day = 86_400_000L;
        past().configure(true, true, 0, Set.of(), now);
        past().add("1", "1", "p.z", "Zeta", "b", "Perché no", 1, now - day, "arrivo", null);
        past().add("2", "2", "p.a", "àlfa", "C", null, 2, now - 3, "arrivo", null);
        past().add("3", "3", "p.z", "Zeta", "a", "x", 3, now - 2, "arrivo", null);
        past().add("4", "4", "p.a", "àlfa", "d", "x", 4, now - day - 5, "arrivo", null);
        assertEquals("C,d,a,b", titles("", List.of("app"), List.of("recent")));
        assertEquals("d,C,b,a", titles("", List.of("app", "day"), List.of("old")));
        assertEquals("C,a,d,b", titles("", List.of("day", "app"), List.of("title")));
        assertEquals("a,b,C,d", titles("", List.of(), List.of("title", "recent")));
        assertEquals("b", titles("no PERCHE", List.of(), List.of("recent")));
        assertEquals(2, past().total("", "p.a"));
        assertEquals("", titles("' OR 1=1", List.of("x; DROP TABLE n"), List.of()));
        assertEquals(4, past().count());
    }

    @Test
    public void collegamenti() throws Exception {
        Intent to = new Intent("prova").setClassName(app, MainActivity.class.getName());
        PendingIntent p = PendingIntent.getActivity(app, 1, to, PendingIntent.FLAG_IMMUTABLE);
        post("a.posta", 1, n("Email", "x").setContentIntent(p).build());
        String id = list().getJSONObject(0).getString("id");
        assertTrue(NotificationLinks.open(app, id));
        assertEquals("prova", Shadows.shadowOf(app).getNextStartedActivity().getAction());
        // dopo un riavvio Android ripropone quelle ancora nella tendina: il collegamento torna, anche se è già un todo
        store.remove(Set.of(id), System.currentTimeMillis());
        ((Map<?, ?>) ReflectionHelpers.getStaticField(NotificationLinks.class, "LINKS")).clear();
        assertFalse(NotificationLinks.open(app, id));
        post("a.posta", 1, n("Email", "x").setContentIntent(p).build());
        assertEquals(0, list().length());
        assertTrue(NotificationLinks.has(id));
        p.cancel();
        assertFalse(NotificationLinks.open(app, id));
        assertFalse(NotificationLinks.has(id));
    }

    JSONObject place(String pkg, String tag, Notification.Builder b) {
        return Place.of(app, new StatusBarNotification(pkg, pkg, 1, tag, 1, 0, 0, b.build(), Process.myUserHandle(), 1));
    }

    String uri(JSONObject p, String pkg, String tel) {
        Intent i = Place.intent(app, p.optString("kind"), pkg, tel, p.optString("link", null), 5);
        return i == null ? null : i.getAction().replace("android.intent.action.", "") + " " + i.getData() + " " + i.getPackage();
    }

    @Test
    public void ripieghi() throws Exception {
        Bundle id = new Bundle();
        id.putLong("id", -42);
        JSONObject mail = place(Place.FAIREMAIL, "unseen.0.42", n("Anna", "Ciao").addExtras(id));
        assertEquals("VIEW message://email.faircode.eu/link/#42 eu.faircode.email", uri(mail, Place.FAIREMAIL, null));
        assertEquals(null, place(Place.FAIREMAIL, "unseen.0.0", n("2 nuovi", "x")));
        assertEquals(null, Place.intent(app, "mail", Place.FAIREMAIL, null, "https://altro.example", 5));
        JSONObject wa = place("com.whatsapp", null, n("Anna", "Ciao"));
        assertEquals("{\"kind\":\"wa\"}", wa.toString());
        assertEquals("VIEW https://wa.me/41791234567 com.whatsapp", uri(wa, "com.whatsapp", "+41 79 123 45 67"));
        assertEquals("VIEW https://wa.me/41791234567 com.whatsapp", uri(wa, "com.whatsapp", "0041 79 123 45 67"));
        assertEquals(null, uri(wa, "com.whatsapp", "079 123 45 67")); // senza SIM non si sa il Paese
        Shadows.shadowOf(app.getSystemService(android.telephony.TelephonyManager.class)).setSimCountryIso("ch");
        assertEquals("VIEW https://wa.me/41791234567 com.whatsapp", uri(wa, "com.whatsapp", "079 123 45 67"));
        Person anna = new Person.Builder().setName("Anna").setUri("tel:+41791234567").build();
        Notification.MessagingStyle chat = new Notification.MessagingStyle(new Person.Builder().setName("Io").build()).addMessage("Ciao", 1, anna);
        assertEquals("+41791234567", place("com.whatsapp", null, n("Anna", "x").setStyle(chat)).getString("tel"));
        assertEquals(null, place("com.whatsapp", null, n("Gruppo", "x").setStyle(chat.setConversationTitle("Gruppo").setGroupConversation(true))));
        assertEquals("VIEW content://com.android.calendar/time/5 com.google.android.calendar", uri(place("com.google.android.calendar", null, n("Riunione", "10")), "com.google.android.calendar", null));
        assertEquals("SENDTO smsto:079%20123 null", uri(new JSONObject().put("kind", "sms"), "a", "079 123"));
        assertEquals("DIAL tel:079%20123 null", uri(new JSONObject().put("kind", "tel"), "a", "079 123"));
        assertEquals(null, uri(new JSONObject().put("kind", "sms"), "a", null));
        assertEquals(null, place("a.posta", null, n("Anna", "x")));
    }

    @Test
    public void dichiaratoNelManifest() {
        Intent i = new Intent("android.service.notification.NotificationListenerService").setPackage(app.getPackageName());
        var found = app.getPackageManager().queryIntentServices(i, 0);
        assertEquals(1, found.size());
        assertEquals("android.permission.BIND_NOTIFICATION_LISTENER_SERVICE", found.get(0).serviceInfo.permission);
    }
}
