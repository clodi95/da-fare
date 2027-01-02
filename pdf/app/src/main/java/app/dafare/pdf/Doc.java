package app.dafare.pdf;

import java.util.*;

/**
 * Le pagine come le vuole l'utente. Il PDF non si tocca finché non si salva: ruotare, ritagliare, spostare ed eliminare
 * cambiano solo questo elenco, e annullare è rimettere l'elenco di prima.
 */
final class Doc {

    /** Una pagina non cambia mai: modificarla è crearne un'altra. */
    static final class Page {

        final int src; // indice nel file
        final int rot; // gradi in più, in senso orario: 0, 90, 180, 270
        final Crop crop; // null: intera
        final List<Mark> marks; // annotazioni, dalla più vecchia

        Page(int src, int rot, Crop crop) {
            this(src, rot, crop, Collections.emptyList());
        }

        Page(int src, int rot, Crop crop, List<Mark> marks) {
            this.marks = marks;
            this.src = src;
            this.rot = rot;
            this.crop = crop;
        }

        Page turn(int by) {
            return new Page(src, Math.floorMod(rot + by, 360), crop, marks);
        }

        Page cut(Crop c) {
            return new Page(src, rot, c == null || c.whole() ? null : c, marks);
        }

        Page note(List<Mark> m) {
            return new Page(src, rot, crop, Collections.unmodifiableList(new ArrayList<>(m)));
        }

        @Override
        public boolean equals(Object o) {
            return o instanceof Page && ((Page) o).src == src && ((Page) o).rot == rot && Objects.equals(((Page) o).crop, crop) && ((Page) o).marks.equals(marks);
        }

        @Override
        public int hashCode() {
            return Objects.hash(src, rot, crop, marks);
        }
    }

    /** Parte visibile, in frazioni della pagina com'è nel file (prima della rotazione scelta qui). y va verso il basso. */
    static final class Crop {

        static final Crop ALL = new Crop(0, 0, 1, 1);
        final float l, t, r, b;

        Crop(float l, float t, float r, float b) {
            this.l = l;
            this.t = t;
            this.r = r;
            this.b = b;
        }

        boolean whole() {
            return l <= .001f && t <= .001f && r >= .999f && b >= .999f;
        }

        @Override
        public boolean equals(Object o) {
            return o instanceof Crop && ((Crop) o).l == l && ((Crop) o).t == t && ((Crop) o).r == r && ((Crop) o).b == b;
        }

        @Override
        public int hashCode() {
            return Objects.hash(l, t, r, b);
        }
    }

    final int count; // pagine nel file
    List<Page> pages;
    private List<Page> saved;
    private final Deque<List<Page>> back = new ArrayDeque<>(), ahead = new ArrayDeque<>();

    Doc(int count) {
        this.count = count;
        List<Page> l = new ArrayList<>(count);
        for (int i = 0; i < count; i++) l.add(new Page(i, 0, null));
        pages = saved = Collections.unmodifiableList(l);
    }

    boolean set(List<Page> next) {
        if (next.equals(pages)) return false;
        back.push(pages);
        if (back.size() > 100) back.removeLast();
        ahead.clear();
        pages = Collections.unmodifiableList(new ArrayList<>(next));
        return true;
    }

    boolean canUndo() {
        return !back.isEmpty();
    }

    boolean canRedo() {
        return !ahead.isEmpty();
    }

    void undo() {
        ahead.push(pages);
        pages = back.pop();
    }

    void redo() {
        back.push(pages);
        pages = ahead.pop();
    }

    boolean changed() {
        return !pages.equals(saved);
    }

    void markSaved() {
        saved = pages;
    }

    /** Le pagine scelte (per indice nel file) o, se non ce ne sono, tutte. */
    List<Integer> places(Set<Integer> chosen) {
        List<Integer> l = new ArrayList<>();
        for (int i = 0; i < pages.size(); i++) if (chosen.isEmpty() || chosen.contains(pages.get(i).src)) l.add(i);
        return l;
    }

    boolean turn(Set<Integer> chosen, int by) {
        List<Page> n = new ArrayList<>(pages);
        for (int i : places(chosen)) n.set(i, n.get(i).turn(by));
        return set(n);
    }

    boolean cut(Set<Integer> chosen, Crop c) {
        List<Page> n = new ArrayList<>(pages);
        for (int i : places(chosen)) n.set(i, n.get(i).cut(c));
        return set(n);
    }

    boolean note(int place, List<Mark> marks) {
        List<Page> n = new ArrayList<>(pages);
        n.set(place, n.get(place).note(marks));
        return set(n);
    }

