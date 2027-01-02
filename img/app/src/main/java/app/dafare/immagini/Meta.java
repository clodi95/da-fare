package app.dafare.immagini;

import java.io.*;
import java.nio.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/**
 * I dati della foto: data, fotocamera, scatto, luogo, descrizione e parole chiave. Non cambiano mai: toglierne uno è crearne altri.
 * Nel file nuovo si riscrivono uno per uno, da un elenco: miniature, anteprime e dati dei produttori mostrerebbero ancora
 * quello che si è tagliato o nascosto, quindi restano fuori sempre.
 */
final class Meta {

    private static final int[] MAIN = { 0x10f, 0x110, 0x131, 0x132, 0x13b, 0x8298, 0x9c9b, 0x9c9c, 0x9c9d, 0x9c9f },
        SHOT = { 0x829a, 0x829d, 0x8822, 0x8827, 0x9003, 0x9004, 0x9010, 0x9011, 0x9012, 0x9201, 0x9202, 0x9203, 0x9204, 0x9205, 0x9206, 0x9207, 0x9208, 0x9209, 0x920a, 0x9286, 0x9290, 0x9291, 0x9292, 0xa402, 0xa403, 0xa404, 0xa405, 0xa406, 0xa431, 0xa432, 0xa433, 0xa434, 0xa435 };
    private static final int[] BYTES = { 0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8 };

    /** Le voci che si vedono e si tolgono, e i campi di ognuna. */
    static final String[] NAMES = { "Data e ora", "Luogo", "Fotocamera", "Obiettivo", "Scatto", "Programma", "Autore", "Titolo e commenti", "Parole chiave" };
    private static final int PLACE = 1, SUBJECT = 8;
    private static final int[][] GROUPS = { { 0x132, 0x9003, 0x9004, 0x9010, 0x9011, 0x9012, 0x9290, 0x9291, 0x9292 }, {}, { 0x10f, 0x110, 0xa431 }, { 0xa432, 0xa433, 0xa434, 0xa435 },
        { 0x829a, 0x829d, 0x8822, 0x8827, 0x9201, 0x9202, 0x9203, 0x9204, 0x9205, 0x9206, 0x9207, 0x9208, 0x9209, 0x920a, 0xa402, 0xa403, 0xa404, 0xa405, 0xa406 }, { 0x131 }, { 0x13b, 0x8298, 0x9c9d }, { 0x9286, 0x9c9b, 0x9c9c, 0x9c9f }, {} };
    static final Meta NONE = new Meta(ByteOrder.LITTLE_ENDIAN, List.of(), List.of(), List.of(), "", "");

    private final ByteOrder order;
    private final List<Tag> main, shot, place;
    final String description;
    private final String subject; // le parole chiave, com'erano scritte in XMP

    private Meta(ByteOrder order, List<Tag> main, List<Tag> shot, List<Tag> place, String description, String subject) {
        this.order = order;
        this.main = main;
        this.shot = shot;
        this.place = place;
        this.description = description;
        this.subject = subject;
    }

    boolean empty() {
        return description.isEmpty() && subject.isEmpty() && main.isEmpty() && shot.isEmpty() && place.isEmpty();
    }

    Meta describe(String s) {
        return s.equals(description) ? this : new Meta(order, main, shot, place, s, subject);
    }

    Meta without(int group) {
        List<Integer> out = new ArrayList<>();
        for (int i : GROUPS[group]) out.add(i);
        List<Tag> m = new ArrayList<>(main), s = new ArrayList<>(shot);
        m.removeIf((t) -> out.contains(t.id));
        s.removeIf((t) -> out.contains(t.id));
        return new Meta(order, m, s, group == PLACE ? List.of() : place, description, group == SUBJECT ? "" : subject);
    }

