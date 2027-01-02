package app.dafare.todo;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/** Tiene viva l'app mentre lavora sui file, con una notifica fissa che mostra l'avanzamento. */
public class FileWorkService extends Service {

    static final String CHANNEL = "file", STOP = "app.dafare.todo.FERMA";
    static final int ID = 2_000_000_001, DONE = 2_000_000_002; // lontani da quelli dei todo
    private static FileWorkService live;
    private PowerManager.WakeLock awake;

    static Intent intent(Context c, String title, String text, int done, int total) {
        return new Intent(c, FileWorkService.class).putExtra("title", title).putExtra("text", text).putExtra("done", done).putExtra("total", total);
    }

    /** Vero se il servizio c'era già e la notifica è aggiornata. */
    static boolean update(Context c, Intent i) {
        if (live == null) return false;
        manager(c).notify(ID, build(c, i));
        live.stayAwake();
        return true;
    }

    static void end(Context c, String title, String text) {
        c.stopService(new Intent(c, FileWorkService.class));
        if (title == null) return;
        channel(c);
        manager(c).notify(DONE, new NotificationCompat.Builder(c, CHANNEL).setSmallIcon(R.drawable.ic_stat_todo).setColor(0xFF2B4BD6)
            .setContentTitle(title).setContentText(text).setStyle(new NotificationCompat.BigTextStyle().bigText(text)).setContentIntent(open(c)).setAutoCancel(true).build());
    }

    private static NotificationManager manager(Context c) {
        return c.getSystemService(NotificationManager.class);
    }

    private static void channel(Context c) {
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Operazioni sui file", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("Avanzamento di copie, spostamenti e sincronizzazioni, senza suono");
        manager(c).createNotificationChannel(ch);
    }

    private static PendingIntent open(Context c) {
        return PendingIntent.getActivity(c, ID, new Intent(c, MainActivity.class).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static Notification build(Context c, Intent i) {
        int done = i.getIntExtra("done", 0), total = i.getIntExtra("total", 0);
        return new NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_todo)
            .setColor(0xFF2B4BD6)
            .setContentTitle(i.getStringExtra("title"))
            .setContentText(i.getStringExtra("text"))
            .setProgress(total, Math.min(done, total), total <= 0)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(open(c))
            .addAction(0, "Ferma", PendingIntent.getService(c, ID, new Intent(c, FileWorkService.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT))
            .build();
    }

    @Override
    public int onStartCommand(Intent i, int flags, int start) {
        if (i == null || STOP.equals(i.getAction())) {
            FileWorkPlugin.stopped();
            if (live == null) stopSelf();
            return START_NOT_STICKY;
        }
        channel(this);
        manager(this).cancel(DONE);
        ServiceCompat.startForeground(this, ID, build(this, i), Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC : 0);
        live = this;
        stayAwake();
        return START_NOT_STICKY;
    }

    /** A schermo spento il telefono si addormenterebbe a metà. Dura al massimo 10 minuti dall'ultimo avanzamento. */
    private void stayAwake() {
        if (awake == null) {
            awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "dafare:file");
            awake.setReferenceCounted(false);
        }
        awake.acquire(10 * 60_000L);
    }

    /** Android 15: dopo 6 ore in un giorno il servizio deve fermarsi. */
    @Override
    public void onTimeout(int start, int type) {
        stopSelf();
    }

    @Override
    public void onTaskRemoved(Intent i) {
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (live == this) live = null;
        if (awake != null && awake.isHeld()) awake.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent i) {
        return null;
    }
}