    /** Le annotazioni che erano già nel file diventano modificabili: ci sono da sempre, quindi anche in tutto ciò che si può annullare. */
    void lift(Map<Integer, List<Mark>> had) {
        pages = lifted(pages, had);
        saved = lifted(saved, had);
        for (Deque<List<Page>> q : Arrays.asList(back, ahead)) {
            List<List<Page>> l = new ArrayList<>(q);
            q.clear();
            for (List<Page> one : l) q.addLast(lifted(one, had));
        }
    }

    private static List<Page> lifted(List<Page> l, Map<Integer, List<Mark>> had) {
        List<Page> n = new ArrayList<>(l);
        for (int i = 0; i < n.size(); i++) {
            List<Mark> old = had.get(n.get(i).src);
            if (old == null) continue;
            List<Mark> all = new ArrayList<>(old);
            all.addAll(n.get(i).marks);
            n.set(i, n.get(i).note(all));
        }
        return Collections.unmodifiableList(n);
    }

    /** false se resterebbe un PDF senza pagine. */
    boolean delete(Set<Integer> chosen) {
        List<Page> n = new ArrayList<>(pages);
        n.removeIf((p) -> chosen.contains(p.src));
        return !n.isEmpty() && set(n);
    }

    /** Mette le pagine scelte, nel loro ordine, subito dopo le prime "after" pagine attuali. */
    boolean move(Set<Integer> chosen, int after) {
        List<Page> head = new ArrayList<>(), mid = new ArrayList<>(), tail = new ArrayList<>();
        for (int i = 0; i < pages.size(); i++) {
            Page p = pages.get(i);
            (chosen.contains(p.src) ? mid : i < after ? head : tail).add(p);
        }
        head.addAll(mid);
        head.addAll(tail);
        return set(head);
    }

    List<Page> only(Set<Integer> chosen) {
        List<Page> l = new ArrayList<>();
        for (int i : places(chosen)) l.add(pages.get(i));
        return l;
    }

    String pack() {
        StringBuilder s = new StringBuilder();
        for (Page p : pages) {
            s.append(p.src).append(',').append(p.rot);
            if (p.crop != null) s.append(',').append(p.crop.l).append(',').append(p.crop.t).append(',').append(p.crop.r).append(',').append(p.crop.b);
            for (Mark m : p.marks) s.append('|').append(m.pack());
            s.append(';');
        }
        return s.toString();
    }

    /** Riprende da dove si era, se Android aveva chiuso l'app. */
    void unpack(String s) {
        List<Page> l = new ArrayList<>();
        for (String one : s.split(";")) {
            String[] parts = one.split("\\|"), f = parts[0].split(",");
            List<Mark> marks = new ArrayList<>();
            for (int i = 1; i < parts.length; i++) marks.add(Mark.unpack(parts[i]));
            int src = Integer.parseInt(f[0]);
            if (src >= count) return; // non è più lo stesso file
            l.add(new Page(src, Integer.parseInt(f[1]), f.length < 6 ? null : new Crop(Float.parseFloat(f[2]), Float.parseFloat(f[3]), Float.parseFloat(f[4]), Float.parseFloat(f[5])), marks));
        }
        if (!l.isEmpty()) set(l);
    }

    /** "1-3, 8, 12-" -> numeri di pagina da 1 a max. null se non si capisce. */
    static SortedSet<Integer> ranges(String text, int max) {
        SortedSet<Integer> out = new TreeSet<>();
        for (String p : text.trim().replaceAll("\\s*[-–]\\s*", "-").split("[,;\\s]+")) {
            if (p.isEmpty()) continue;
            if (!p.matches("\\d{1,6}|\\d{1,6}-\\d{0,6}|-\\d{1,6}")) return null;
            int d = p.indexOf('-');
            int a = d == 0 ? 1 : Integer.parseInt(d < 0 ? p : p.substring(0, d));
            int b = d < 0 ? a : d == p.length() - 1 ? max : Integer.parseInt(p.substring(d + 1));
            if (a < 1 || b > max || a > b) return null;
            for (int i = a; i <= b; i++) out.add(i);
        }
        return out.isEmpty() ? null : out;
    }

    /** L'inverso: 1,2,3,8 -> "1-3, 8". */
    static String describe(Collection<Integer> numbers) {
        StringBuilder s = new StringBuilder();
        int from = -1, last = -1;
        for (int n : new TreeSet<>(numbers)) {
            if (n != last + 1 || from < 0) {
                if (from >= 0) s.append(last > from ? "-" + last : "").append(", ");
                s.append(n);
                from = n;
            }
            last = n;
        }
        return from < 0 ? "" : s.append(last > from ? "-" + last : "").toString();
    }
}
