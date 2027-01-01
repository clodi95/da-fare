package app.dafare.todo;

import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.FrameLayout;
import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;

/** I video a schermo intero. Capacitor da solo li rifiuta. Si esce col tasto indietro o col comando del lettore. */
class FullScreen extends BridgeWebChromeClient {

    private final AppCompatActivity activity;
    private FrameLayout box;
    private CustomViewCallback done;
    private int turned;
    private final OnBackPressedCallback back = new OnBackPressedCallback(true) {
        @Override
        public void handleOnBackPressed() {
            onHideCustomView();
        }
    };

    FullScreen(Bridge bridge, AppCompatActivity activity) {
        super(bridge);
        this.activity = activity;
    }

    private WindowInsetsControllerCompat bars() {
        Window w = activity.getWindow();
        return WindowCompat.getInsetsController(w, w.getDecorView());
    }

    @Override
    public void onShowCustomView(View view, CustomViewCallback callback) {
        if (box != null) {
            callback.onCustomViewHidden();
            return;
        }
        done = callback;
        box = new FrameLayout(activity);
        box.setBackgroundColor(Color.BLACK);
        box.setKeepScreenOn(true);
        box.addView(view, new FrameLayout.LayoutParams(-1, -1));
        ((ViewGroup) activity.getWindow().getDecorView()).addView(box, new ViewGroup.LayoutParams(-1, -1));
        bars().setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        bars().hide(WindowInsetsCompat.Type.systemBars());
        turned = activity.getRequestedOrientation();
        activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR); // girando il telefono il video gira
        activity.getOnBackPressedDispatcher().addCallback(activity, back);
    }

    @Override
    public void onHideCustomView() {
        if (box == null) return;
        back.remove();
        ((ViewGroup) activity.getWindow().getDecorView()).removeView(box);
        box.removeAllViews();
        box = null;
        bars().show(WindowInsetsCompat.Type.systemBars());
        activity.setRequestedOrientation(turned);
        CustomViewCallback c = done;
        done = null;
        c.onCustomViewHidden();
    }
}
