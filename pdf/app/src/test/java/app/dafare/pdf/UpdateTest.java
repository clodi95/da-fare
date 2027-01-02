package app.dafare.pdf;

import static org.junit.Assert.*;

import android.view.View;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;

@RunWith(RobolectricTestRunner.class)
@org.robolectric.annotation.Config(sdk = 34, application = android.app.Application.class)
public class UpdateTest {

    @Test
    public void leggeElencoPubblicato() {
        Object[] v = Update.parse("{\"da-fare\":{\"code\":26,\"version\":\"1.27.0\"},\"da-fare-pdf\":{\"code\":2,\"version\":\"1.1.0\"}}\n");
        assertEquals(2, v[0]);
        assertEquals("1.1.0", v[1]);
        for (String bad : new String[] { "", "<html>", "{}", "{\"da-fare-pdf\":{\"code\":9}}", "{\"da-fare-pdf\":{\"code\":9,\"version\":\"<b>\"}}" }) assertNull(bad, Update.parse(bad));
    }

    @Test
    public void avvisaSoloSePiuNuova() {
        HomeActivity a = Robolectric.buildActivity(HomeActivity.class).create().get();
        Ui ui = new Ui(a, "light");
        int mine = Update.mine(a).versionCode;
        android.content.SharedPreferences p = a.getSharedPreferences("versione", 0);
        assertNull(Update.fresh(a));
        p.edit().putInt("codice", mine).putString("nome", "1.0.0").commit();
        assertNull(Update.fresh(a));
        p.edit().putInt("codice", mine + 1).putString("nome", "9.0.0").commit();
        assertEquals("9.0.0", Update.fresh(a));
        View bar = Update.bar(a, ui);
        assertNotNull(bar);
        ((android.view.ViewGroup) bar).getChildAt(2).performClick();
        assertNull("chiuso: non torna per la stessa versione", Update.bar(a, ui));
        p.edit().putInt("codice", mine + 2).commit();
        assertNotNull(Update.bar(a, ui));
    }

    /** Nell'editor: la riga sopra le pagine, e la voce nel menu che apre il browser sull'APK. */
    @Test
    public void nellEditor() throws Exception {
        EditActivity a = Robolectric.buildActivity(EditActivity.class).create().get();
        a.getSharedPreferences("versione", 0).edit().putInt("codice", 999).putString("nome", "9.0.0").commit();
        java.lang.reflect.Method news = EditActivity.class.getDeclaredMethod("news"), menu = EditActivity.class.getDeclaredMethod("menu", View.class);
        java.lang.reflect.Field grid = EditActivity.class.getDeclaredField("grid"), doc = EditActivity.class.getDeclaredField("doc");
        for (java.lang.reflect.AccessibleObject o : new java.lang.reflect.AccessibleObject[] { news, menu, grid, doc }) o.setAccessible(true);
        android.view.ViewGroup g = (android.view.ViewGroup) grid.get(a);
        int had = g.getChildCount();
        news.invoke(a);
        news.invoke(a);
        assertEquals("una riga sola", had + 1, g.getChildCount());
        doc.set(a, new Doc(3));
        menu.invoke(a, g.getChildAt(0));
        android.widget.PopupMenu m = org.robolectric.shadows.ShadowPopupMenu.getLatestPopupMenu();
        assertEquals("Scarica la versione 9.0.0", m.getMenu().findItem(3).getTitle().toString());
        assertTrue(org.robolectric.Shadows.shadowOf(m).getOnMenuItemClickListener().onMenuItemClick(m.getMenu().findItem(3)));
        assertTrue(org.robolectric.Shadows.shadowOf(a).getNextStartedActivity().getDataString().endsWith("/app/da-fare-pdf.apk"));
    }
}
