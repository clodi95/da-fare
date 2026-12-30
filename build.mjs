import { build } from 'esbuild';
import { cp, rm, readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

await rm('www', { recursive: true, force: true });
await cp('static', 'www', { recursive: true });
await cp('node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2', 'www/atkinson.woff2');
const opts = { bundle: true, minify: true, target: 'chrome100', legalComments: 'none', define: { __APP_VERSION__: JSON.stringify(JSON.parse(await readFile('package.json', 'utf8')).version) } };
await build({ ...opts, entryPoints: ['src/app.js'], outfile: 'www/app.js', format: 'esm' });

const files = (await readdir('www', { recursive: true, withFileTypes: true }))
  .filter((f) => f.isFile()).map((f) => `${f.parentPath}/${f.name}`.replace(/^www\//, '')).sort();
const h = createHash('sha256').update(await readFile('src/sw.js'));
for (const f of files) h.update(await readFile(`www/${f}`));
await build({ ...opts, entryPoints: ['src/sw.js'], outfile: 'www/sw.js', format: 'iife' });
const sw = (await readFile('www/sw.js', 'utf8'))
  .replace('__VERSION__', h.digest('hex').slice(0, 10))
  .replace('__FILES__', JSON.stringify(['./', ...files.filter((f) => f !== 'index.html')]));
await writeFile('www/sw.js', sw);
