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
  { code: 26, version: '1.27.0', adds: ['sapere quando c’è un nuovo APK di Da fare PDF'] },
];
// installed: { build, version } da Android. null se l'APK va bene, o se non si sa quale sia.
export function outdated(installed, list = APKS) {
  const code = Number(installed?.build), last = list.at(-1);
  return !code || code >= last.code ? null : { version: last.version, installed: installed.version, missing: list.filter((a) => a.code > code).flatMap((a) => a.adds).reverse() };
}
// Gli APK pubblicati: { 'da-fare': { code, version }, 'da-fare-pdf': … }, scritto da scripts/apk-list.mjs a ogni pubblicazione.
// Serve solo ad avvisare: l'APK lo scarica e lo installa l'utente, e Android accetta solo quelli con la stessa firma.
export const LIST = 'https://raw.githubusercontent.com/clodi95/da-fare/gh-pages/app/apk.json';
export function published(json) {
  const out = {};
  for (const k of ['da-fare', 'da-fare-pdf']) { const a = json?.[k]; if (Number.isInteger(a?.code) && /^\d+(\.\d+){1,3}$/.test(a.version)) out[k] = { code: a.code, version: a.version }; }
  return out;
}
