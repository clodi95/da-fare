package app.dafare.todo;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

import android.app.AlarmManager;
import android.app.Application;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import com.capacitorjs.plugins.localnotifications.*;
import com.getcapacitor.CapConfig;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowAlarmManager;

/** Consegna al plugin vero le notifiche prodotte dall'app (payloads.json, da test/native.mjs). */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 31, 34, 35 })
public class NotificationsTest {

    Application app;
    NotificationManager nm;
    NotificationStorage storage;
    LocalNotification pin, reminder, nudge;
    JSONObject pinJson;

    @Before
    public void setUp() throws Exception {
        app = RuntimeEnvironment.getApplication();
        nm = app.getSystemService(NotificationManager.class);
        for (String c : new String[] { "scadenze", "fissati", "promemoria" }) nm.createNotificationChannel(new NotificationChannel(c, c, 4));
        storage = new NotificationStorage(app);
        String raw = new String(getClass().getResourceAsStream("/payloads.json").readAllBytes(), StandardCharsets.UTF_8);
        JSObject all = new JSObject(raw);
        storage.writeActionGroup(NotificationAction.Companion.buildTypes(new JSArray(all.getJSONArray("types").toString())));
        pinJson = all.getJSONObject("pin");
        JSONObject r = all.getJSONObject("reminder");
        r.getJSONObject("schedule").put("at", "2099-01-02T08:30:00.000Z");
        pin = LocalNotification.Companion.buildNotificationFromJSObject(JSObject.fromJSONObject(pinJson));
        reminder = LocalNotification.Companion.buildNotificationFromJSObject(JSObject.fromJSONObject(r));
        JSONObject u = all.getJSONObject("nudge");
        u.getJSONObject("schedule").put("at", "2099-01-03T08:30:00.000Z");
        nudge = LocalNotification.Companion.buildNotificationFromJSObject(JSObject.fromJSONObject(u));
        ShadowAlarmManager.setCanScheduleExactAlarms(true);
    }

    void schedule(LocalNotification n) {
        new LocalNotificationManager(storage, null, app, CapConfig.loadDefault(app)).schedule(null, List.of(n));
        storage.appendNotifications(List.of(n));
    }

    ShadowAlarmManager alarms() {
        return shadowOf((AlarmManager) app.getSystemService(Context.ALARM_SERVICE));
    }

    void assertPinShown() {
        Notification n = shadowOf(nm).getNotification(pin.getId());
        assertNotNull(n);
        assertEquals("fissati", n.getChannelId());
        assertTrue((n.flags & Notification.FLAG_ONGOING_EVENT) != 0);
        assertEquals("Fatto", n.actions[0].title.toString());
        assertEquals("Togli", n.actions[1].title.toString());
    }

    @Test
    public void todoFissato() {
        schedule(pin);
        assertPinShown();
    }

    @Test
    public void avvisoAllaScadenza() {
        schedule(reminder);
        assertNull(shadowOf(nm).getNotification(reminder.getId()));
        ShadowAlarmManager.ScheduledAlarm a = alarms().getScheduledAlarms().get(0);
        assertEquals(java.time.Instant.parse("2099-01-02T08:30:00Z").toEpochMilli(), a.getTriggerAtMs());
        assertEquals(AlarmManager.RTC_WAKEUP, a.getType());
        assertTrue(a.isAllowWhileIdle());
        new TimedNotificationPublisher().onReceive(app, shadowOf(a.operation).getSavedIntent());
        Notification n = shadowOf(nm).getNotification(reminder.getId());
        assertEquals("Comprare il latte", n.extras.getString(Notification.EXTRA_TITLE));
        assertEquals("scadenze", n.getChannelId());
        assertEquals("Tra 10 minuti", n.actions[1].title.toString());
    }

    @Test
    public void promemoria() {
        // Id negativo: il plugin deve accettarlo, e tenerlo distinto dall'avviso di scadenza, anche dopo un riavvio.
        storage.appendNotifications(List.of(reminder, nudge));
        new LocalNotificationRestoreReceiver().onReceive(app, new Intent(Intent.ACTION_BOOT_COMPLETED));
        assertEquals(2, alarms().getScheduledAlarms().size());
        ShadowAlarmManager.ScheduledAlarm a = alarms().getScheduledAlarms().stream().filter((x) -> x.getTriggerAtMs() == java.time.Instant.parse("2099-01-03T08:30:00Z").toEpochMilli()).findFirst().get();
        new TimedNotificationPublisher().onReceive(app, shadowOf(a.operation).getSavedIntent());
        assertTrue(nudge.getId() < 0);
        Notification n = shadowOf(nm).getNotification(nudge.getId());
        assertEquals("Chiamare Anna", n.extras.getString(Notification.EXTRA_TITLE));
        assertEquals("promemoria", n.getChannelId());
        assertEquals("Tra 10 minuti", n.actions[1].title.toString());
    }

    @Test
    public void dopoIlRiavvio() {
        storage.appendNotifications(List.of(reminder));
        app.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE).edit().putString("pins", new JSONArray().put(pinJson).toString()).commit();
        new BootReceiver().onReceive(app, new Intent(Intent.ACTION_BOOT_COMPLETED));
        new LocalNotificationRestoreReceiver().onReceive(app, new Intent(Intent.ACTION_BOOT_COMPLETED));
        assertPinShown();
        assertEquals(1, alarms().getScheduledAlarms().size());
    }

    @Test
    public void emailCondivisa() throws Exception {
        Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, "Preventivo")
            .putExtra(Intent.EXTRA_TEXT, "Mi confermi?").putExtra(Intent.EXTRA_EMAIL, new String[] { "anna@example.com" });
        assertTrue(org.robolectric.Robolectric.buildActivity(ShareActivity.class, i).create().get().isFinishing());
        var all = app.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE).getAll();
        assertEquals(1, all.size());
        String key = all.keySet().iterator().next();
        assertTrue(key.startsWith("inbox-"));
        JSONObject o = new JSONObject((String) all.get(key));
        assertEquals("Preventivo", o.getString("subject"));
        assertEquals("Mi confermi?", o.getString("text"));
        assertEquals("anna@example.com", o.getString("from"));
        assertTrue(org.robolectric.shadows.ShadowToast.getTextOfLatestToast().contains("Da confermare"));
    }
}
