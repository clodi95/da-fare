package app.dafare.pdf;

import static org.junit.Assert.*;

import java.util.*;
import org.junit.Test;

public class DocTest {

    private static String order(Doc d) {
        StringBuilder s = new StringBuilder();
        for (Doc.Page p : d.pages) s.append(p.src);
        return s.toString();
    }

    private static Set<Integer> set(Integer... n) {
        return new HashSet<>(Arrays.asList(n));
    }

    @Test
    public void spostaEliminaAnnulla() {
        Doc d = new Doc(6);
        assertTrue(d.move(set(1, 4), 0));
        assertEquals("140235", order(d));
        assertTrue(d.move(set(1, 4), 6));
        assertEquals("023514", order(d));
        assertTrue(d.move(set(5), 1));
        assertEquals("052314", order(d));
        assertTrue(d.delete(set(0, 5)));
        assertEquals("2314", order(d));
        assertFalse(d.delete(set(1, 2, 3, 4)));
        for (int i = 0; i < 4; i++) d.undo();
        assertFalse(d.canUndo() || d.changed());
        d.redo();
        assertEquals("140235", order(d));
    }

    @Test
    public void ruotaERitaglia() {
        Doc d = new Doc(3);
        d.turn(set(1), -90);
        assertEquals(270, d.pages.get(1).rot);
        d.turn(Collections.emptySet(), 90);
        assertEquals(0, d.pages.get(1).rot);
        assertEquals(90, d.pages.get(2).rot);
        d.cut(set(2), new Doc.Crop(.1f, .2f, .8f, .9f));
        Doc e = new Doc(3);
        e.unpack(d.pack());
        assertEquals(d.pages, e.pages);
        d.cut(set(2), Doc.Crop.ALL);
        assertNull(d.pages.get(2).crop);
        for (int i = 0; i < 4; i++) d.turn(Collections.emptySet(), 90);
        new Doc(2).unpack(d.pack()); // un file più corto: non si applica
    }

    @Test
    public void intervalli() {
        assertEquals("[1, 2, 3, 8, 10, 11, 12]", String.valueOf(Doc.ranges("1-3, 8 10 -", 12)));
        assertEquals("[1, 2, 5]", String.valueOf(Doc.ranges("-2;5", 12)));
        for (String bad : new String[] { "", "0", "13", "5-2", "a", "1--3", "99999999" }) assertNull(bad, Doc.ranges(bad, 12));
        assertEquals("1-3, 8, 10-11", Doc.describe(Arrays.asList(8, 1, 2, 3, 11, 10)));
        assertEquals("", Doc.describe(Collections.emptyList()));
    }
}
