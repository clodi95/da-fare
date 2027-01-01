package app.dafare.pdf;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Point;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.common.MlKit;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.io.Closeable;
import java.util.*;

/** Riconosce il testo sul telefono: il modello è nell'app e non serve la rete. */
final class Ocr implements Closeable {

    static final int SIDE = 2600; // circa 220 punti per pollice su un A4
    private static boolean started;
    private final TextRecognizer reader;

    static final class Result {

        final List<Word> words = new ArrayList<>();
        String text = "";
    }

    Ocr(Context c) {
        synchronized (Ocr.class) {
            if (!started) MlKit.initialize(c.getApplicationContext());
            started = true;
        }
        reader = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
    }

    /** b: la pagina intera girata di rot rispetto al file, così il testo è dritto. Le parole fuori da crop non contano. */
    Result read(Bitmap b, int rot, Doc.Crop crop) throws Exception {
        Result out = new Result();
        Text t = Tasks.await(reader.process(InputImage.fromBitmap(b, 0)));
        StringBuilder all = new StringBuilder();
        for (Text.TextBlock block : t.getTextBlocks()) {
            StringBuilder para = new StringBuilder();
            for (Text.Line line : block.getLines()) {
                List<Text.Element> in = new ArrayList<>();
                for (Text.Element e : line.getElements()) if (e.getCornerPoints() != null && inside(e.getCornerPoints(), b, rot, crop)) in.add(e);
                for (int i = 0; i < in.size(); i++) {
                    Point[] p = in.get(i).getCornerPoints(); // dall'alto a sinistra, in senso orario
                    float[] a = back(p[3], b, rot), z = back(p[2], b, rot), top = back(p[0], b, rot);
                    out.words.add(new Word(in.get(i).getText(), a[0], a[1], z[0], z[1], top[0] - a[0], top[1] - a[1], i == in.size() - 1));
                    para.append(i == 0 ? para.length() > 0 ? "\n" : "" : " ").append(in.get(i).getText());
                }
            }
            if (para.length() > 0) all.append(all.length() > 0 ? "\n\n" : "").append(para);
        }
        out.text = all.toString();
        return out;
    }

    private static boolean inside(Point[] p, Bitmap b, int rot, Doc.Crop c) {
        if (c == null) return true;
        float[] m = back(new Point((p[0].x + p[2].x) / 2, (p[0].y + p[2].y) / 2), b, rot);
        return m[0] >= c.l && m[0] <= c.r && m[1] >= c.t && m[1] <= c.b;
    }

    /** Da pixel dell'immagine girata a frazioni della pagina com'è nel file. */
    static float[] back(Point p, Bitmap b, int rot) {
        return back((float) p.x / b.getWidth(), (float) p.y / b.getHeight(), rot);
    }

    static float[] back(float u, float v, int rot) {
        switch (rot) {
            case 90:
                return new float[] { v, 1 - u };
            case 180:
                return new float[] { 1 - u, 1 - v };
            case 270:
                return new float[] { 1 - v, u };
            default:
                return new float[] { u, v };
        }
    }

    @Override
    public void close() {
        reader.close();
    }
}
