package app.dafare.pdf;

import android.content.Context;
import android.graphics.PointF;
import android.os.ParcelFileDescriptor;
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader;
import com.tom_roush.pdfbox.cos.*;
import com.tom_roush.pdfbox.io.MemoryUsageSetting;
import com.tom_roush.pdfbox.io.ScratchFile;
import com.tom_roush.pdfbox.pdfparser.PDFParser;
import com.tom_roush.pdfbox.pdmodel.PDDocument;
import com.tom_roush.pdfbox.pdmodel.PDDocumentCatalog;
import com.tom_roush.pdfbox.pdmodel.PDPage;
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream;
import com.tom_roush.pdfbox.pdmodel.PDPageTree;
import com.tom_roush.pdfbox.pdmodel.PDResources;
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle;
import com.tom_roush.pdfbox.pdmodel.encryption.AccessPermission;
import com.tom_roush.pdfbox.pdmodel.encryption.StandardProtectionPolicy;
import com.tom_roush.pdfbox.text.PDFTextStripper;
import java.io.*;
import java.util.*;

/** Tutto ciò che legge o scrive la struttura del PDF. Il contenuto delle pagine si copia com'è, senza ricomprimerlo. */
final class Engine {

    /** Il proprietario del PDF non permette di cambiarlo, o di copiarne il testo. */
    static final class Forbidden extends IOException {}

    /** Ha una firma digitale: cambiandolo non vale più. */
    static final class Signed extends IOException {}

    private static final COSName OUTLINES = COSName.getPDFName("Outlines"), FIRST = COSName.getPDFName("First"), LAST = COSName.getPDFName("Last"), NEXT = COSName.getPDFName("Next"), PREV = COSName.getPDFName("Prev"),
        LABELS = COSName.getPDFName("PageLabels"), OPEN = COSName.getPDFName("OpenAction"), TREE = COSName.getPDFName("StructTreeRoot"), MARK = COSName.getPDFName("MarkInfo"), THREADS = COSName.getPDFName("Threads"),
        PARENTS = COSName.getPDFName("StructParents"), FORM = COSName.getPDFName("AcroForm"), FIELDS = COSName.getPDFName("Fields"), OCR = COSName.getPDFName("DaFareOcr");

    private static boolean ready;

    static synchronized void prepare(Context c) {
        if (!ready) PDFBoxResourceLoader.init(c.getApplicationContext());
        ready = true;
    }

    static PDDocument load(Context c, ParcelFileDescriptor file, String password) throws IOException {
        prepare(c);
        Reader in = new Reader(file);
        try {
            ScratchFile scratch = new ScratchFile(MemoryUsageSetting.setupMixed(24 << 20).setTempDir(c.getCacheDir()));
            try {
                PDFParser p = new PDFParser(in, password == null ? "" : password, null, null, scratch);
                p.parse();
                return p.getPDDocument();
            } catch (IOException | RuntimeException e) {
                scratch.close();
                throw e;
            }
        } catch (IOException | RuntimeException e) {
            in.close();
            throw e;
        }
    }

    /** Una copia senza password, solo per disegnarla: Android prima del 15 non apre i PDF protetti. */
    static void unlock(Context c, ParcelFileDescriptor file, String password, File out) throws IOException {
        try (PDDocument d = load(c, file, password)) {
            d.setAllSecurityToBeRemoved(true);
            save(d, out);
        }
    }

    static void save(PDDocument d, File out) throws IOException {
        // PDFBox scrive l'indice compresso con una piccola irregolarità: meglio quello classico, senza i resti dell'altro.
        d.getDocument().setIsXRefStream(false);
        for (String n : new String[] { "Type", "Length", "Filter", "DecodeParms", "W", "Index", "XRefStm" }) d.getDocument().getTrailer().removeItem(COSName.getPDFName(n));
        try (OutputStream o = new BufferedOutputStream(new FileOutputStream(out), 1 << 16)) {
            d.save(o);
        }
    }

