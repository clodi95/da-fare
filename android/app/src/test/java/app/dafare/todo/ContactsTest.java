package app.dafare.todo;

import static org.junit.Assert.*;

import android.app.Application;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.provider.ContactsContract.CommonDataKinds.Email;
import android.provider.ContactsContract.CommonDataKinds.Phone;
import com.getcapacitor.JSArray;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowContentResolver;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 31, 35 })
public class ContactsTest {

    public static class Fake extends ContentProvider {

        public boolean onCreate() {
            return true;
        }

        public Cursor query(Uri u, String[] p, String s, String[] a, String o) {
            MatrixCursor c = new MatrixCursor(p);
            c.addRow(new Object[] { 1, "Anna", Phone.CONTENT_ITEM_TYPE, "079 1" });
            c.addRow(new Object[] { 2, "Bruno", Email.CONTENT_ITEM_TYPE, "b@example.com" });
            c.addRow(new Object[] { 1, "Anna", Phone.CONTENT_ITEM_TYPE, "079 2" });
            c.addRow(new Object[] { 3, "Vuoto", Phone.CONTENT_ITEM_TYPE, null });
            return c;
        }

        public String getType(Uri u) {
            return null;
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
    }

    @Test
    public void unisceNumeriEdEmail() throws Exception {
        Application app = RuntimeEnvironment.getApplication();
        ShadowContentResolver.registerProviderInternal("com.android.contacts", new Fake());
        JSArray all = ContactsPlugin.read(app.getContentResolver());
        assertEquals(2, all.length());
        assertEquals("[\"079 1\",\"079 2\"]", all.getJSONObject(0).getJSONArray("phones").toString());
        assertEquals("b@example.com", all.getJSONObject(1).getJSONArray("emails").getString(0));
        String[] asked = app.getPackageManager().getPackageInfo(app.getPackageName(), PackageManager.GET_PERMISSIONS).requestedPermissions;
        assertTrue(java.util.Arrays.asList(asked).contains("android.permission.READ_CONTACTS"));
    }
}
