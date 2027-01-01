package app.dafare.pdf;

/** Una parola riconosciuta: gli angoli in basso a sinistra e a destra e l'altezza, in frazioni della pagina com'è nel file. */
final class Word {

    final String text;
    final float x0, y0, x1, y1; // linea di base, nel verso della lettura
    final float ux, uy; // dalla base alla cima
    final boolean last; // ultima della riga

    Word(String text, float x0, float y0, float x1, float y1, float ux, float uy, boolean last) {
        this.text = text;
        this.x0 = x0;
        this.y0 = y0;
        this.x1 = x1;
        this.y1 = y1;
        this.ux = ux;
        this.uy = uy;
        this.last = last;
    }
}