    /** Cosa dice una voce, o null se nella foto non c'è. */
    String says(int group) {
        if (group == PLACE) return place.isEmpty() ? null : where();
        if (group == SUBJECT) {
            StringBuilder s = new StringBuilder();
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("<rdf:li[^>]*>([^<]*)</rdf:li>").matcher(subject);
            while (m.find()) s.append(s.length() > 0 ? ", " : "").append(plain(m.group(1)));
            return subject.isEmpty() ? null : s.length() == 0 ? "presenti" : s.toString();
        }
        boolean any = false;
        List<String> l = new ArrayList<>();
        for (int id : GROUPS[group]) {
            Tag t = find(id);
            if (t == null) continue;
            any = true;
            String s = t.type == 2 ? new String(t.data, StandardCharsets.UTF_8).split("\0", 2)[0].trim() : id >= 0x9c9b && id <= 0x9c9f ? new String(t.data, StandardCharsets.UTF_16LE).split("\0", 2)[0].trim() : id == 0x9286 && t.data.length > 8 ? new String(t.data, 8, t.data.length - 8, StandardCharsets.UTF_8).replace("\0", "").trim() : "";
            double v = number(t, 0);
            if (id == 0x829a && v > 0) s = v >= .3 ? dec(v) + " s" : "1/" + Math.round(1 / v) + " s";
            if (id == 0x829d && v > 0) s = "f/" + dec(v);
            if (id == 0x8827 && v > 0) s = "ISO " + Math.round(v);
            if (id == 0x920a && v > 0) s = dec(v) + " mm";
            if (group == 0) s = !l.isEmpty() || id >= 0x9010 ? "" : s.replaceFirst("^(\\d{4}):(\\d\\d):(\\d\\d) (\\d\\d:\\d\\d).*", "$3/$2/$1, $4");
            if (!s.isEmpty() && !l.contains(s)) l.add(s);
        }
        return !any ? null : l.isEmpty() ? "presenti" : String.join(", ", l);
    }

    private static String dec(double v) {
        return String.format(Locale.ITALY, v == Math.rint(v) ? "%.0f" : "%.1f", v);
    }

    private String where() {
        Tag a = null, b = null, ns = null, ew = null;
        for (Tag t : place) if (t.id == 2) a = t; else if (t.id == 4) b = t; else if (t.id == 1) ns = t; else if (t.id == 3) ew = t;
        if (a == null || b == null || a.count < 3 || b.count < 3) return "presente";
        double x = number(a, 0) + number(a, 1) / 60 + number(a, 2) / 3600, y = number(b, 0) + number(b, 1) / 60 + number(b, 2) / 3600;
        return String.format(Locale.ITALY, "%.5f° %s, %.5f° %s", x, ns != null && ns.data[0] == 'S' ? "S" : "N", y, ew != null && ew.data[0] == 'W' ? "O" : "E");
    }

    private double number(Tag t, int i) {
        ByteBuffer b = ByteBuffer.wrap(t.data).order(order);
        int at = i * BYTES[t.type];
        if (t.data.length < at + BYTES[t.type]) return 0;
        return t.type == 3 ? b.getShort(at) & 0xffff : t.type == 4 ? b.getInt(at) : t.type == 5 || t.type == 10 ? b.getInt(at + 4) == 0 ? 0 : (double) b.getInt(at) / b.getInt(at + 4) : 0;
    }

    private Tag find(int id) {
        for (Tag t : main) if (t.id == id) return t;
        for (Tag t : shot) if (t.id == id) return t;
        return null;
    }

    /* ---------- lettura ---------- */

    /** I dati stanno all'inizio del file, in JPEG, PNG e di solito HEIC; in fondo nei WebP. */
    static Meta read(InputStream in) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream(1 << 20);
        byte[] b = new byte[1 << 16];
        for (int n, most = 1 << 20; o.size() < most && (n = in.read(b)) > 0; ) {
            if (o.size() == 0 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F') most = 32 << 20;
            o.write(b, 0, n);
        }
        return of(o.toByteArray());
    }

