package app.dafare.immagini;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

/** Gli stessi colori e caratteri di "Da fare" (static/app.css). Le viste si creano qui: niente layout da leggere all'avvio. */
final class Ui {

    final Activity c;
    final boolean dark;
    final int bg, panel, ink, soft, line, accent, onAccent, late;
    final Typeface text, bold;
    private final float dp;

    /** tema: "light" o "dark" se lo decide chi chiama, altrimenti quello del telefono. */
    Ui(Activity c, String tema) {
        this.c = c;
        dark = tema == null || tema.isEmpty() ? (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES : tema.equals("dark");
        bg = dark ? 0xff10161d : 0xffe8edf3;
        panel = dark ? 0xff1a232d : 0xffffffff;
        ink = dark ? 0xffe9eef4 : 0xff16202b;
        soft = dark ? 0xff9dabba : 0xff566474;
        line = dark ? 0xff2b3743 : 0xffdbe2ea;
        accent = dark ? 0xff93a8ff : 0xff2b4bd6;
        onAccent = dark ? 0xff101a45 : 0xffffffff;
        late = dark ? 0xffff9a83 : 0xffb8321a;
        text = c.getResources().getFont(R.font.testo);
        bold = c.getResources().getFont(R.font.forte);
        dp = c.getResources().getDisplayMetrics().density;
    }

    int dp(float v) {
        return Math.round(v * dp);
    }

    void window(View root) {
        c.getWindow().setBackgroundDrawable(new ColorDrawable(bg));
        WindowCompat.setDecorFitsSystemWindows(c.getWindow(), false);
        if (android.os.Build.VERSION.SDK_INT >= 29) c.getWindow().setNavigationBarContrastEnforced(false);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(c.getWindow(), root);
        bars.setAppearanceLightStatusBars(!dark);
        bars.setAppearanceLightNavigationBars(!dark);
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, in) -> {
            androidx.core.graphics.Insets i = in.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
    }

    TextView label(String s, float size, int color, boolean strong) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(size);
        t.setTextColor(color);
        t.setTypeface(strong ? bold : text);
        return t;
    }

    Drawable touch(int fill, float radius) {
        GradientDrawable shape = new GradientDrawable(), mask = new GradientDrawable();
        shape.setColor(fill);
        shape.setCornerRadius(dp(radius));
        mask.setColor(-1);
        mask.setCornerRadius(dp(radius));
        return new RippleDrawable(ColorStateList.valueOf(soft & 0xffffff | 0x40000000), fill == 0 ? null : shape, mask);
    }

    TextView button(String s, boolean main, View.OnClickListener on) {
        TextView t = label(s, 16, main ? onAccent : ink, true);
        t.setGravity(Gravity.CENTER);
        t.setPadding(dp(16), 0, dp(16), 0);
        t.setMinimumHeight(dp(44)); // non setMinHeight: setSingleLine la cancella
        t.setMaxLines(2);
        t.setBackground(touch(main ? accent : line, 14));
        t.setOnClickListener(on);
        role(t);
        return t;
    }

    ImageView icon(int res, String what, View.OnClickListener on) {
        ImageView i = new ImageView(c);
        i.setImageResource(res);
        i.setImageTintList(ColorStateList.valueOf(ink));
        i.setScaleType(ImageView.ScaleType.CENTER);
        i.setContentDescription(what);
        i.setTooltipText(what);
        i.setBackground(touch(0, 24));
        i.setOnClickListener(on);
        i.setLayoutParams(new LinearLayout.LayoutParams(dp(44), dp(48)));
        role(i);
        return i;
    }

    /** Icona con il nome sotto, per la barra in basso. */
    View tool(int res, String what, View.OnClickListener on) {
        LinearLayout l = column();
        l.setGravity(Gravity.CENTER);
        ImageView i = new ImageView(c);
        i.setImageResource(res);
        i.setImageTintList(ColorStateList.valueOf(ink));
        TextView t = label(what, 11.5f, ink, false);
        t.setMaxLines(1);
        l.addView(i, new LinearLayout.LayoutParams(dp(24), dp(24)));
        l.addView(t, new LinearLayout.LayoutParams(-2, -2));
        l.setMinimumHeight(dp(58));
        l.setBackground(touch(0, 12));
        l.setOnClickListener(on);
        l.setContentDescription(what);
        l.setLayoutParams(new LinearLayout.LayoutParams(0, -2, 1));
        role(l);
        return l;
    }

    private static void role(View v) {
        v.setAccessibilityDelegate(new View.AccessibilityDelegate() {
            @Override
            public void onInitializeAccessibilityNodeInfo(View host, android.view.accessibility.AccessibilityNodeInfo info) {
                super.onInitializeAccessibilityNodeInfo(host, info);
                info.setClassName("android.widget.Button");
            }
        });
    }

    android.widget.SeekBar seek(int most, int at, java.util.function.IntConsumer live, Runnable done) {
        android.widget.SeekBar b = new android.widget.SeekBar(c);
        b.setMax(most);
        b.setProgress(at);
        b.setProgressTintList(ColorStateList.valueOf(accent));
        b.setThumbTintList(ColorStateList.valueOf(accent));
        b.setProgressBackgroundTintList(ColorStateList.valueOf(soft));
        b.setMinimumHeight(dp(44));
        b.setOnSeekBarChangeListener(new android.widget.SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(android.widget.SeekBar x, int v, boolean user) {
                if (user) live.accept(v);
            }

            @Override
            public void onStartTrackingTouch(android.widget.SeekBar x) {
                live.accept(x.getProgress());
            }

            @Override
            public void onStopTrackingTouch(android.widget.SeekBar x) {
                done.run();
            }
        });
        return b;
    }

    LinearLayout row(View... in) {
        LinearLayout l = new LinearLayout(c);
        l.setGravity(Gravity.CENTER_VERTICAL);
        for (View v : in) l.addView(v);
        return l;
    }

    LinearLayout column(View... in) {
        LinearLayout l = new LinearLayout(c);
        l.setOrientation(LinearLayout.VERTICAL);
        for (View v : in) l.addView(v);
        return l;
    }

    static <T extends View> T grow(T v) {
        v.setLayoutParams(new LinearLayout.LayoutParams(0, -2, 1));
        return v;
    }

    <T extends View> T gap(T v, int left, int top, int right, int bottom) {
        ViewGroup.LayoutParams p = v.getLayoutParams();
        LinearLayout.LayoutParams l = p instanceof LinearLayout.LayoutParams ? (LinearLayout.LayoutParams) p : new LinearLayout.LayoutParams(-1, -2);
        l.setMargins(dp(left), dp(top), dp(right), dp(bottom));
        v.setLayoutParams(l);
        return v;
    }

    AlertDialog.Builder dialog() {
        return new AlertDialog.Builder(c, dark ? android.R.style.Theme_DeviceDefault_Dialog_Alert : android.R.style.Theme_DeviceDefault_Light_Dialog_Alert);
    }

    Context menu() {
        return new android.view.ContextThemeWrapper(c, dark ? android.R.style.Theme_DeviceDefault : android.R.style.Theme_DeviceDefault_Light);
    }
}
