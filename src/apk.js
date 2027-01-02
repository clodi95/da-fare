// La parte web si aggiorna da sola, quella Java solo con un nuovo APK. Qui c'è cosa porta ogni APK:
// l'app lo confronta con quello installato e dice cosa manca. L'ultima voce è l'APK da installare (un test la confronta con build.gradle).
export const APKS = [
  { code: 11, version: '1.10', adds: ['completare la rubrica dai contatti del telefono'] },
  { code: 12, version: '1.11', adds: ['i server Seafile nella rete di casa'] },
  { code: 16, version: '1.15', adds: ['sfogliare i file del telefono da "Aggiungi file"'] },
  { code: 18, version: '1.17', adds: ['rinominare ed eliminare i file originali'] },
  { code: 20, version: '1.19', adds: ['spostare e copiare i file del telefono'] },
  { code: 21, version: '1.22.0', adds: ['scartare le notifiche già quando arrivano', 'la cronologia delle notifiche', 'il tasto "Apri" che riporta alla notifica', 'le foto dai contatti del telefono'] },
  { code: 22, version: '1.23.0', adds: ['lo streaming dei video da un server Seafile in http', 'i video a schermo intero'] },
  { code: 23, version: '1.24.0', adds: ['vedere i file nascosti del telefono'] },
  { code: 24, version: '1.25.0', adds: ['modificare i file originali sul telefono: note e tag dentro i file'] },
  { code: 25, version: '1.26.0', adds: ['modificare i PDF con "Da fare PDF"'] },
  { code: 26, version: '1.27.0', adds: [] },
  { code: 27, version: '1.28.0', adds: ['creare file, e spostare o togliere cartelle, nelle cartelle sincronizzate del telefono'] },
  { code: 28, version: '1.29.0', adds: ['la notifica con l’avanzamento delle operazioni sui file, che vanno avanti anche se esci dall’app'] },
  { code: 29, version: '1.30.0', adds: ['i file di un server Nextcloud'] },
];
// installed: { build, version } da Android. null se non manca niente, o se non si sa quale sia. Un APK che non porta niente (adds vuoto) non si chiede.
export function outdated(installed, list = APKS) {
  const code = Number(installed?.build), missing = code ? list.filter((a) => a.code > code).flatMap((a) => a.adds).reverse() : [];
  return missing.length ? { version: list.at(-1).version, installed: installed.version, missing } : null;
}
// Gli APK pubblicati, scritti da scripts/apk-list.mjs a ogni pubblicazione: { 'da-fare': { code, version }, 'da-fare-pdf': … }. Da fare PDF controlla il suo da sé.
// Serve solo ad avvisare: l'APK lo scarica e lo installa l'utente, e Android accetta solo quelli con la stessa firma.
export const LIST = 'https://raw.githubusercontent.com/clodi95/da-fare/gh-pages/app/apk.json';
export const published = (json) => { const a = json?.['da-fare']; return Number.isInteger(a?.code) && /^\d+(\.\d+){1,3}$/.test(a.version) ? { code: a.code, version: a.version } : null; };