    /**
     * Scrive in out le pagine date, in quell'ordine. words: il testo riconosciuto, per indice di pagina nel file.
     * lifted: le annotazioni delle pagine comprendono quelle che erano nel file (Notes.write).
     * Delle pagine che mancano non resta niente: né il contenuto, né i segnalibri, né i moduli.
     */
    static void write(Context c, ParcelFileDescriptor file, String password, List<Doc.Page> pages, Map<Integer, List<Word>> words, boolean lifted, boolean breakSignature, File out) throws IOException {
        try (PDDocument d = load(c, file, password)) {
            AccessPermission may = d.getCurrentAccessPermission();
            boolean locked = d.isEncrypted(), strong = locked && d.getEncryption().getLength() >= 256;
            boolean shaped = pages.size() != d.getNumberOfPages(), noted = false;
            for (int i = 0; i < pages.size(); i++) {
                Doc.Page p = pages.get(i);
                shaped |= p.src != i || p.rot != 0 || p.crop != null;
                int left = 0;
                for (Mark m : p.marks) if (m.origin >= 0) left++;
                noted |= left < p.marks.size() || locked && lifted && left < Notes.read(d.getPage(p.src)).size();
            }
            if (locked && !may.isOwnerPermission() && !may.canModify() && (shaped && !may.canAssembleDocument() || !words.isEmpty() || noted && !Notes.allowed(d))) throw new Forbidden();
            if (!breakSignature && !d.getSignatureDictionaries().isEmpty()) throw new Signed();

            List<PDPage> all = new ArrayList<>(d.getNumberOfPages());
            for (PDPage p : d.getPages()) all.add(p);
            boolean moved = pages.size() != all.size();
            for (int i = 0; i < pages.size() && !moved; i++) moved = pages.get(i).src != i;
            Font font = null;
            for (Doc.Page p : pages) {
                PDPage page = all.get(p.src);
                int was = Math.floorMod(page.getRotation(), 360);
                List<Word> w = words.get(p.src);
                if (w != null && !w.isEmpty()) {
                    if (font == null) font = new Font(c, d);
                    layer(d, page, w, font, was);
                }
                if (lifted || !p.marks.isEmpty()) Notes.write(c, d, page, p.marks, lifted);
                if (p.crop != null) page.setCropBox(cropped(page.getCropBox(), was, p.crop));
                if (p.rot != 0) page.setRotation((was + p.rot) % 360);
            }
            if (moved) arrange(d, all, pages);
            if (locked) {
                // Resta protetto come prima. Con una password si riapre con quella; senza, restano i divieti del proprietario.
                String owner = password == null || password.isEmpty() ? UUID.randomUUID().toString() : password;
                StandardProtectionPolicy keep = new StandardProtectionPolicy(owner, password == null ? "" : password, may);
                keep.setEncryptionKeyLength(strong ? 256 : 128);
                keep.setPreferAES(true);
                d.protect(keep);
            }
            save(d, out);
        }
    }

    /* ---------- coordinate ---------- */

    /** Da frazioni della pagina come si vede (ruotata di rot dal file) a punti del PDF. */
    static PointF at(PDRectangle b, int rot, float u, float v) {
        float x = b.getLowerLeftX(), y = b.getLowerLeftY(), w = b.getWidth(), h = b.getHeight();
        switch (rot) {
            case 90:
                return new PointF(x + v * w, y + u * h);
            case 180:
                return new PointF(x + (1 - u) * w, y + v * h);
            case 270:
                return new PointF(x + (1 - v) * w, y + (1 - u) * h);
            default:
                return new PointF(x + u * w, y + (1 - v) * h);
        }
    }

    static PDRectangle cropped(PDRectangle b, int rot, Doc.Crop c) {
        PointF p = at(b, rot, c.l, c.t), q = at(b, rot, c.r, c.b);
        return new PDRectangle(Math.min(p.x, q.x), Math.min(p.y, q.y), Math.abs(p.x - q.x), Math.abs(p.y - q.y));
    }

    /* ---------- ordine ed eliminazione ---------- */

