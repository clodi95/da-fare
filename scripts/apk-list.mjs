// Scrive app/apk.json accanto agli APK pubblicati: da lì "Da fare" sa se c'è una versione nuova, e lo sanno, ognuna per sé, "Da fare PDF" e "Da fare Editor Immagini".
// I numeri si leggono dagli APK veri, così non possono sbagliare. Uso: node scripts/apk-list.mjs <cartella di gh-pages>. Serve ANDROID_HOME, o android/local.properties.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

const sdk = process.env.ANDROID_HOME ?? /^sdk\.dir=(.+)$/m.exec(await readFile('android/local.properties', 'utf8'))[1].trim();
const tools = (await readdir(`${sdk}/build-tools`)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1), out = {};
for (const [file, pkg] of [['da-fare', 'app.dafare.todo'], ['da-fare-pdf', 'app.dafare.pdf'], ['da-fare-immagini', 'app.dafare.immagini']]) {
  const m = /^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m.exec(execFileSync(`${sdk}/build-tools/${tools}/aapt2`, ['dump', 'badging', `${process.argv[2]}/app/${file}.apk`], { encoding: 'utf8', maxBuffer: 2 ** 26 }));
  if (m?.[1] !== pkg) throw new Error(`${file}.apk non è ${pkg}`);
  out[file] = { code: +m[2], version: m[3] };
}
await writeFile(`${process.argv[2]}/app/apk.json`, `${JSON.stringify(out)}\n`);
console.log('apk', JSON.stringify(out));
