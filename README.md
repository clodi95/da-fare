# Da fare

Todo con scadenza (data e ora), screenshot o foto allegati e notifiche. I dati restano sul dispositivo, senza account. La rete serve solo per gli aggiornamenti.
Stesso codice per la PWA (`www/`) e per l'app Android (`android/`, Capacitor).

| | App Android | PWA |
|---|---|---|
| Funziona offline | sì | sì, dopo la prima apertura |
| Todo fissati tra le notifiche | sì, anche dopo un riavvio | sì, finché non li chiudi |
| Avviso alla scadenza ad app chiusa | sì | **no** |

Il browser non può programmare un avviso senza un server: Chrome ha
[abbandonato](https://developer.chrome.com/docs/web-platform/notification-triggers) l'API che serviva.
La PWA mostra l'avviso se è aperta, altrimenti alla riapertura. Le due versioni non si scambiano i dati.

## Sezioni

Todo, Relazioni (con la rubrica), Calendario (todo per giorno di scadenza) e Impostazioni: tema, notifiche, copia dei dati.
La copia è un file `.dafare` con todo, relazioni, rubrica, immagini e file allegati, e passa i dati tra PWA e app Android.

## Inviami una notifica

Un promemoria (`todo.nudge`) con un momento e una ripetizione suoi, indipendente dalla scadenza. Android non ripete da solo ogni frequenza,
quindi l'app programma le prossime 30 volte e le rinnova ogni volta che si apre. Si annulla quando il todo è fatto o eliminato.
In un todo ricorrente il promemoria singolo resta alla stessa distanza dalla nuova scadenza.

## Relazioni e rubrica

Un todo può stare in una relazione o in una sua sottorelazione. Le sottorelazioni si vedono e si creano anche dalla pagina della relazione. In Todo si filtra l'elenco. Eliminare una relazione non elimina i todo.
Nel codice le relazioni si chiamano ancora `folders` e `dossier`, il loro primo nome. Ognuna è associata a una persona della rubrica o a nessuno.
Persone e relazioni possono avere un'immagine, salvata ridotta nel loro record. La copertina di una relazione può essere un rimando a quella della persona, e allora la segue.
Chi viene dai contatti del telefono ne segue la foto, finché l'utente non ne sceglie un'altra.
La rubrica si completa dai contatti del telefono (app Android, Chrome su Android) o da un file `.vcf`: vedi `src/people.js`.

## Todo ricorrenti

Completare un todo ricorrente lo riporta alla scadenza successiva, contata dalla prima. Il percorso ricorda le ultime 30 volte.

A un todo si allegano file di ogni tipo, fino a 50 MB l'uno. Ogni relazione li raccoglie nella parte File, dove restano anche
quando il todo è concluso o eliminato, finché non li elimini da lì. Quelli dei todo senza relazione stanno in "Senza relazione".

I file si aggiungono anche direttamente a una relazione, dal dispositivo o da un server Seafile: vengono copiati nell'app e
restano disponibili offline. Dell'accesso a Seafile si salva il token, mai la password (`src/seafile.js`). Nel browser il server
deve accettare richieste da altri siti (CORS) e Seafile di suo non lo fa; l'app Android non ha questo limite.

La ricerca su Seafile lavora su un indice di nomi, percorsi, date e dimensioni tenuto sul dispositivo (`src/seaindex.js`, `src/search.js`).
Si aggiorna quando apri Seafile e rilegge solo le cartelle cambiate. Le librerie cifrate restano fuori; scollegando Seafile l'indice si cancella.

Ogni relazione ha un colore tutto suo, che si può cambiare (`src/colors.js`); lo usano i todo e il calendario.

"Aggiungi file" apre una sola schermata per il telefono e Seafile, con ricerca su entrambi (`src/device.js`, `DeviceFilesPlugin.java`).
Per elencare i file del telefono serve l'accesso a tutti i file di Android, chiesto solo da lì; senza, e nel browser, resta il selettore di sistema.

Tenendo premuto un file si apre un'anteprima (`src/peek.js`): immagini, testo e pagine dei PDF (pdf.js, caricato solo quando serve).
Da Seafile si scaricano solo la miniatura o i pezzi necessari.

Word ed Excel, nuovi (docx, xlsx) e vecchi (doc, xls), si vedono senza impaginazione: testo, titoli, elenchi, tabelle e fogli (`src/office.js`,
senza librerie). Dei file nuovi si leggono solo le parti che servono.

Sotto ogni copia si legge dov'è l'originale. Rinominando o eliminando una copia si sceglie se fare lo stesso all'originale, di base no.
A ogni apertura di una relazione gli originali si ricontrollano in sottofondo: se sono cambiati si può aggiornare la copia, se sono stati spostati
la copia li segue. Nessuna copia cambia da sola, e un server che non risponde non vale mai come "eliminato".

I file di una relazione si organizzano in cartelle (`dirs` nella relazione, `dir` nel file). Esistono solo nell'app e non c'entrano con quelle degli originali.

L'anteprima ha gli stessi comandi dell'elenco (seleziona, aggiungi, rinomina, sposta, copia, condividi, elimina), che valgono solo per il file mostrato.

Nell'anteprima un'immagine si ingrandisce con due dita o con il doppio tocco (`src/zoom.js`), un dito verso il basso chiude (`src/drop.js`) e uno verso l'alto mostra i dettagli, con i dati della foto letti dall'inizio del file (`src/exif.js`). Mentre un'immagine arriva si vede la miniatura, se è già pronta. Nella griglia due dita cambiano la dimensione delle caselle (`src/pinch.js`).

"Mostra file nascosti" vale per il telefono (dall'APK 1.24, che li cerca cartella per cartella) e per Seafile: sono quelli con un nome, o una cartella sopra, che comincia con un punto.

Le note (`src/note.js`) sono file `.md` creati e modificati nell'app, salvati mentre si scrive, con vista formattata e testo. Il Markdown lo riconosce `marked`, ma i nodi si creano uno a uno: l'HTML in una nota resta testo e nessuna immagine si carica da fuori. Se la nota viene da Seafile o dal telefono (dall'APK 1.25) si può aggiornare anche l'originale, mai se nel frattempo è cambiato.

Una cartella di una relazione può essere sincronizzata con una di Seafile o del telefono (`src/sync.js`). I file restano copiati nell'app. Il legame ricorda com'erano i due lati l'ultima volta che coincidevano,
e da lì si capisce chi ha cambiato cosa: le modifiche fatte qui si propongono di là subito, quelle di là all'apertura della relazione o con "Controlla ora". Niente cambia senza conferma, e quello che si lascia "solo qui" o si ignora non viene più proposto.
Se un file è cambiato dai due lati sceglie l'utente. Se la cartella di là sparisce, qui non si elimina niente. Restano fuori i file nascosti e quelli oltre 50 MB. Per creare file e spostare cartelle sul telefono serve l'APK 1.28.

Accanto a Seafile c'è Nextcloud (`src/nextcloud.js`), con le stesse funzioni: `src/cloud.js` sceglie il servizio dall'id della libreria. Si parla WebDAV, che nell'app passa da `DavPlugin.java` (APK 1.30), con una password per app chiesta al server e tolta quando si scollega.
Nel browser Nextcloud di solito non accetta richieste da altri siti, quindi lì serve un server configurato per farlo. Prova con un server vero: `SOLO=cloud NEXTCLOUD=http://… NC_USER=… NC_PASS=… node test/seafile.mjs`.

Le operazioni lunghe sui file passano da una coda unica (`src/queue.js`): una alla volta, con un banner che dice a che punto è e un elenco per fermarle, toglierle, riprovarle o annullarle. Tra un file e l'altro passano le modifiche singole chieste nel frattempo.
Dall'APK 1.29 un servizio in primo piano (`FileWorkService.java`) mostra l'avanzamento in una notifica fissa e tiene viva l'app anche in secondo piano. Se l'app viene chiusa, alla riapertura si vede cosa è rimasto a metà.

I file si possono taggare (`src/tags.js`) dall'anteprima e dalla selezione multipla. Di base i file non vengono toccati: i tag di quelli sul telefono e su Seafile stanno nell'app, per percorso, e seguono il file quando si rinomina o si sposta, anche fuori dall'app se il nuovo posto è riconoscibile. Una copia e il suo originale hanno sempre gli stessi tag. Si filtra e si ordina per tag sia in "Aggiungi file" (anche con `#tag`, `-#tag` o `tag:"due parole"` nella ricerca) sia nei file di una relazione. Ogni tag ha un colore, dato alla prima comparsa e modificabile, uguale ovunque. Tag e colori sono nella copia di backup.

Con l'opzione avanzata "Scrivi i tag anche dentro i file" (`src/embed.js`, spenta all'inizio) i tag finiscono anche nei file: XMP `dc:subject` per JPEG e PNG, parole chiave per i PDF (`src/pdftags.js`, in coda al documento, che resta identico), `tags` in testa alle note `.md`. Le parole chiave di altri programmi restano. I PDF firmati o protetti e i file con una struttura insolita non si toccano. Un file si sostituisce solo se non è cambiato dopo la lettura; ciò che non si raggiunge resta in attesa.

I video (`src/video.js`) hanno un tasto play. Quelli sul telefono o già aggiunti partono subito. Per quelli su Seafile un avviso con il peso chiede se guardarli in streaming (il lettore chiede al server solo i pezzi che servono) o scaricarli nella cache, anche sopra i 50 MB. Nell'app lo streaming passa dalla parte nativa (`VideoPlugin`, `RemoteVideo`, dall'APK 1.23), perché il WebView blocca i video in `http`: usa la rete del telefono, VPN compresa, e riprende se cade. Le librerie cifrate permettono solo lo scaricamento. I formati che il telefono non sa leggere si aprono con un'altra app.

I PDF si modificano (`src/pdfedit.js`, `PdfEditPlugin`, dall'APK 1.26) con "Da fare PDF", un'app a parte in [`pdf/`](pdf/README.md): "Modifica" nell'anteprima la apre sul file e, salvando, si torna dove si era con la copia aggiornata, che si può annullare. L'originale sul telefono o su Seafile si sostituisce solo dopo una conferma, e mai se nel frattempo è cambiato. Le pagine estratte si aggiungono accanto. Da fare non carica niente in più: se l'app manca, propone di scaricarla.

Le immagini si modificano allo stesso modo (`src/imgedit.js`, `ImgEditPlugin`, dall'APK 1.29) con "Da fare Editor Immagini", in [`img/`](img/README.md): dall'anteprima di un file o dalla vista grande di un'immagine di un todo. Se l'editor risponde con un altro formato (per esempio un PDF), il file si aggiunge accanto e l'immagine resta com'era.

Dall'anteprima si rinominano ed eliminano anche gli originali, sempre con una conferma prima di eliminare. Su Seafile vanno nel cestino
della libreria; sul telefono nel cestino di Android per 30 giorni (`.trashed-…`), da cui l'app li ripristina. Prima di Android 11 il cestino
non c'è e l'app lo dice. Le copie già aggiunte all'app restano.

Selezionando più file si rinominano con una regola (`src/bulk.js`), si guardano in una griglia, si condividono, si eliminano, si spostano e si
copiano, anche tra telefono e Seafile (`Transfer.java`). Spostando tra i due, l'originale va nel cestino solo quando la copia è completa.
Nella scheda File le stesse azioni valgono per le copie nell'app.

Ogni copia ricorda il suo originale (`src/origin.js`): "Aggiungi file" mostra "Già aggiunto" e la relazione. La provenienza segue gli
spostamenti fatti dall'app; per quelli fatti fuori si cerca un file con la stessa dimensione e si confronta il contenuto.

## Percorso

Ogni todo va da inizio a concluso, con in mezzo gli stati intermedi: tappe raggiunte e cambi di scopo, con data e ora. Il nuovo scopo diventa il titolo
e quello vecchio resta nel percorso. Correggere il titolo a mano non lascia traccia.
Se la tappa resta vuota vale l'obiettivo attuale, e l'app chiede quello nuovo.

## Da un'email a un todo

In FairEmail apri il messaggio, poi Altro (tre puntini) > Condividi > Da fare. L'email arriva in "Da confermare":
diventa un todo solo quando la confermi. L'app non si collega alla casella e non chiede password.
Vale per qualunque app che condivida testo.

## Dalle notifiche delle altre app (solo Android)

Con il permesso "Accesso alle notifiche", `NotificationReader.java` mette da parte le notifiche delle app scelte. In "In arrivo" diventano todo
con un tocco, oppure da sole con le regole (app, parole, relazione), applicate quando si apre l'app; una regola può anche nasconderle.
Tenendo premuto su una notifica si tolgono tutte quelle della sua app, la si esclude o se ne gestiscono le regole. Restano 7 giorni, al massimo 300,
in una cartella esclusa dal backup di Google. Nessun servizio online.

Le regole di scarto valgono già alla ricezione (`Rules.java`, uguale a `matches` e `ruleFor` in `src/arrivals.js`): la notifica non entra in "In arrivo" nemmeno ad app chiusa.

**Cronologia** (`HistoryStore.java`, spenta all'inizio): tutte le notifiche o solo quelle arrivate in "In arrivo", per un periodo a scelta o per sempre, con app da non salvare.
Sta in un database sul telefono, fuori dal backup di Google e dalla copia dei dati. Restano fuori quelle fisse: musica, download, navigazione.

**Apri**: dal todo, da "In arrivo" e dalla cronologia. Il collegamento vero di una notifica Android non si può salvare: vale finché il processo è vivo, o finché la notifica è nella tendina.
Poi si usano indirizzi che durano (`Place.java`): la singola mail per FairEmail, la chat per WhatsApp, gli SMS, il telefono, il giorno nel calendario, un link nel testo, e infine l'app.
Il numero viene dalla notifica o dalla rubrica, e solo se non c'è dubbio su chi è.

## Aggiornamenti dell'app Android

L'app scarica da GitHub Pages la parte web più nuova (`app/update.json` e `bundle-N.zip`) e la usa se la firma è valida: vedi `WebUpdate.java`.
Se la versione nuova non parte, torna a quella dentro l'APK. Le modifiche in Java richiedono invece un nuovo APK.

La versione mostrata finisce con `-lite` quando mancano funzioni che richiedono l'APK: nel browser, e nell'app Android con un APK più vecchio di quello richiesto.
È solo un'etichetta: gli aggiornamenti confrontano `build`.

L'ultimo APK si scarica da https://raw.githubusercontent.com/clodi95/da-fare/gh-pages/app/da-fare.apk, e dal tasto in Impostazioni. Non dal sito: lì una versione web già aperta (prima della 1.23.1) rispondeva con la sua pagina.

Accanto c'è `app/da-fare-pdf.apk`, l'app per modificare i PDF, che si aggiorna installando l'APK nuovo. Ognuna delle due app controlla da sé il proprio.
Per questo `app/apk.json` dice quale versione delle due app è pubblicata. A ogni nuovo APK, di una o dell'altra, si rigenera dagli APK veri prima del commit su `gh-pages`: `node scripts/apk-list.mjs <cartella di gh-pages>`.

Quando serve un nuovo APK, aggiungi una voce in `src/apk.js`: chi ha quello vecchio vede in Impostazioni cosa gli manca.

Le versioni sono `1.x.y`. `x` aumenta quando serve un nuovo APK, e `y` riparte da 0. Negli altri casi aumenta `y`. Il passaggio a `2` lo decide
il proprietario. L'aggiornamento automatico non guarda questi numeri ma `build`, un intero che aumenta a ogni pubblicazione.

Per pubblicare: alza `version` e `build` in `package.json` (e `minNative`, se la parte web usa codice Java nuovo), poi

    npm run build && node scripts/publish.mjs percorso/aggiornamenti.pem   # genera pages/, da mettere sul ramo gh-pages

## Comandi

Servono Node 24, JDK 21 e Android SDK 37.

    npm install
    npm run build      # genera www/
    npm test           # logica e metà JavaScript delle notifiche Android
    npm run e2e        # PWA in Chrome: offline, notifiche, azioni
    npm run test:android  # notifiche, sveglie e riavvio sul plugin vero (Robolectric)
    npm run apk        # android/app/build/outputs/apk/release/app-release.apk

La PWA va servita in HTTPS (o da localhost): basta pubblicare `www/` su un hosting statico.

## Firma

`android/dafare.jks` e `android/keystore.properties` firmano l'app. Conservali e non pubblicarli:
senza quella chiave un aggiornamento non si installa sopra la versione esistente.
`aggiornamenti.pem` firma i pacchetti web: chi la possiede può cambiare il codice dell'app, quindi va tenuta fuori dal repository.

## Play Store

L'app usa `USE_EXACT_ALARM` per avvisare all'ora esatta. Google lo ammette solo per app di sveglie,
timer e calendario: prima di pubblicarla va verificato se una app di todo rientra.