    static Meta of(byte[] b) {
        Meta m = NONE;
        for (int i = 0; i + 16 < b.length; i++) {
            int t = b[i] == 'E' && b[i + 1] == 'x' && b[i + 2] == 'i' && b[i + 3] == 'f' && b[i + 4] == 0 ? i + 6 : b[i] == 'e' && b[i + 1] == 'X' && b[i + 2] == 'I' && b[i + 3] == 'f' ? i + 4 : b[i] == 'E' && b[i + 1] == 'X' && b[i + 2] == 'I' && b[i + 3] == 'F' ? i + 8 : 0;
            if (t == 0 || !(b[t] == 'I' && b[t + 1] == 'I' && b[t + 2] == 42 || b[t] == 'M' && b[t + 1] == 'M' && b[t + 3] == 42)) continue;
            try {
                m = parse(ByteBuffer.wrap(b, t, b.length - t).slice());
            } catch (RuntimeException ignored) {} // rovinati: si fa senza
            break;
        }
        String s = new String(b, StandardCharsets.ISO_8859_1), subject = between(s, "<dc:subject>", "</dc:subject>"), d = between(s, "<dc:description>", "</dc:description>");
        java.util.regex.Matcher li = java.util.regex.Pattern.compile("<rdf:li[^>]*>([^<]*)</rdf:li>").matcher(d);
        d = li.find() ? plain(utf(li.group(1))) : "";
        if (d.isEmpty()) d = m.description;
        if (d.isEmpty()) d = caption(b, s);
        return new Meta(m.order, m.main, m.shot, m.place, d.trim(), utf(subject));
    }

    private static String utf(String latin) {
        return new String(latin.getBytes(StandardCharsets.ISO_8859_1), StandardCharsets.UTF_8);
    }

    private static String between(String s, String a, String b) {
        int from = s.indexOf(a), to = s.indexOf(b, Math.max(0, from));
        return from < 0 || to < 0 || to - from > 40_000 ? "" : s.substring(from + a.length(), to);
    }

    /** La didascalia IPTC delle foto più vecchie. */
    private static String caption(byte[] b, String s) {
        int i = s.indexOf("Photoshop 3.0\0");
        int at = i < 0 ? -1 : s.indexOf("\u001c\u0002\u0078", i);
        if (at < 0 || at > i + 65_000 || at + 5 > b.length) return "";
        int n = (b[at + 3] & 255) << 8 | b[at + 4] & 255;
        return n > 0x7fff || at + 5 + n > b.length ? "" : new String(b, at + 5, n, StandardCharsets.UTF_8);
    }

    private static String plain(String s) {
        return s.replace("&#xA;", "\n").replace("&#10;", "\n").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&");
    }

    private static final class Tag {
        int id, type, count;
        byte[] data;
    }

    private static List<Tag> dir(ByteBuffer b, int at, int[] allow) {
        List<Tag> l = new ArrayList<>();
        if (at <= 0 || at + 2 > b.limit()) return l;
        int n = b.getShort(at) & 0xffff;
        for (int p = at + 2; n-- > 0 && p + 12 <= b.limit(); p += 12) {
            Tag t = new Tag();
            t.id = b.getShort(p) & 0xffff;
            t.type = b.getShort(p + 2) & 0xffff;
            t.count = b.getInt(p + 4);
            int id = t.id;
            if (allow == null ? id > 0x1f : Arrays.stream(allow).noneMatch((x) -> x == id)) continue;
            if (t.type < 1 || t.type > 12 || t.count < 1 || t.count > 4000) continue;
            int size = BYTES[t.type] * t.count, q = size > 4 ? b.getInt(p + 8) : p + 8;
            if (size > 4000 || q < 0 || q + size > b.limit()) continue;
            t.data = new byte[size];
            for (int i = 0; i < size; i++) t.data[i] = b.get(q + i);
            l.add(t);
        }
        return l;
    }

    private static int pointer(ByteBuffer b, int at, int tag) {
        int n = b.getShort(at) & 0xffff;
        for (int p = at + 2; n-- > 0 && p + 12 <= b.limit(); p += 12) if ((b.getShort(p) & 0xffff) == tag) return b.getInt(p + 8);
        return 0;
    }

