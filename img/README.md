# Da fare Editor Immagini

App Android per modificare le immagini: ritagliare, ruotare (di 90° o di quanto si vuole), disegnare e cancellare, nascondere zone, scrivere, ridimensionare, leggere il testo (OCR), rivedere i dati della foto, salvare in JPEG, PNG, WebP o PDF.
Funziona da sola (anche da "Apri con" e "Condividi") o chiamata da Da fare. L'unico permesso è la rete, e serve solo a sapere se c'è un APK nuovo (`Update`): le immagini non escono dal telefono, e anche l'OCR lavora lì.

## Come è fatta

- Java, senza framework. Lo stato (`Edit`) è un riquadro sull'originale, una scala, i tratti, le zone e le caselle: non cambia mai, ogni modifica ne crea uno nuovo, e annullare è tornare a quello di prima.
- Sullo schermo (`Stage`) c'è un'anteprima grande quanto serve, mossa dalla scheda grafica con una matrice: ritaglio e rotazione non ricalcolano pixel. Ingrandendo ne arriva una più definita.
- I tratti (`Ink`) stanno in riquadri da 256 pixel: disegnando si aggiornano solo quelli sotto il dito, annullando solo quelli toccati.
- L'originale si ricalcola una volta sola, salvando (`Out`), e solo nella parte che serve. Tagli e quarti di giro non cambiano nessun pixel.
- Il peso mostrato prima di salvare è quello vero: il file è già pronto (`SaveBox`), e salvare è consegnarlo.

## Nascondere

- La sfocatura tiene poche medie di riquadri grandi, disegnate sopra la zona; "Copri" è un colore pieno. I pixel di prima nel file non ci sono. Nelle foto Ultra HDR si spegne lì anche la seconda immagine.
- I dati della foto (`Meta`) si riscrivono da un elenco di campi noti: miniature, anteprime e dati dei produttori non passano mai. Dopo aver nascosto una zona l'app propone di rivederli.
- La descrizione sta in EXIF `ImageDescription` e XMP `dc:description`. Il testo dell'OCR ci va solo se lo si chiede.
- Il PDF ha il testo invisibile sopra l'immagine (`assets/vuoto.ttf`, dal progetto Tesseract), letto dall'immagine finita: quello nascosto non c'è.

## Accordo con Da fare

Da fare apre il pacchetto `app.dafare.immagini` con azione `app.dafare.immagini.MODIFICA`, l'indirizzo `content://` dell'immagine, il suo tipo e gli extra `nome` e `tema`
(`light`, `dark` o vuoto). Nella risposta `data` è il file nuovo, dall'autorità `app.dafare.immagini.file`, con il suo nome e il suo tipo; manca se non è cambiato niente.

## Comandi

Servono JDK 21, Android SDK 37 e la chiave di Da fare in `../android/` (vedi il README principale).

    ./gradlew :app:testDebugUnitTest      # le schermate e i file prodotti restano in app/build/prove
    ./gradlew :app:assembleRelease        # arm64; -Pabi=x86_64 per l'emulatore
