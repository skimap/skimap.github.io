// Checks the built app shell is installable: manifest, icon files and the service worker contents.
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const dist = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'dist');

function fail(msg) {
    console.error(`check-pwa: FAIL - ${msg}`);
    process.exit(1);
}

const manifestPath = join(dist, 'manifest.webmanifest');
if (!existsSync(manifestPath)) fail('dist/manifest.webmanifest is missing');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
if (manifest.name !== 'siterkep.hu') fail(`manifest name is ${JSON.stringify(manifest.name)}`);
if (manifest.display !== 'standalone') fail(`manifest display is ${JSON.stringify(manifest.display)}`);
const icons = manifest.icons ?? [];
const has = (size, purpose) => icons.some(i => i.sizes === size && (purpose ? (i.purpose ?? '').split(' ').includes(purpose) : true));
if (!has('192x192')) fail('manifest has no 192x192 icon');
if (!has('512x512')) fail('manifest has no 512x512 icon');
if (!icons.some(i => (i.purpose ?? '').split(' ').includes('maskable'))) fail('manifest has no maskable icon');
for (const i of icons) {
    if (!existsSync(join(dist, i.src))) fail(`icon file dist/${i.src} is missing`);
}

const swPath = join(dist, 'sw.js');
if (!existsSync(swPath)) fail('dist/sw.js is missing');
const sw = readFileSync(swPath, 'utf8');
for (const needle of ['index.html', 'map_data.json', 'skimap-assets']) {
    if (!sw.includes(needle)) fail(`dist/sw.js does not contain ${needle}`);
}
if (sw.includes('.pmtiles')) fail('dist/sw.js routes or precaches .pmtiles');

console.log('check-pwa: ok');