    private static Meta parse(ByteBuffer b) {
        b.order(b.get(0) == 'I' ? ByteOrder.LITTLE_ENDIAN : ByteOrder.BIG_ENDIAN);
        int at = b.getInt(4);
        List<Tag> d = dir(b, at, new int[] { 0x10e });
        return new Meta(b.order(), dir(b, at, MAIN), dir(b, pointer(b, at, 0x8769), SHOT), dir(b, pointer(b, at, 0x8825), null), d.isEmpty() ? "" : new String(d.get(0).data, StandardCharsets.UTF_8).split("\0", 2)[0], "");
    }

    /* ---------- scrittura ---------- */

    private static int size(List<Tag> l) {
        int n = 6 + 12 * l.size();
        for (Tag t : l) if (t.data.length > 4) n += t.data.length + 1 & ~1;
        return n;
    }

    private static Tag tag(int id, int type, int count, byte[] data) {
        Tag t = new Tag();
        t.id = id;
        t.type = type;
        t.count = count;
        t.data = data;
        return t;
    }

    byte[] tiff() {
        List<Tag> main = new ArrayList<>(this.main), shot = new ArrayList<>(this.shot), place = new ArrayList<>(this.place);
        if (!description.isEmpty()) {
            byte[] d = cut(description, 30_000).getBytes(StandardCharsets.UTF_8);
            main.add(tag(0x10e, 2, d.length + 1, Arrays.copyOf(d, d.length + 1)));
        }
        if (main.isEmpty() && shot.isEmpty() && place.isEmpty()) return null;
        if (!shot.isEmpty()) main.add(tag(0x8769, 4, 1, new byte[4]));
        if (!place.isEmpty()) main.add(tag(0x8825, 4, 1, new byte[4]));
        int next = 8 + size(main);
        for (Tag t : main) if (t.id == 0x8769 || t.id == 0x8825) {
            ByteBuffer.wrap(t.data).order(order).putInt(next);
            next += size(t.id == 0x8769 ? shot : place);
        }
        ByteBuffer o = ByteBuffer.allocate(next).order(order);
        byte mark = (byte) (order == ByteOrder.LITTLE_ENDIAN ? 'I' : 'M');
        o.put(mark).put(mark).putShort((short) 42).putInt(8);
        for (List<Tag> l : List.of(main, shot, place)) {
            if (l.isEmpty()) continue;
            l.sort((x, y) -> x.id - y.id);
            int data = o.position() + 6 + 12 * l.size();
            o.putShort((short) l.size());
            for (Tag t : l) {
                o.putShort((short) t.id).putShort((short) t.type).putInt(t.count);
                if (t.data.length <= 4) o.put(Arrays.copyOf(t.data, 4)); else {
                    o.putInt(data);
                    for (int i = 0; i < t.data.length; i++) o.put(data + i, t.data[i]);
                    data += t.data.length + 1 & ~1;
                }
            }
            o.putInt(0); // nessuna miniatura dopo
            o.position(data);
        }
        return o.array();
    }

    /** Al massimo n byte, senza spezzare una lettera: un campo di JPEG non ne tiene di più. */
    static String cut(String s, int n) {
        while (s.getBytes(StandardCharsets.UTF_8).length > n) s = s.substring(0, s.offsetByCodePoints(s.length(), -Math.max(1, Math.min(s.codePointCount(0, s.length()), s.getBytes(StandardCharsets.UTF_8).length - n) / 4)));
        return s;
    }

    /** Il pezzo di XMP con descrizione e parole chiave, o "" se non ci sono. */
    String rdf() {
        if (description.isEmpty() && subject.isEmpty()) return "";
        String d = cut(description, 30_000).replaceAll("[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f]", "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\n", "&#xA;");
        return "<rdf:Description rdf:about=\"\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\">" + (d.isEmpty() ? "" : "<dc:description><rdf:Alt><rdf:li xml:lang=\"x-default\">" + d + "</rdf:li></rdf:Alt></dc:description>")
            + (subject.isEmpty() ? "" : "<dc:subject>" + subject + "</dc:subject>") + "</rdf:Description>";
    }

