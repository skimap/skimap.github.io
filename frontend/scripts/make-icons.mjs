// Renders public/icons/icon.svg to the PNG icons with Playwright. Run: node scripts/make-icons.mjs
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const {chromium} = createRequire(import.meta.url)('playwright');
const dir = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'public', 'icons');
const svg = readFileSync(join(dir, 'icon.svg'), 'utf8');

// The artwork already sits inside the central 80 %, so every size is the same picture.
const OUT = {'icon-192.png': 192, 'icon-512.png': 512, 'icon-maskable-512.png': 512, 'apple-touch-icon.png': 180};

const browser = await chromium.launch();
try {
    for (const [file, size] of Object.entries(OUT)) {
        const page = await browser.newPage({viewport: {width: size, height: size}, deviceScaleFactor: 1});
        await page.setContent(`<html><body style="margin:0">${svg.replace('<svg ', `<svg style="display:block;width:${size}px;height:${size}px" `)}</body></html>`);
        await page.screenshot({path: join(dir, file), clip: {x: 0, y: 0, width: size, height: size}});
        await page.close();
    }
} finally {
    await browser.close();
}