    private static void arrange(PDDocument d, List<PDPage> all, List<Doc.Page> pages) {
        PDDocumentCatalog cat = d.getDocumentCatalog();
        COSDictionary root = cat.getCOSObject(), tree = (COSDictionary) root.getDictionaryObject(COSName.PAGES);
        // I rami dell'albero possono dare valori alle loro pagine: prima di toglierli si scrivono in ogni pagina.
        for (PDPage p : all) {
            COSDictionary o = p.getCOSObject();
            for (COSName n : new COSName[] { COSName.RESOURCES, COSName.MEDIA_BOX, COSName.CROP_BOX, COSName.ROTATE }) {
                COSBase v = o.getDictionaryObject(n) == null ? PDPageTree.getInheritableAttribute(o, n) : null;
                if (v != null) o.setItem(n, v);
            }
        }
        COSArray kids = new COSArray();
        Set<COSDictionary> kept = Collections.newSetFromMap(new IdentityHashMap<>()), gone = Collections.newSetFromMap(new IdentityHashMap<>());
        for (Doc.Page p : pages) {
            PDPage page = all.get(p.src);
            kids.add(page);
            page.getCOSObject().setItem(COSName.PARENT, tree);
            kept.add(page.getCOSObject());
        }
        Set<COSBase> notes = Collections.newSetFromMap(new IdentityHashMap<>());
        for (PDPage p : all) {
            COSDictionary o = p.getCOSObject();
            if (kept.contains(o)) continue;
            gone.add(o);
            COSBase a = o.getDictionaryObject(COSName.ANNOTS);
            if (a instanceof COSArray) for (int i = 0; i < ((COSArray) a).size(); i++) if (((COSArray) a).getObject(i) != null) notes.add(((COSArray) a).getObject(i));
        }
        for (COSDictionary o : kept) { // un'annotazione in comune con una pagina che resta
            COSBase a = o.getDictionaryObject(COSName.ANNOTS);
            if (a instanceof COSArray) for (int i = 0; i < ((COSArray) a).size(); i++) notes.remove(((COSArray) a).getObject(i));
        }
        for (COSName n : new COSName[] { COSName.RESOURCES, COSName.MEDIA_BOX, COSName.CROP_BOX, COSName.ROTATE }) tree.removeItem(n);
        tree.setItem(COSName.KIDS, kids);
        tree.setInt(COSName.COUNT, kids.size());
        root.removeItem(LABELS); // numeravano l'ordine di prima
        if (gone.isEmpty()) return;

        if (pointsTo(cat, root.getDictionaryObject(OPEN), gone)) root.removeItem(OPEN);
        root.removeItem(THREADS);
        // La struttura per gli screen reader contiene anche testo delle pagine tolte, e da sola non si può dividere.
        root.removeItem(TREE);
        root.removeItem(MARK);
        for (COSDictionary o : kept) o.removeItem(PARENTS);
        COSBase lines = root.getDictionaryObject(OUTLINES);
        if (lines instanceof COSDictionary && prune(cat, (COSDictionary) lines, gone, new HashSet<>()) == 0) root.removeItem(OUTLINES);
        COSBase form = root.getDictionaryObject(FORM);
        if (form instanceof COSDictionary && !notes.isEmpty()) {
            ((COSDictionary) form).removeItem(COSName.getPDFName("XFA"));
            unfield(((COSDictionary) form).getDictionaryObject(FIELDS), notes, 0);
        }
        // Un collegamento può ancora nominare la pagina tolta: di lei resta solo un guscio vuoto.
        for (COSDictionary o : gone) for (COSName n : new ArrayList<>(o.keySet())) if (!n.equals(COSName.TYPE)) o.removeItem(n);
        for (COSBase b : notes) if (b instanceof COSDictionary) for (COSName n : new ArrayList<>(((COSDictionary) b).keySet())) ((COSDictionary) b).removeItem(n);
    }

    private static boolean pointsTo(PDDocumentCatalog cat, COSBase dest, Set<COSDictionary> gone) {
        if (dest instanceof COSDictionary) {
            COSDictionary a = (COSDictionary) dest;
            return pointsTo(cat, a.containsKey(COSName.D) ? a.getDictionaryObject(COSName.D) : null, gone);
        }
        if (dest instanceof COSArray) return ((COSArray) dest).size() > 0 && ((COSArray) dest).getObject(0) instanceof COSDictionary && gone.contains(((COSArray) dest).getObject(0));
        if (dest instanceof COSString || dest instanceof COSName) {
            try {
                String name = dest instanceof COSName ? ((COSName) dest).getName() : ((COSString) dest).getString();
                com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.destination.PDPageDestination p =
                    cat.findNamedDestinationPage(new com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.destination.PDNamedDestination(name));
                return p != null && p.getPage() != null && gone.contains(p.getPage().getCOSObject());
            } catch (IOException | RuntimeException e) {
                return false;
            }
        }
        return false;
    }

