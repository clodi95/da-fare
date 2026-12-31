package app.dafare.todo;

import static org.junit.Assert.*;

import android.app.Application;
import android.app.Notification;
import android.app.Person;
import android.content.Intent;
import android.os.Process;
import android.service.notification.StatusBarNotification;
import java.util.Set;
import org.json.JSONArray;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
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
        assertFalse(store.add("k", "p", "P", "t", "x", 5, 1000) && store.add("k", "p", "P", "t", "x", 5, 1000 + 2 * ArrivalStore.REPEAT));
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
        store.add("v", "p", "P", "vecchia", null, 1, now - ArrivalStore.KEEP - 1);
        for (int i = 0; i < ArrivalStore.MAX + 5; i++) store.add("k" + i, "p", "P", "n" + i, null, i, now);
        assertEquals(ArrivalStore.MAX, list().length());
        JSONArray one = new JSONArray().put(list().getJSONObject(0));
        store.remove(Set.of(one.getJSONObject(0).getString("id")), now);
        assertEquals(ArrivalStore.MAX - 1, list().length());
        store.putBack(one, now);
        assertEquals(ArrivalStore.MAX, list().length());
        assertTrue(new java.io.File(app.getNoBackupFilesDir(), "arrivi.json").exists());
    }

    @Test
    public void dichiaratoNelManifest() {
        Intent i = new Intent("android.service.notification.NotificationListenerService").setPackage(app.getPackageName());
        var found = app.getPackageManager().queryIntentServices(i, 0);
        assertEquals(1, found.size());
        assertEquals("android.permission.BIND_NOTIFICATION_LISTENER_SERVICE", found.get(0).serviceInfo.permission);
    }
}
