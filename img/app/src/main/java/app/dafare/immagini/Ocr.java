package app.dafare.immagini;

import android.content.Context;
import android.graphics.*;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.common.MlKit;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.util.*;

/** Legge il testo dell'immagine sul telefono: il modello è nell'app e non serve la rete. Il testo non si salva da nessuna parte. */
final class Ocr {

    static final int SIDE = 3000;

    static final class Word {

        final String text;
        final float[] at; // gli angoli in giro, in pixel dell'originale
        final String after; // cosa viene dopo: spazio, riga nuova, paragrafo nuovo

        Word(String text, float[] at, String after) {
            this.text = text;
            this.at = at;
            this.after = after;
        }
    }

    /** b: quello che si vede. back: dai suoi pixel a quelli dell'originale. */
    static List<Word> read(Context c, Bitmap b, Matrix back) throws Exception {
        synchronized (Ocr.class) {
            if (!started) MlKit.initialize(c.getApplicationContext());
            started = true;
        }
        List<Word> out = new ArrayList<>();
        try (TextRecognizer reader = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)) {
            List<Text.TextBlock> blocks = Tasks.await(reader.process(InputImage.fromBitmap(b, 0))).getTextBlocks();
            for (Text.TextBlock block : blocks) {
                List<Text.Line> lines = block.getLines();
                for (int l = 0; l < lines.size(); l++) {
                    List<Text.Element> in = lines.get(l).getElements();
                    for (int i = 0; i < in.size(); i++) {
                        Point[] p = in.get(i).getCornerPoints();
                        if (p == null) continue;
                        float[] at = new float[8];
                        for (int k = 0; k < 4; k++) {
                            at[2 * k] = p[k].x;
                            at[2 * k + 1] = p[k].y;
                        }
                        back.mapPoints(at);
                        out.add(new Word(in.get(i).getText(), at, i < in.size() - 1 ? " " : l < lines.size() - 1 ? "\n" : "\n\n"));
                    }
                }
            }
        }
        return out;
    }

    private static boolean started;

    static String text(List<Word> l, int from, int to) {
        StringBuilder s = new StringBuilder();
        for (int i = from; i <= to; i++) s.append(l.get(i).text).append(i < to ? l.get(i).after : "");
        return s.toString();
    }
}