    /** Toglie i segnalibri delle pagine eliminate. Uno con sottovoci ancora valide resta, senza destinazione. Risponde quanti ne restano. */
    private static int prune(PDDocumentCatalog cat, COSDictionary node, Set<COSDictionary> gone, Set<COSDictionary> seen) {
        List<COSDictionary> keep = new ArrayList<>();
        int total = 0;
        for (COSBase b = node.getDictionaryObject(FIRST); b instanceof COSDictionary && seen.add((COSDictionary) b); b = ((COSDictionary) b).getDictionaryObject(NEXT)) {
            COSDictionary item = (COSDictionary) b;
            int below = item.containsKey(FIRST) ? prune(cat, item, gone, seen) : 0;
            boolean dead = pointsTo(cat, item.getDictionaryObject(COSName.DEST), gone) || pointsTo(cat, item.getDictionaryObject(COSName.A), gone);
            if (dead && below == 0) continue;
            if (dead) {
                item.removeItem(COSName.DEST);
                item.removeItem(COSName.A);
            }
            keep.add(item);
            total += 1 + below;
        }
        for (int i = 0; i < keep.size(); i++) {
            COSDictionary item = keep.get(i);
            if (i > 0) item.setItem(PREV, keep.get(i - 1)); else item.removeItem(PREV);
            if (i < keep.size() - 1) item.setItem(NEXT, keep.get(i + 1)); else item.removeItem(NEXT);
        }
        if (keep.isEmpty()) {
            node.removeItem(FIRST);
            node.removeItem(LAST);
            node.removeItem(COSName.COUNT);
        } else {
            node.setItem(FIRST, keep.get(0));
            node.setItem(LAST, keep.get(keep.size() - 1));
            if (node.getInt(COSName.COUNT, 0) != 0) node.setInt(COSName.COUNT, node.getInt(COSName.COUNT, 0) < 0 ? -keep.size() : total);
        }
        return total;
    }

    /** Toglie dai moduli i campi che stavano solo nelle pagine eliminate. Risponde se l'elenco è rimasto vuoto. */
    private static boolean unfield(COSBase list, Set<COSBase> notes, int deep) {
        if (!(list instanceof COSArray) || deep > 30) return false;
        COSArray a = (COSArray) list;
        for (int i = a.size() - 1; i >= 0; i--) {
            COSBase f = a.getObject(i);
            if (notes.contains(f) || (f instanceof COSDictionary && ((COSDictionary) f).containsKey(COSName.KIDS) && unfield(((COSDictionary) f).getDictionaryObject(COSName.KIDS), notes, deep + 1))) a.remove(i);
        }
        return a.size() == 0;
    }

    /* ---------- testo ---------- */

    /** Il testo già presente nelle pagine, una alla volta. */
    static final class Texts implements Closeable {

        private final PDDocument d;
        private final PDFTextStripper s;

        Texts(Context c, ParcelFileDescriptor file, String password) throws IOException {
            d = load(c, file, password);
            if (!d.getCurrentAccessPermission().canExtractContent()) {
                d.close();
                throw new Forbidden();
            }
            s = new PDFTextStripper();
            s.setSortByPosition(true);
        }

        String of(int page) {
            try {
                s.setStartPage(page + 1);
                s.setEndPage(page + 1);
                return s.getText(d).trim();
            } catch (IOException | RuntimeException e) {
                return ""; // un font rovinato: si legge dall'immagine
            }
        }

        @Override
        public void close() throws IOException {
            d.close();
        }
    }

    /** Un font senza disegni, come quello di Tesseract: le lettere non si vedono, ma si cercano e si copiano in ogni lingua. */
    private static final class Font {

        final COSDictionary font = new COSDictionary();

