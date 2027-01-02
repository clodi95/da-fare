package app.dafare.immagini;

import android.app.Application;
import android.os.Handler;
import android.os.Looper;
import java.io.File;

public class App extends Application {

    @Override
    public void onCreate() {
        super.onCreate();
        // Pulizia dei file già consegnati, dopo l'avvio per non rallentarlo.
        new Handler(Looper.getMainLooper()).postDelayed(() -> new Thread(() -> {
            long now = System.currentTimeMillis();
            Files.expire(new File(getCacheDir(), "pronti"), now - 24 * 3600_000L);
            Files.expire(new File(getCacheDir(), "lavoro"), now - 24 * 3600_000L);
        }).start(), 4000);
    }
}
