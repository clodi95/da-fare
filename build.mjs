import { build } from 'esbuild';
import { cp, rm, readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

await rm('www', { recursive: true, force: true });
await cp('static', 'www', { recursive: true });
await cp('node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2', 'www/atkinson.woff2');
// Lettore di PDF per l'anteprima, caricato solo quando serve. I .wasm leggono le scansioni (JBIG2, JPEG 2000).
const pdf = 'node_modules/pdfjs-dist';
for (const [from, to] of [['legacy/build/pdf.min.mjs', 'pdf.js'], ['legacy/build/pdf.worker.min.mjs', 'worker.js'], ['LICENSE', 'LICENSE.txt'],
  ...['jbig2.wasm', 'openjpeg.wasm', 'qcms_bg.wasm'].map((f) => [`wasm/${f}`, f]), ...['LICENSE_JBIG2', 'LICENSE_OPENJPEG', 'LICENSE_QCMS'].map((f) => [`wasm/${f}`, `${f}.txt`])]) await cp(`${pdf}/${from}`, `www/pdf/${to}`);
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
await writeFile('www/build.json', JSON.stringify({ build: pkg.build, version: pkg.version }));
const opts = { bundle: true, minify: true, target: 'chrome100', legalComments: 'none', define: { __APP_VERSION__: JSON.stringify(pkg.version), __BUILD__: String(pkg.build) } };
await build({ ...opts, entryPoints: ['src/app.js'], outfile: 'www/app.js', format: 'esm' });
await build({ ...opts, entryPoints: ['src/pdftags.js'], outfile: 'www/pdf/tags.js', format: 'esm' });
await cp('node_modules/@cantoo/pdf-lib/LICENSE.md', 'www/pdf/LICENSE_PDFLIB.txt');

const files = (await readdir('www', { recursive: true, withFileTypes: true }))
  .filter((f) => f.isFile()).map((f) => `${f.parentPath}/${f.name}`.replace(/^www\//, '')).sort();
const h = createHash('sha256').update(await readFile('src/sw.js'));
for (const f of files) h.update(await readFile(`www/${f}`));
await build({ ...opts, entryPoints: ['src/sw.js'], outfile: 'www/sw.js', format: 'iife' });
const sw = (await readFile('www/sw.js', 'utf8'))
  .replace('__VERSION__', h.digest('hex').slice(0, 10))
  .replace('__FILES__', JSON.stringify(['./', ...files.filter((f) => !['index.html', 'build.json'].includes(f))]));
await writeFile('www/sw.js', sw);