        Font(Context c, PDDocument d) throws IOException {
            COSDictionary info = new COSDictionary(), desc = new COSDictionary(), cid = new COSDictionary();
            info.setString(COSName.REGISTRY, "Adobe");
            info.setString(COSName.ORDERING, "Identity");
            info.setInt(COSName.SUPPLEMENT, 0);
            ByteArrayOutputStream ttf = new ByteArrayOutputStream();
            try (InputStream in = c.getAssets().open("vuoto.ttf")) {
                Files.pour(in, ttf);
            }
            COSStream program = stream(d, ttf.toByteArray());
            program.setInt(COSName.LENGTH1, ttf.size());
            desc.setItem(COSName.TYPE, COSName.FONT_DESC);
            desc.setName(COSName.FONT_NAME, "GlyphLessFont");
            for (Object[] v : new Object[][] { { "Ascent", 1000 }, { "CapHeight", 1000 }, { "Descent", -1 }, { "Flags", 5 }, { "ItalicAngle", 0 }, { "StemV", 80 } }) desc.setInt((String) v[0], (Integer) v[1]);
            COSArray box = new COSArray();
            for (int n : new int[] { 0, 0, 500, 1000 }) box.add(COSInteger.get(n));
            desc.setItem(COSName.FONT_BBOX, box);
            desc.setItem(COSName.FONT_FILE2, program);
            byte[] one = new byte[1 << 17];
            for (int i = 1; i < one.length; i += 2) one[i] = 1; // ogni carattere usa l'unico segno, vuoto
            cid.setItem(COSName.TYPE, COSName.FONT);
            cid.setItem(COSName.SUBTYPE, COSName.getPDFName("CIDFontType2"));
            cid.setName(COSName.BASE_FONT, "GlyphLessFont");
            cid.setItem(COSName.CIDSYSTEMINFO, info);
            cid.setItem(COSName.FONT_DESC, desc);
            cid.setItem(COSName.CID_TO_GID_MAP, stream(d, one));
            cid.setInt(COSName.DW, 500);
            COSArray below = new COSArray();
            below.add(cid);
            font.setItem(COSName.TYPE, COSName.FONT);
            font.setItem(COSName.SUBTYPE, COSName.TYPE0);
            font.setName(COSName.BASE_FONT, "GlyphLessFont");
            font.setItem(COSName.ENCODING, COSName.IDENTITY_H);
            font.setItem(COSName.DESCENDANT_FONTS, below);
            font.setItem(COSName.TO_UNICODE, stream(d, ("/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n"
                + "1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n1 beginbfrange\n<0000> <FFFF> <0000>\nendbfrange\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n").getBytes("US-ASCII")));
        }

        private static COSStream stream(PDDocument d, byte[] data) throws IOException {
            COSStream s = d.getDocument().createCOSStream();
            try (OutputStream o = s.createOutputStream(COSName.FLATE_DECODE)) {
                o.write(data);
            }
            return s;
        }
    }

    private static void layer(PDDocument d, PDPage page, List<Word> words, Font font, int rot) throws IOException {
        PDRectangle box = page.getCropBox();
        // Le risorse possono essere in comune con altre pagine: se ne fa una copia, leggera.
        COSDictionary res = new COSDictionary();
        PDResources had = page.getResources();
        if (had != null) res.addAll(had.getCOSObject());
        COSDictionary fonts = new COSDictionary();
        COSBase old = res.getDictionaryObject(COSName.FONT);
        if (old instanceof COSDictionary) fonts.addAll((COSDictionary) old);
        fonts.setItem(OCR, font.font);
        res.setItem(COSName.FONT, fonts);
        page.setResources(new PDResources(res));

        StringBuilder s = new StringBuilder("q BT 3 Tr\n");
        for (Word w : words) {
            PointF a = at(box, rot, w.x0, w.y0), b = at(box, rot, w.x1, w.y1), top = at(box, rot, w.x0 + w.ux, w.y0 + w.uy);
            double wide = Math.hypot(b.x - a.x, b.y - a.y), high = Math.hypot(top.x - a.x, top.y - a.y);
            if (w.text.isEmpty() || wide < .1 || high < .1) continue;
            double cos = (b.x - a.x) / wide, sin = (b.y - a.y) / wide, size = Math.max(1, high);
            s.append('/').append(OCR.getName()).append(' ').append(n(size)).append(" Tf ").append(n(100 * wide / (.5 * size * w.text.length()))).append(" Tz ")
                .append(n(cos)).append(' ').append(n(sin)).append(' ').append(n(-sin)).append(' ').append(n(cos)).append(' ').append(n(a.x)).append(' ').append(n(a.y)).append(" Tm <");
            String t = w.last ? w.text : w.text + ' ';
            for (int i = 0; i < t.length(); i++) s.append(String.format(Locale.ROOT, "%04X", (int) t.charAt(i)));
            s.append("> Tj\n");
        }
        s.append("ET Q\n");
        try (PDPageContentStream out = new PDPageContentStream(d, page, PDPageContentStream.AppendMode.APPEND, true, true)) {
            out.appendRawCommands(s.toString());
        }
    }

    private static String n(double v) {
        return String.format(Locale.ROOT, "%.3f", v);
    }
}
