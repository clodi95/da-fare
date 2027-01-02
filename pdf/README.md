# Da fare PDF

App Android per modificare i PDF: ruotare, ritagliare, riordinare, estrarre ed eliminare pagine, annotarle (evidenziare, sottolineare, barrare, caselle di testo) e riconoscere il testo delle scansioni (OCR).
Funziona da sola (anche da "Apri con" e "Condividi") o chiamata da Da fare. L'unico permesso è la rete, e serve solo a sapere se c'è un APK nuovo (`Update`, che legge `app/apk.json` su `gh-pages`): i PDF non escono dal telefono, e anche l'OCR lavora lì.

## Come è fatta

- Java, senza framework. Le miniature le disegna `PdfRenderer` di Android, solo per le pagine visibili e su un thread a parte (`Render`).
- Le modifiche sono un elenco di pagine con rotazione e ritaglio (`Doc`): sono immediate e si annullano. Il file si riscrive una volta sola, salvando.
- PDFBox (`Engine`) si carica solo per salvare, estrarre e scrivere il testo; ML Kit (`Ocr`) solo la prima volta che si usa l'OCR.
- Il contenuto delle pagine non si ricomprime. Le pagine tolte non lasciano resti nel file (contenuto, segnalibri, campi).
- Il ritaglio cambia la parte visibile (`CropBox`): quello che resta fuori non si vede, ma è ancora nel file.
- Il testo dell'OCR è invisibile sopra la scansione (`assets/vuoto.ttf`, dal progetto Tesseract): si cerca e si copia. Riconosce le lingue in alfabeto latino.
- Le annotazioni (`Mark`, `Annotate`) sono quelle del formato PDF (`Notes`): Highlight, Underline, StrikeOut e FreeText, con il loro disegno, visibili anche altrove. Il testo delle caselle è a contorni, uguale su ogni programma, e il testo vero sta in `Contents`.
  Le posizioni delle parole le dà PDFBox la prima volta che si annota, o l'OCR. Quelle già nel file Android non le mostra: si leggono appena le pagine sono in vista, le disegna l'app, e si possono cambiare. Moduli compilati, timbri e disegni a mano fatti altrove invece non si vedono, ma restano nel file.
- I PDF con password restano protetti; su quelli firmati avvisa che la firma non varrà più.

## Accordo con Da fare

Da fare apre `app.dafare.pdf/.EditActivity` con azione `app.dafare.pdf.MODIFICA`, l'indirizzo `content://` del PDF e gli extra `nome` e `tema`
(`light`, `dark` o vuoto). Nella risposta `data` è il PDF modificato (manca se non è cambiato) e `clipData` sono i PDF estratti,
sempre dall'autorità `app.dafare.pdf.file`. Da fare la apre solo se è firmata con la sua stessa chiave.

## Comandi

Servono JDK 21, Android SDK 37 e la chiave di Da fare in `../android/` (vedi il README principale).

    ./gradlew :app:testDebugUnitTest
    python3 script/controlla.py app/build/prove originale.pdf   # ricontrolla i PDF prodotti dai test con altri lettori
    ./gradlew :app:assembleRelease                              # arm64; -Pabi=x86_64 per l'emulatore
