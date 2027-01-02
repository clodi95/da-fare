package app.dafare.todo;

import static org.junit.Assert.*;

import android.app.*;
import android.content.Intent;
import android.os.PowerManager;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.*;
import org.robolectric.android.controller.ServiceController;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowPowerManager;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 26, 31, 35 })
public class FileWorkTest {

    Application app = RuntimeEnvironment.getApplication();
    NotificationManager all = app.getSystemService(NotificationManager.class);

    Notification shown(int id) {
        return Shadows.shadowOf(all).getNotification(id);
    }

    @Test
    public void avanzamentoEFine() {
        Intent first = FileWorkService.intent(app, "Copio 3 file", "1 di 3", 0, 3);
        assertFalse(FileWorkService.update(app, first)); // il servizio non c'è ancora: va avviato
        ServiceController<FileWorkService> c = Robolectric.buildService(FileWorkService.class, first).create().startCommand(0, 1);
        Notification n = Shadows.shadowOf(c.get()).getLastForegroundNotification();
        assertEquals("Copio 3 file", n.extras.getString(Notification.EXTRA_TITLE));
        assertEquals(3, n.extras.getInt(Notification.EXTRA_PROGRESS_MAX));
        assertTrue((n.flags & Notification.FLAG_ONGOING_EVENT) != 0);
        assertEquals("Ferma", n.actions[0].title.toString());
        assertEquals(NotificationManager.IMPORTANCE_LOW, all.getNotificationChannel(FileWorkService.CHANNEL).getImportance());
        PowerManager.WakeLock awake = ShadowPowerManager.getLatestWakeLock();
        assertTrue(awake.isHeld());
        // gli avanzamenti cambiano la stessa notifica, senza riavviare niente
        assertTrue(FileWorkService.update(app, FileWorkService.intent(app, "Copio 3 file", "3 di 3", 2, 3)));
        assertEquals(2, shown(FileWorkService.ID).extras.getInt(Notification.EXTRA_PROGRESS));
        assertTrue(FileWorkService.update(app, FileWorkService.intent(app, "Elimino", "", 0, 0)));
        assertTrue(shown(FileWorkService.ID).extras.getBoolean(Notification.EXTRA_PROGRESS_INDETERMINATE));
        // "Ferma" non chiude il servizio: prima finisce il file in corso
        c.withIntent(new Intent(app, FileWorkService.class).setAction(FileWorkService.STOP)).startCommand(0, 2);
        assertFalse(Shadows.shadowOf(c.get()).isStoppedBySelf());
        c.destroy();
        assertFalse(awake.isHeld());
        assertFalse(FileWorkService.update(app, first));
        FileWorkService.end(app, "Operazioni finite", "Copiati 3 file.");
        assertEquals("Copiati 3 file.", shown(FileWorkService.DONE).extras.getString(Notification.EXTRA_TEXT));
        assertTrue((shown(FileWorkService.DONE).flags & Notification.FLAG_AUTO_CANCEL) != 0);
    }

    @Test
    public void tempoScaduto() {
        ServiceController<FileWorkService> c = Robolectric.buildService(FileWorkService.class, FileWorkService.intent(app, "Copio", "", 0, 0)).create().startCommand(0, 1);
        c.get().onTimeout(1, 1);
        assertTrue(Shadows.shadowOf(c.get()).isStoppedBySelf());
        c.destroy();
    }
}