    byte[] xmp() {
        String r = rdf();
        return r.isEmpty() ? null : ("<?xpacket begin=\"\uFEFF\" id=\"W5M0MpCehiHzreSzNTczkc9d\"?><x:xmpmeta xmlns:x=\"adobe:ns:meta/\"><rdf:RDF xmlns:rdf=\"http://www.w3.org/1999/02/22-rdf-syntax-ns#\">" + r + "</rdf:RDF></x:xmpmeta><?xpacket end=\"r\"?>").getBytes(StandardCharsets.UTF_8);
    }

    private static final byte[] EXIF = "Exif\0\0".getBytes(StandardCharsets.ISO_8859_1), XMP = "http://ns.adobe.com/xap/1.0/\0".getBytes(StandardCharsets.ISO_8859_1);

    /**
     * L'inizio di un JPEG appena scritto (fino ai dati dell'immagine), con i dati della foto dentro. Le foto HDR hanno già il loro XMP,
     * e la lunghezza della prima delle due immagini scritta in un indice (MPF): si completano tutti e due.
     */
    byte[] jpeg(byte[] head) {
        byte[] tiff = tiff();
        String rdf = rdf();
        ByteArrayOutputStream o = new ByteArrayOutputStream(head.length + 40_000);
        o.write(head, 0, 2);
        if (tiff != null && tiff.length < 65_000) segment(o, 0xe1, EXIF, tiff);
        int index = -1;
        boolean put = rdf.isEmpty();
        ByteArrayOutputStream rest = new ByteArrayOutputStream(head.length + 40_000);
        for (int i = 2; i + 4 <= head.length; ) {
            int kind = head[i + 1] & 255, n = (head[i + 2] & 255) << 8 | head[i + 3] & 255;
            if (kind == 0xda || i + 2 + n > head.length) {
                rest.write(head, i, head.length - i);
                break;
            }
            byte[] body = Arrays.copyOfRange(head, i + 4, i + 2 + n);
            if (kind == 0xe1 && !put && starts(body, XMP)) {
                String s = new String(body, XMP.length, body.length - XMP.length, StandardCharsets.UTF_8);
                int at = s.lastIndexOf("</rdf:RDF>");
                if (at > 0) {
                    byte[] all = (s.substring(0, at) + rdf + s.substring(at)).getBytes(StandardCharsets.UTF_8);
                    if (all.length < 65_000) {
                        segment(rest, kind, XMP, all);
                        put = true;
                        i += 2 + n;
                        continue;
                    }
                }
            }
            if (kind == 0xe2 && starts(body, new byte[] { 'M', 'P', 'F', 0 })) index = rest.size() + 4;
            segment(rest, kind, new byte[0], body);
            i += 2 + n;
        }
        if (!put) segment(o, 0xe1, XMP, xmp());
        int before = o.size();
        o.write(rest.toByteArray(), 0, rest.size());
        byte[] all = o.toByteArray();
        if (index >= 0) grow(all, before + index + 4, all.length - head.length);
        return all;
    }

    private static boolean starts(byte[] b, byte[] with) {
        return b.length >= with.length && Arrays.equals(Arrays.copyOf(b, with.length), with);
    }

    /** MPF: la prima immagine ora è più lunga di by. Le posizioni partono da dopo, quindi restano giuste. */
    private static void grow(byte[] all, int at, int by) {
        ByteBuffer b = ByteBuffer.wrap(all, at, all.length - at).slice();
        b.order(b.get(0) == 'I' ? ByteOrder.LITTLE_ENDIAN : ByteOrder.BIG_ENDIAN);
        int dir = b.getInt(4), n = b.getShort(dir);
        for (int p = dir + 2; n-- > 0; p += 12) if ((b.getShort(p) & 0xffff) == 0xb002) {
            int entry = b.getInt(p + 8);
            b.putInt(entry + 4, b.getInt(entry + 4) + by);
        }
    }

