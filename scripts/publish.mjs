// Prepara pages/ per GitHub Pages: la PWA e, in app/, il pacchetto firmato che l'app Android scarica da sola.
// Uso: node scripts/publish.mjs <chiave privata .pem>. Prima: npm run build, con "build" più alto in package.json.
import { cp, rm, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const { version, build, minNative } = JSON.parse(await readFile('package.json', 'utf8'));
if (JSON.parse(await readFile('www/build.json', 'utf8')).build !== build) throw new Error('www/ è di un’altra versione: npm run build');
const key = createPrivateKey(await readFile(process.argv[2]));
await rm('pages', { recursive: true, force: true });
await cp('www', 'pages', { recursive: true });
await mkdir('pages/app');
const name = `bundle-${build}.zip`;
execFileSync('zip', ['-q', '-r', '-X', `../pages/app/${name}`, '.', '-x', 'sw.js'], { cwd: 'www' });
const sha256 = createHash('sha256').update(await readFile(`pages/app/${name}`)).digest('hex');
const payload = JSON.stringify({ build, version, minNative, sha256 });
await writeFile('pages/app/update.json', JSON.stringify({ payload, signature: sign('sha256', Buffer.from(payload), key).toString('base64') }));
console.log('pronto', payload);
