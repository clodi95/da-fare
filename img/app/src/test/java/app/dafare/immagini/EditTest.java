package app.dafare.immagini;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

import android.content.*;
import android.database.Cursor;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.util.*;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.*;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.*;
import org.robolectric.shadows.ShadowDialog;

/** L'editor vero, con dita finte. Le schermate restano in build/prove. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, application = android.app.Application.class, qualifiers = "it-w400dp-h860dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class EditTest {

    static byte[] file;

    public static class Photos extends ContentProvider {

        public boolean onCreate() {
            return true;
        }

        public Cursor query(Uri u, String[] p, String s, String[] a, String o) {
            return null;
        }

        public String getType(Uri u) {
            return "image/jpeg";
        }

        public Uri insert(Uri u, ContentValues v) {
            return null;
        }

        public int delete(Uri u, String s, String[] a) {
            return 0;
        }

        public int update(Uri u, ContentValues v, String s, String[] a) {
            return 0;
        }

        @Override
        public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
            File f = new File(getContext().getCacheDir(), "foto.jpg");
            try (FileOutputStream o = new FileOutputStream(f)) {
                o.write(file);
            } catch (IOException e) {
                throw new FileNotFoundException();
            }
            return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
        }
    }

    private ActivityController<EditActivity> c;
    private EditActivity a;
    private Stage stage;

    static Bitmap scene() {
        Bitmap b = Bitmap.createBitmap(1600, 1200, Bitmap.Config.ARGB_8888);
        Canvas k = new Canvas(b);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setShader(new LinearGradient(0, 0, 0, 1200, 0xff7ec8f0, 0xffe8f4d8, Shader.TileMode.CLAMP));
        k.drawRect(0, 0, 1600, 1200, p);
        p.setShader(null);
        p.setColor(0xff4a7c3a);
        k.drawRect(0, 800, 1600, 1200, p);
        p.setColor(0xffc04030);
        k.drawRect(300, 500, 900, 950, p);
        p.setColor(-1);
        k.drawRect(1000, 850, 1400, 950, p);
        p.setColor(0xff111111);
        p.setTextSize(80);
        k.drawText("AB 123 CD", 1010, 930, p);
        return b;
    }

    @Before
    public void apri() throws Exception {
        file = OutTest.photo(scene(), 1);
        Robolectric.buildContentProvider(Photos.class).create("prova.foto");
        open(null);
    }

    private void open(Bundle b) throws Exception {
        Intent i = new Intent(EditActivity.FROM_DAFARE).setDataAndType(Uri.parse("content://prova.foto/1"), "image/jpeg").putExtra("nome", "Foto.jpg").putExtra("tema", "dark");
        c = Robolectric.buildActivity(EditActivity.class, i);
        a = c.get();
        shadowOf(a).setCallingActivity(new ComponentName("app.dafare.todo", "x"));
        c.create(b).start().resume().visible();
        idle();
        java.lang.reflect.Field f = EditActivity.class.getDeclaredField("stage");
        f.setAccessible(true);
        stage = (Stage) f.get(a);
    }

    private void idle() throws Exception {
        for (int i = 0; i < 3; i++) {
            a.worker.submit(() -> {}).get();
            shadowOf(Looper.getMainLooper()).idleFor(400, java.util.concurrent.TimeUnit.MILLISECONDS);
        }
    }

    private void shot(View v, String name) throws Exception {
        Bitmap b = Bitmap.createBitmap(v.getWidth(), v.getHeight(), Bitmap.Config.ARGB_8888);
        Canvas k = new Canvas(b);
        k.drawColor(0xff10161d);
        v.draw(k);
        OutTest.DIR.mkdirs();
        try (FileOutputStream o = new FileOutputStream(new File(OutTest.DIR, name + ".png"))) {
            b.compress(Bitmap.CompressFormat.PNG, 100, o);
        }
    }

    private void shot(String name) throws Exception {
        idle();
        shot(a.getWindow().getDecorView(), name);
    }

    private static View find(View v, String what) {
        if (v.getVisibility() != View.VISIBLE) return null;
        if (what.contentEquals(v.getContentDescription() == null ? "" : v.getContentDescription()) || v instanceof TextView && what.contentEquals(((TextView) v).getText())) return v;
        if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) {
            View f = find(((ViewGroup) v).getChildAt(i), what);
            if (f != null) return f;
        }
        return null;
    }

    private void tap(String what) throws Exception {
        android.app.Dialog d = ShadowDialog.getLatestDialog();
        View v = find((d != null && d.isShowing() ? d.getWindow() : a.getWindow()).getDecorView(), what);
        assertNotNull(what, v);
        assertTrue(what + " spento", v.isEnabled());
        v.performClick();
        idle();
    }

    /** Un dito, da un punto all'altro, in frazioni dell'area dell'immagine. */
    private void swipe(double... p) throws Exception {
        long t = SystemClock.uptimeMillis();
        float w = stage.getWidth(), h = stage.getHeight();
        touch(t, MotionEvent.ACTION_DOWN, w * p[0], h * p[1]);
        for (int i = 2; i < p.length; i += 2) for (int n = 1; n <= 10; n++) touch(t, MotionEvent.ACTION_MOVE, w * (p[i - 2] + (p[i] - p[i - 2]) * n / 10), h * (p[i - 1] + (p[i + 1] - p[i - 1]) * n / 10));
        touch(t, MotionEvent.ACTION_UP, w * p[p.length - 2], h * p[p.length - 1]);
        idle();
    }

    private void touch(long t, int what, double x, double y) {
        MotionEvent e = MotionEvent.obtain(t, t + 16, what, (float) x, (float) y, 0);
        stage.draw(new Canvas(Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)));
        stage.dispatchTouchEvent(e);
    }

    private void pinch(double from, double to) throws Exception {
        long t = SystemClock.uptimeMillis();
        float w = stage.getWidth(), y = stage.getHeight() / 2f;
        MotionEvent.PointerProperties[] id = { new MotionEvent.PointerProperties(), new MotionEvent.PointerProperties() };
        id[1].id = 1;
        touch(t, MotionEvent.ACTION_DOWN, w * (.5 - from), y);
        for (int i = 0; i <= 10; i++) {
            double d = from + (to - from) * i / 10;
            MotionEvent.PointerCoords[] q = { new MotionEvent.PointerCoords(), new MotionEvent.PointerCoords() };
            q[0].x = (float) (w * (.5 - d));
            q[1].x = (float) (w * (.5 + d));
            q[0].y = q[1].y = y;
            stage.dispatchTouchEvent(MotionEvent.obtain(t, t, i == 0 ? MotionEvent.ACTION_POINTER_DOWN | 1 << 8 : MotionEvent.ACTION_MOVE, 2, id, q, 0, 0, 1, 1, 0, 0, 0, 0));
            if (i == 10) stage.dispatchTouchEvent(MotionEvent.obtain(t, t, MotionEvent.ACTION_POINTER_UP | 1 << 8, 2, id, q, 0, 0, 1, 1, 0, 0, 0, 0));
        }
        touch(t, MotionEvent.ACTION_UP, w / 2, y);
        idle();
    }

    @Test
    public void giroCompleto() throws Exception {
        assertEquals(1600, a.now.outW());
        shot("1-aperta");

        tap("Ritaglia");
        shot("2-ritaglia");
        Edit whole = a.now;
        // Immagine 4:3 al centro: il bordo sinistro è quasi al margine.
        double top = .5 - (stage.getWidth() - 120) * .75 / 2 / stage.getHeight(), left = 60.0 / stage.getWidth();
        swipe(left, top, left + .2, top + .08);
        assertTrue("" + a.now.w, a.now.w < 1300 && a.now.h < 1150 && a.now.cx > 800);
        assertEquals(a.now.w, Math.rint(a.now.w), 0);
        shot("3-ritagliata");
        Edit cut = a.now;
        tap("Annulla");
        assertTrue(a.now.looks(whole));
        tap("Ripeti");
        assertTrue(a.now.looks(cut));
        tap("Tutta");

        tap("Ruota");
        tap("Ruota a destra di 90 gradi");
        assertEquals(1200, a.now.outW());
        tap("Ruota a sinistra di 90 gradi");
        a.live(a.now.tilt(12));
        stage.show(a.now, false);
        a.done(a.now);
        shot("4-inclinata");
        assertTrue(a.now.w < 1600);
        double was = a.now.w;
        pinch(.15, .3);
        assertTrue("ingrandita " + a.now.w, a.now.w < was * .6);
        tap("Annulla");
        tap("Annulla");
        assertEquals(1600, a.now.outW());

        tap("Disegna");
        swipe(.2, .4, .5, .55, .8, .4);
        assertEquals(1, a.now.ink.length);
        tap("Gomma: cancella i disegni, non la foto");
        swipe(.5, .45, .5, .6);
        assertEquals(0, a.now.ink[1].color);
        pinch(.1, .3);
        assertEquals("due dita non disegnano", 2, a.now.ink.length);
        stage.brushing(true);
        shot("5-disegna");
        stage.brushing(false);

        tap("Nascondi");
        swipe(.6, .56, .93, .62);
        assertEquals(1, a.now.items.length);
        assertEquals(Item.BLUR, a.now.items[0].kind);
        shot("6-sfocata");
        tap("Copri");
        assertEquals(Item.COVER, a.now.items[0].kind);
        tap("Testo");
        assertEquals("chiede dei dati", "Rivedi", ((android.app.AlertDialog) ShadowDialog.getLatestDialog()).getButton(-1).getText().toString());
        ShadowDialog.getLatestDialog().dismiss();
        idle();
        a.write(-1, 200, 300);
        idle();
        android.app.AlertDialog d = (android.app.AlertDialog) ShadowDialog.getLatestDialog();
        EditText in = edit(d.getWindow().getDecorView());
        in.setText("Ciao, casa nuova");
        d.getButton(-1).performClick();
        idle();
        assertEquals(2, a.now.items.length);
        double size = a.now.items[1].size, w = a.now.items[1].w;
        tap("Testo più grande");
        assertTrue(a.now.items[1].size > size && a.now.items[1].w > w);
        shot("7-testo");

        tap("Misure");
        EditText wide = (EditText) find(a.getWindow().getDecorView(), "Larghezza in pixel");
        wide.setText("800");
        assertEquals(600, a.now.outH());
        shot("8-misure");
        tap("Misure");

        // Chiusa da Android e riaperta: torna com'era.
        Edit before = a.now;
        Bundle b = new Bundle();
        c.saveInstanceState(b);
        open(b);
        assertEquals(before.outW(), a.now.outW());
        assertEquals(2, a.now.items.length);
        assertEquals("Ciao, casa nuova", a.now.items[1].text);
        assertEquals(2, a.now.ink.length);
        assertEquals("Prima", a.now.info.description);
        shot("9-ripresa");

        a.metadata(null);
        idle();
        shot(ShadowDialog.getLatestDialog().getWindow().getDecorView(), "10-dati");
        tap("Togli luogo");
        ((android.app.AlertDialog) ShadowDialog.getLatestDialog()).getButton(-1).performClick();
        idle();
        assertNull(a.now.info.says(1));
        assertNotNull(a.now.info.says(0));

        tap("Salva");
        idle();
        shot(ShadowDialog.getLatestDialog().getWindow().getDecorView(), "11-salva");
        tap("WebP");
        tap("JPEG");
        tap("Salva in Da fare");
        assertTrue(a.isFinishing());
        Intent r = shadowOf(a).getResultIntent();
        assertEquals("image/jpeg", r.getType());
        assertEquals("app.dafare.immagini.file", r.getData().getAuthority());
    }

    private static EditText edit(View v) {
        if (v instanceof EditText) return (EditText) v;
        if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) {
            EditText e = edit(((ViewGroup) v).getChildAt(i));
            if (e != null) return e;
        }
        return null;
    }
}
