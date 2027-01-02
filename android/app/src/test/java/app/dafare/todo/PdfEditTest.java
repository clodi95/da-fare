package app.dafare.todo;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.app.Application;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.Signature;
import android.net.Uri;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.Map;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.util.ReflectionHelpers;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 31, 35 })
public class PdfEditTest {

    Application app = RuntimeEnvironment.getApplication();

    /** FileProvider ricorda la cartella della prima prova, che in quelle dopo è un'altra. */
    @Before
    @After
    public void dimentica() {
        ((Map<?, ?>) ReflectionHelpers.getStaticField(FileProvider.class, "sCache")).clear();
    }

    @Test
    public void apreSoloLEditor() throws Exception {
        File f = new File(app.getCacheDir(), "aperti/x/Atto #1.pdf");
        f.getParentFile().mkdirs();
        Files.write(f.toPath(), new byte[] { 1 });
        Intent i = PdfEditPlugin.intent(app, f, "Atto #1.pdf", "dark");
        assertEquals("app.dafare.pdf", i.getComponent().getPackageName());
        assertEquals("content", i.getData().getScheme());
        assertEquals("dark", i.getStringExtra("tema"));
        assertEquals(Intent.FLAG_GRANT_READ_URI_PERMISSION, i.getFlags()); // niente NEW_TASK: il risultato non tornerebbe
        assertFalse(PdfEditPlugin.installed(app));
        assertEquals("{\"installed\":false}", PdfEditPlugin.about(app).toString());
        // Un'app con lo stesso nome ma un'altra firma non conta.
        PackageInfo p = new PackageInfo();
        p.packageName = PdfEditPlugin.APP;
        p.versionName = "1.1.0";
        p.setLongVersionCode(2);
        p.signatures = new Signature[] { new Signature("0b") };
        shadowOf(app.getPackageManager()).installPackage(p);
        assertEquals("{\"installed\":false}", PdfEditPlugin.about(app).toString());
        p.signatures = shadowOf(app.getPackageManager()).getInternalMutablePackageInfo(app.getPackageName()).signatures = new Signature[] { new Signature("0a") };
        shadowOf(app.getPackageManager()).installPackage(p);
        assertEquals("{\"installed\":true,\"code\":2,\"version\":\"1.1.0\"}", PdfEditPlugin.about(app).toString());
    }

    @Test
    public void prendeIlRisultato() throws Exception {
        Uri a = Uri.parse("content://app.dafare.pdf.file/pdf/1/Atto.pdf"), b = Uri.parse("content://app.dafare.pdf.file/pdf/2/Atto%20-%20pagina%201.pdf");
        shadowOf(app.getContentResolver()).registerInputStream(a, new ByteArrayInputStream("nuovo".getBytes()));
        shadowOf(app.getContentResolver()).registerInputStream(b, new ByteArrayInputStream("estratto".getBytes()));
        Intent r = new Intent().setDataAndType(a, "application/pdf");
        r.setClipData(ClipData.newRawUri("estratti", b));
        JSObject o = PdfEditPlugin.take(app, Activity.RESULT_OK, r);
        assertEquals("nuovo", new String(Files.readAllBytes(new File(Uri.parse(o.getString("uri")).getPath()).toPath())));
        JSONObject x = o.getJSONArray("extracted").getJSONObject(0);
        assertEquals("estratto", new String(Files.readAllBytes(new File(Uri.parse(x.getString("uri")).getPath()).toPath())));
        assertEquals(1, o.getJSONArray("extracted").length());

        JSObject none = PdfEditPlugin.take(app, Activity.RESULT_CANCELED, null);
        assertNull(none.getString("uri"));
        assertEquals(0, none.getJSONArray("extracted").length());
    }

    @Test
    public void rifiutaAltriIndirizzi() {
        for (String s : new String[] { "file:///data/data/app.dafare.todo/x", "content://altri/x" }) {
            try {
                PdfEditPlugin.take(app, Activity.RESULT_OK, new Intent().setData(Uri.parse(s)));
                fail(s);
            } catch (IOException ok) {}
        }
    }
}
