package app.dafare.todo;

import android.os.Bundle;
import android.util.Log;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.ServerPath;
import java.io.File;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FileOpenPlugin.class);
        registerPlugin(ArrivalsPlugin.class);
        registerPlugin(UpdatePlugin.class);
        registerPlugin(ContactsPlugin.class);
        registerPlugin(LocalNetPlugin.class);
        registerPlugin(DeviceFilesPlugin.class);
        try {
            UpdatePlugin.updates = WebUpdate.of(getApplicationContext());
            File web = UpdatePlugin.updates.choose();
            if (web != null) bridgeBuilder.setServerPath(new ServerPath(ServerPath.PathType.BASE_PATH, web.getPath()));
        } catch (Exception e) {
            Log.e("DaFare", "Aggiornamenti non disponibili", e);
        }
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
