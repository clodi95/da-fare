# Da fare

Todo con scadenza (data e ora), screenshot o foto allegati e notifiche. Tutto resta sul dispositivo, nessun account, nessuna rete.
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

Todo, Dossier, Calendario (todo per giorno di scadenza) e Impostazioni: tema, notifiche, copia dei dati.
La copia è un file `.dafare` con todo, dossier, immagini e file allegati, e passa i dati tra PWA e app Android.

## Dossier

Un todo può stare in un dossier o in un suo subdossier. In Todo si filtra l'elenco. Eliminare un dossier non elimina i todo.

A un todo si allegano file di ogni tipo, fino a 50 MB l'uno. Ogni dossier li raccoglie nella parte File, dove restano anche
quando il todo è concluso o eliminato, finché non li elimini da lì. Quelli dei todo senza dossier stanno in "Senza dossier".

## Percorso

Ogni todo va da inizio a concluso, con in mezzo gli stati intermedi: tappe raggiunte e cambi di scopo, con data e ora. Il nuovo scopo diventa il titolo
e quello vecchio resta nel percorso. Correggere il titolo a mano non lascia traccia.
Se la tappa resta vuota vale l'obiettivo attuale, e l'app chiede quello nuovo.

## Da un'email a un todo

In FairEmail apri il messaggio, poi Altro (tre puntini) > Condividi > Da fare. L'email arriva in "Da confermare":
diventa un todo solo quando la confermi. L'app non si collega alla casella e non chiede password.
Vale per qualunque app che condivida testo.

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

## Play Store

L'app usa `USE_EXACT_ALARM` per avvisare all'ora esatta. Google lo ammette solo per app di sveglie,
timer e calendario: prima di pubblicarla va verificato se una app di todo rientra.
