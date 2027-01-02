package app.dafare.todo;

import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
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
        registerPlugin(VideoPlugin.class);
        registerPlugin(PdfEditPlugin.class);
        registerPlugin(ImgEditPlugin.class);
        registerPlugin(FileWorkPlugin.class);
        registerPlugin(DavPlugin.class);
        try {
            UpdatePlugin.updates = WebUpdate.of(getApplicationContext());
            File web = UpdatePlugin.updates.choose();
            if (web != null) bridgeBuilder.setServerPath(new ServerPath(ServerPath.PathType.BASE_PATH, web.getPath()));
        } catch (Exception e) {
            Log.e("DaFare", "Aggiornamenti non disponibili", e);
        }
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        if (bridge == null) return; // niente WebView su questo telefono
        Uri app = Uri.parse(bridge.getLocalUrl());
        bridge.setWebViewClient(
            new BridgeWebViewClient(bridge) {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    WebResourceResponse video = VideoPlugin.answer(request, app);
                    return video != null ? video : super.shouldInterceptRequest(view, request);
                }
            }
        );
        bridge.getWebView().setWebChromeClient(new FullScreen(bridge, this));
    }
}