    private static void segment(ByteArrayOutputStream o, int kind, byte[] head, byte[] body) {
        int n = 2 + head.length + body.length;
        for (int v : new int[] { 0xff, kind, n >> 8, n & 255 }) o.write(v);
        o.write(head, 0, head.length);
        o.write(body, 0, body.length);
    }

    /** Da mettere nel PNG dopo il primo blocco. */
    byte[] png() {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        byte[] tiff = tiff(), xmp = xmp();
        if (tiff != null) chunk(o, "eXIf", tiff);
        if (xmp != null) {
            byte[] h = "XML:com.adobe.xmp\0\0\0\0\0".getBytes(StandardCharsets.ISO_8859_1), all = Arrays.copyOf(h, h.length + xmp.length);
            System.arraycopy(xmp, 0, all, h.length, xmp.length);
            chunk(o, "iTXt", all);
        }
        return o.toByteArray();
    }

    private static void chunk(ByteArrayOutputStream o, String name, byte[] body) {
        byte[] all = new byte[12 + body.length];
        ByteBuffer b = ByteBuffer.wrap(all).putInt(body.length).put(name.getBytes(StandardCharsets.ISO_8859_1)).put(body);
        java.util.zip.CRC32 c = new java.util.zip.CRC32();
        c.update(all, 4, 4 + body.length);
        b.putInt((int) c.getValue());
        o.write(all, 0, all.length);
    }

    /** Il WebP già scritto, con i dati della foto in fondo. */
    byte[] webp(byte[] b, int w, int h) {
        byte[] tiff = tiff(), xmp = xmp();
        if (tiff == null && xmp == null) return b;
        ByteBuffer o = ByteBuffer.allocate(b.length + 60 + (tiff == null ? 0 : tiff.length) + (xmp == null ? 0 : xmp.length)).order(ByteOrder.LITTLE_ENDIAN);
        boolean wide = b[12] == 'V' && b[15] == 'X';
        o.put(b, 0, 12);
        if (!wide) o.put("VP8X".getBytes(StandardCharsets.ISO_8859_1)).putInt(10).putInt(0).putShort((short) (w - 1)).put((byte) (w - 1 >> 16)).putShort((short) (h - 1)).put((byte) (h - 1 >> 16));
        o.put(b, 12, b.length - 12);
        o.put(20, (byte) (o.get(20) | (tiff == null ? 0 : 8) | (xmp == null ? 0 : 4)));
        for (int i = 0; i < 2; i++) {
            byte[] d = i == 0 ? tiff : xmp;
            if (d == null) continue;
            o.put((i == 0 ? "EXIF" : "XMP ").getBytes(StandardCharsets.ISO_8859_1)).putInt(d.length).put(d);
            if (d.length % 2 != 0) o.put((byte) 0);
        }
        o.putInt(4, o.position() - 8);
        return Arrays.copyOf(o.array(), o.position());
    }

    /* ---------- se Android chiude l'app ---------- */

    void save(DataOutputStream o) throws IOException {
        byte[] t = tiff();
        for (byte[] b : new byte[][] { t == null ? new byte[0] : t, description.getBytes("UTF-8"), subject.getBytes("UTF-8") }) {
            o.writeInt(b.length);
            o.write(b);
        }
    }

    static Meta load(DataInputStream i) throws IOException {
        byte[][] b = new byte[3][];
        for (int k = 0; k < 3; k++) i.readFully(b[k] = new byte[i.readInt()]);
        Meta m = b[0].length == 0 ? NONE : parse(ByteBuffer.wrap(b[0]));
        return new Meta(m.order, m.main, m.shot, m.place, new String(b[1], "UTF-8"), new String(b[2], "UTF-8"));
    }
}
