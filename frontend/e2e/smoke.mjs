// End-to-end smoke check of the vector map on a phone and a desktop viewport.
//
//   node e2e/smoke.mjs [--site DIR] [--builds DIR] [--out DIR] [--shots DIR] [--only viewport|rotate|chips|top|day|pace|snow|dayshow|polish|route|sequences|inview|layout|offline|routing|follow|ways|sun|sunny|resort|embed|suggest|names|recorded|status|home|homeclosed|huts|oldlink|start|tour|share|meetname|basemap-retry|calm|cards|look] [--live [--only split]]
// With --live the site is built against a live-group server (python -m live.server, started here on
// port 8799) and only the two-phone group scenario runs.
// A site with an offline index (python -m tools.offline_index) also gets the offline scenario, which saves Kaprun
// and the nearest area nobody has tracked.
//
// Builds the tile archives from the GPX archive into a local folder laid out like the R2
// bucket (python -m tools.build_tiles --local, no basemap), builds the site against it, serves
// both with range requests, and drives Chromium through the main paths. Prints OK per viewport
// and exits non-zero on the first failure. Screenshots go to --out (default: a temp folder).
import {createRequire} from 'module';
import {spawn, spawnSync} from 'child_process';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import {fileURLToPath} from 'url';

const {chromium} = createRequire(import.meta.url)('playwright');
const FRONTEND = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const REPO = path.dirname(FRONTEND);
const TILE_PORT = 4174;
const SITE_PORT = 4173;
const TILES = `http://localhost:${TILE_PORT}`;
const SITE = `http://localhost:${SITE_PORT}`;
// A second build of the same site with a live-group address that nothing listens on: the group scenario that runs
// without --live answers its requests from the browser (see fakeLive).
const FAKE_LIVE_SITE_PORT = 4175;
const FAKE_LIVE_SITE = `http://localhost:${FAKE_LIVE_SITE_PORT}`;
// A third build with the add-your-day server at an address that does not exist: the day scenario answers every call
// from the browser (see fakeDay). The main build has no day address at all.
const DAY_SITE_PORT = 4176;
const DAY_SITE = `http://localhost:${DAY_SITE_PORT}`;
/** Where the page of "another site" is, for the embedded map. */
const HOST_PORT = 4177;
const DAY_OFF_SITE = process.env.SMOKE_DAYOFF_PROOF ? DAY_SITE : SITE; // SMOKE_DAYOFF_PROOF: point the off check at the day-enabled build, to see it fail
const DAY_API = 'https://day.invalid';
const DAY_URL = `${DAY_API}/day`;
const KAPRUN = [47.205, 12.69];

const arg = name => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : undefined;
};
const LIVE = process.argv.includes('--live');
const ONLY = arg('--only'); // e.g. --only chips: one scenario, for working on it
const LIVE_PORT = 8799;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'skimap-e2e-'));
const out = arg('--out') ?? path.join(work, 'shots');
fs.mkdirSync(out, {recursive: true});
const DAY_SHOTS = arg('--shots') ?? path.join(work, 'day-shots'); // under os.tmpdir(); --shots overrides

function run(cmd, args, opts) {
    const r = spawnSync(cmd, args, {stdio: 'inherit', ...opts});
    if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`);
}

// 1. Tiles and site.
let site = arg('--site');
if (!site) {
    site = path.join(work, 'site');
    run('python3', ['-m', 'tools.build_tiles', '--local', site, '--skip-basemap', '--work', path.join(work, 'build')], {cwd: REPO});
}
// --builds DIR keeps the three builds there and uses them again, so scenarios can run beside each other without building each time.
const builds = arg('--builds') ?? work;
function build(name, env) {
    const dir = path.join(builds, name);
    if (arg('--builds') && fs.existsSync(path.join(dir, 'index.html'))) return dir;
    run('npx', ['vite', 'build', '--outDir', dir, '--logLevel', 'error'], {cwd: FRONTEND,
        env: {...process.env, VITE_TILES_BASE: TILES, VITE_DAY_URL: '', VITE_GOOGLE_CLIENT_ID: '', VITE_LIVE_URL: '', ...env}});
    return dir;
}
const LIVE_ADDRESS = `http://127.0.0.1:${LIVE_PORT}`;
const dist = build(LIVE ? 'dist-live' : 'dist', LIVE ? {VITE_LIVE_URL: LIVE_ADDRESS} : {});
const distFake = LIVE ? dist : build('dist-fake-live', {VITE_LIVE_URL: LIVE_ADDRESS});
const distDay = LIVE ? dist : build('dist-day', {VITE_DAY_URL: DAY_URL});

// 2. One static server per root, with CORS and range requests like R2.
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
    '.png': 'image/png', '.svg': 'image/svg+xml', '.pbf': 'application/x-protobuf', '.pmtiles': 'application/vnd.pmtiles'};

function serve(root, port, spa) {
    const server = http.createServer((req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Headers', 'range, if-match');
        res.setHeader('Access-Control-Expose-Headers', 'etag, content-length, content-range');
        if (req.method === 'OPTIONS') return res.writeHead(204).end();
        let file = path.resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://x').pathname));
        if (!file.startsWith(path.resolve(root))) return res.writeHead(403).end();
        if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
        if (!fs.existsSync(file)) {
            if (!spa) return res.writeHead(404).end();
            file = path.join(root, 'index.html');
        }
        const size = fs.statSync(file).size;
        const type = TYPES[path.extname(file)] ?? 'application/octet-stream';
        const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
        if (m) {
            const a = +m[1], b = Math.min(m[2] ? +m[2] : size - 1, size - 1);
            res.writeHead(206, {'Content-Type': type, 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': b - a + 1});
            fs.createReadStream(file, {start: a, end: b}).pipe(res);
        } else {
            res.writeHead(200, {'Content-Type': type, 'Content-Length': size});
            fs.createReadStream(file).pipe(res);
        }
    });
    return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve(server)));
}

const servers = [await serve(site, TILE_PORT, false), await serve(dist, SITE_PORT, true), ...(LIVE ? [] : [await serve(distFake, FAKE_LIVE_SITE_PORT, true), await serve(distDay, DAY_SITE_PORT, true)])];
const skiAreas = JSON.parse(fs.readFileSync(path.join(dist, 'map_data.json'), 'utf8')).ski_areas;
const kaprunName = Object.keys(skiAreas).find(n => /kaprun/i.test(n));

// The segment to tap: one near Kaprun that has numbers worth showing (not rough, a tilt, a run),
// read from the site's segments.json. None when the site has no surface data.
const manifest = await (await fetch(`${TILES}/latest.json`)).json();
let segTarget = null;
let roughTarget = null;
if (manifest.segments && manifest.segstats) {
    const stats = JSON.parse(fs.readFileSync(path.join(site, manifest.segstats), 'utf8'));
    const near = ([, v]) => Math.abs(v.c[1] - KAPRUN[0]) < 0.05 && Math.abs(v.c[0] - KAPRUN[1]) < 0.07;
    const rank = ([, v]) => (v.rough ? 0 : 4) + (v.tilt !== null ? 2 : 0) + (v.run ? 1 : 0) + Math.min(v.len, 300) / 1000;
    const best = Object.entries(stats).filter(near).sort((a, b) => rank(b) - rank(a))[0];
    if (best) segTarget = {id: best[0], ...best[1]};
    const rough = Object.entries(stats).filter(near).filter(([, v]) => v.rough && v.avg !== null && v.passes > 0)
        .sort((a, b) => b[1].len - a[1].len)[0];
    if (rough) roughTarget = {id: rough[0], ...rough[1]};
}

// 3. The checks.
let current = '';
const step = what => { current = what; };

function check(cond, what) {
    if (!cond) throw new Error(`FAILED: ${what}`);
}

const mapReady = page => page.waitForFunction(() => {
    const m = window.__map;
    return m && m.loaded() && m.areTilesLoaded() && !m.isMoving();
}, null, {timeout: 30000});

const center = page => page.evaluate(() => {
    const c = window.__map.getCenter();
    return [c.lat, c.lng];
});

/** iOS zooms the page on focus into an input under 16 px: every visible input must be at least that. */
async function inputsReadable(page, where) {
    const small = await page.evaluate(() => [...document.querySelectorAll('input')]
        .filter(i => i.getClientRects().length > 0 && getComputedStyle(i).visibility !== 'hidden')
        .map(i => ({what: i.getAttribute('aria-label') || i.name || i.type, size: parseFloat(getComputedStyle(i).fontSize)}))
        .filter(i => i.size < 16));
    check(small.length === 0, `inputs are at least 16 px (${where}): ${JSON.stringify(small)}`);
}

/** The resort dropdown's first option must be on top of whatever lies beneath it, e.g. the offline chip. */
async function dropdownOnTop(page) {
    const combo = page.getByRole('combobox');
    await combo.click();
    const first = page.getByRole('option').first();
    await first.waitFor({timeout: 5000});
    const hit = await first.evaluate(el => {
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        const top = document.elementFromPoint(x, y);
        const menu = el.closest('[class*="-menu"]');
        const beneath = [...document.querySelectorAll('[data-testid="offline-chip"], [data-testid="group-chip"]')]
            .filter(c => { const b = c.getBoundingClientRect(); return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom; })
            .map(c => c.dataset.testid);
        const mb = menu.getBoundingClientRect();
        const overlap = [...document.querySelectorAll('[data-testid="offline-chip"]')].some(c => { const b = c.getBoundingClientRect();
            return b.left < mb.right && b.right > mb.left && b.top < mb.bottom && b.bottom > mb.top; });
        return {overlap, inside: !!top && !!menu && menu.contains(top), beneath, top: top ? top.tagName + '.' + String(top.className).slice(0, 40) : null};
    });
    console.log(`dropdown: first option centre covered by menu=${hit.inside}; chips beneath: ${JSON.stringify(hit.beneath)}; chip overlaps the menu box=${hit.overlap}`);
    check(hit.inside, `the first dropdown option is on top (got ${hit.top})`);
    await inputsReadable(page, 'dropdown open');
    await page.keyboard.press('Escape');
}

/** Opens More and taps one of its rows (more-offline, more-link, more-contact, more-about). */
async function openFromMore(page, rowTestId) {
    await page.getByRole('button', {name: 'More', exact: true}).click();
    await page.getByTestId(rowTestId).click();
}

/** Under 640 px the chrome is a phone's: the bottom bar and the search row. */
const isPhone = page => page.evaluate(() => innerWidth < 640);

/** The Route window: the bottom bar's Route on phones, the route button inside the search from 640 px. */
async function openRoute(page) {
    await page.getByTestId(await isPhone(page) ? 'bottom-route' : 'search-route').click();
}

/** Ski with friends: the bottom bar's Friends on phones, the toolbar's from 640 px. */
async function openFriends(page) {
    await page.getByTestId(await isPhone(page) ? 'bottom-group' : 'toolbar-group').click();
}

/** Your ski days: the bottom bar's Add day on phones, the toolbar's Add your ski day from 640 px. */
async function openDay(page) {
    await page.getByTestId(await isPhone(page) ? 'bottom-day' : 'toolbar-day').click();
}

/** The layer switch ("Map view"): on phones the key bar opens a sheet of that name, from 640 px the key panel holds it. */
async function openLayers(page) {
    if (!await isPhone(page)) return page.getByTestId('legend');
    await page.getByTestId('legend').click();
    const sheet = page.getByRole('dialog', {name: 'Map view'});
    await sheet.waitFor({timeout: 5000});
    return sheet;
}

/** The From or To button of the route window: in the phone's top card, or in the laptop's left panel. */
const routeField = (page, which) => page.locator('[data-testid=route-card], aside[role=dialog]')
    .getByText(which, {exact: true}).locator('xpath=following-sibling::button[1]');

/** Account: the round button at the top right (beside the search on phones, in the toolbar from 640 px). */
/** `row`: on a phone, the page behind this row of the first page. */
async function openAccount(page, row = null) {
    if (await page.getByTestId('account-sheet').count()) return; // Escape in a sheet opened from Account leads back there
    await page.getByTestId('account-button').click();
    if (row) await page.getByTestId(`account-row-${row}`).click();
}

/** Metres between two [lat, lon] points close to each other. */
const metres = (a, b) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180));

/** The place on the ground at a screen point, and where such a place is on the screen now: a tapped slope's map slides. */
const placeAt = (page, {x, y}) => page.evaluate(([sx, sy]) => { const p = window.__map.unproject([sx, sy]); return [p.lat, p.lng]; }, [x, y]);
const spotOf = (page, [lat, lon]) => page.evaluate(([la, lo]) => { const p = window.__map.project([lo, la]); return {x: p.x, y: p.y}; }, [lat, lon]);

async function tap(page, phone, x, y) {
    if (phone) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
}

/** A two-finger pinch about (x, y): the fingers start gap px apart and end spread px apart, as real touch events. */
async function pinch(page, x, y, gap, spread) {
    const cdp = await page.context().newCDPSession(page);
    const at = d => [{x: x - d / 2, y, id: 1}, {x: x + d / 2, y, id: 2}];
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: at(gap)});
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
        await page.waitForTimeout(30);
        await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: at(gap + (spread - gap) * i / steps)});
    }
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await cdp.detach();
    await page.waitForTimeout(400);
}

/** A one-finger drag straight down by dy px over ms milliseconds, as real touch events. */
async function touchDrag(page, x, y, dy, ms) {
    const cdp = await page.context().newCDPSession(page);
    const at = yy => [{x, y: yy, id: 1}];
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: at(y)});
    const steps = 10;
    for (let i = 1; i <= steps; i++) {
        await page.waitForTimeout(ms / steps);
        await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: at(y + dy * i / steps)});
    }
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await cdp.detach();
}

/** A screen point on a descent, inside the free middle of the screen (no controls or legend), and not on a lift, which would open instead. */
const descentPoint = page => page.evaluate(() => {
    const m = window.__map;
    const {width, height} = m.getCanvas().getBoundingClientRect();
    const inside = q => q.x > 40 && q.x < width - 40 && q.y > 90 && q.y < height * 0.55;
    const lifts = ['lift-lines', 'lift-names'].filter(id => m.getLayer(id));
    const onLift = q => lifts.length > 0 && m.queryRenderedFeatures([[q.x - 8, q.y - 8], [q.x + 8, q.y + 8]], {layers: lifts}).length > 0;
    for (const f of m.queryRenderedFeatures({layers: ['descents-hit']})) {
        const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
        for (const line of lines) {
            for (const xy of line) {
                const q = m.project(xy);
                if (inside(q) && !onLift(q)) {
                    const hits = m.queryRenderedFeatures([q.x, q.y], {layers: ['descents-hit']});
                    if (hits.length) return {x: q.x, y: q.y, d: hits[0].properties.d};
                }
            }
        }
    }
    return null;
});

/** A screen point with nothing tappable under it. */
// The page itself never scrolls: a sheet or popup must not push the controls off screen.
// On a phone 100vh is taller than the visible area while the address bar shows, so anything that
// grows the page lets it scroll; a probe taller than the screen stands in for that here.
const pageStays = page => page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.height = '2000px';
    document.getElementById('root').appendChild(probe);
    window.scrollTo(0, 400);
    document.scrollingElement.scrollTop = 400;
    const top = document.querySelector('[data-testid="top-bar"]').getBoundingClientRect().top;
    const ok = window.scrollY === 0 && document.scrollingElement.scrollTop === 0 && top >= 0;
    probe.remove();
    window.scrollTo(0, 0);
    return ok;
});

const emptyPoint = page => page.evaluate(() => {
    const m = window.__map;
    const {width, height} = m.getCanvas().getBoundingClientRect();
    for (let y = 125; y < height * 0.5; y += 17) {
        for (let x = 30; x < width - 70; x += 17) {
            const box = [[x - 12, y - 12], [x + 12, y + 12]], wide = [[x - 19, y - 19], [x + 19, y + 19]];
            const lifts = ['lift-lines', 'lift-names'].filter(id => m.getLayer(id));
            if (lifts.length && m.queryRenderedFeatures(wide, {layers: lifts}).length) continue;
            if (!m.queryRenderedFeatures(box, {layers: ['descents-hit', 'ski-areas-clusters', 'ski-areas-points', 'ski-areas-names', 'resort-names']}).length) {
                return {x, y};
            }
        }
    }
    return null;
});

/** In the page: a screen point inside the segment's shape, at its centre or the nearest point in it. */
const findSpot = ({id, c}) => {
    const m = window.__map;
    const {width, height} = m.getCanvas().getBoundingClientRect();
    const hits = q => m.queryRenderedFeatures([q.x, q.y], {layers: ['segments-hit']}).some(f => f.properties.id === id);
    const at = m.project(c);
    if (hits(at)) return {x: at.x, y: at.y, exact: true};
    // the centre of a bent segment can fall outside its shape: take the nearest point inside it
    let best = null;
    for (let y = 90; y < height * 0.55; y += 6) for (let x = 40; x < width - 40; x += 6) {
        const d = Math.hypot(x - at.x, y - at.y);
        if ((!best || d < best.d) && hits({x, y})) best = {x, y, d};
    }
    return best && {x: best.x, y: best.y, exact: false};
};

async function segmentSpot(page, target) {
    for (let i = 0; i < 8; i++) { // the shape tiles may still be drawing
        const spot = await page.evaluate(findSpot, {id: target.id, c: target.c});
        if (spot) return spot;
        await page.waitForTimeout(500);
    }
    return null;
}

// Track layers that draw the lines (the descent hit layer is only a wide invisible copy).
const TRACK_LAYERS = ['pieces-piste', 'pieces-lifts'];
const trackCount = page => page.evaluate(layers => window.__map.queryRenderedFeatures({layers}).length, TRACK_LAYERS);

/** Waits until the map stands still. An opened card slides it, and the end of the slide writes the map's own place into
 *  the address: over a new address, if that came in between. */
const rested = page => page.waitForFunction(() => !window.__map.isMoving(), null, {timeout: 5000});

/** Goes to a view (address zoom, as in the URL) and waits until its tiles are drawn. */
async function view(page, zoom, lat, lon) {
    await page.goto(`${SITE}/#${zoom}/${lat.toFixed(5)}/${lon.toFixed(5)}`);
    await page.reload();
    await mapReady(page);
}

async function freshContext(browser, size, phone) {
    const context = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'en-US'});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    return {context, page, errors};
}

/** Cuts the network: the browser goes offline and, if a service worker still gets through, the tiles host is refused. */
async function goOffline(context, page) {
    await context.setOffline(true);
    const reach = () => page.evaluate(async url => {
        try { await fetch(url, {cache: 'no-store'}); return true; } catch { return false; }
    }, `${TILES}/latest.json`);
    if (await reach()) throw new Error('the page can still reach the tiles host while offline');
    // fetches made by the service worker are not always covered by setOffline: refuse them too
    await context.route(`${TILES}/**`, route => route.abort());
}

const kmBetween = ([la, lo], [lb, lob]) => Math.hypot((la - lb) * 111, (lo - lob) * 75);

/** The areas of a format 2 offline index (the rows are described in tools/offline_index.py). */
function offlineAreas() {
    const index = JSON.parse(fs.readFileSync(path.join(site, manifest.offline), 'utf8'));
    check(index.format === 2, `the site's offline index is format 2 (got ${index.format})`);
    return index.areas.map(r => ({id: r[0], name: r[1], was: r[2], point: [r[3], r[4]], sun: r[9] !== 0,
        bytes: Object.fromEntries(index.archives.map((key, i) => [key, r[13][i]]))}));
}

// Terrain-model estimates of the European runs, the dashed slopes.
const dashedCount = page => page.evaluate(() => window.__map.queryRenderedFeatures({layers: ['eu-runs', 'eu-pieces']}).length);

async function checkDashed(page, [lat, lon], where) {
    for (const z of [13, 14]) {
        await moveTo(page, z, [lat, lon]);
        check(await dashedCount(page) > 0, `a dashed slope is drawn at ${where}, zoom ${z}, with no network`);
    }
}

/** Moves the open map, without loading the page again. */
async function moveTo(page, zoom, [lat, lon]) {
    await page.evaluate(([z, la, lo]) => window.__map.jumpTo({center: [lo, la], zoom: z - 1}), [zoom, lat, lon]);
    await mapReady(page);
}

/** Back twice: the offline sheet returns to More, which it was opened from. */
async function closeOfflineSheet(page) {
    for (const name of ['Offline maps', 'More']) {
        const sheet = page.getByRole('dialog', {name, exact: true});
        await sheet.waitFor({timeout: 5000});
        await page.goBack();
        await sheet.waitFor({state: 'detached', timeout: 5000});
    }
}

/** Types the area's name into the search, picks it and checks that the map went there. */
async function searchFinds(page, name, point) {
    const combo = page.getByRole('combobox');
    await combo.click();
    await combo.fill(name);
    const option = page.getByRole('option').filter({hasText: name}).first();
    await option.waitFor({timeout: 10000});
    await option.click();
    await mapReady(page);
    const at = await center(page);
    check(kmBetween(at, point) < 5, `the search goes to ${name} with no network (at ${at})`);
}

/** The "This area" size stays on one line beside the longest name around Kaprun (needs no network cut). */
async function checkSizeWhole(page, areas) {
    const long = areas.filter(a => a.name && a.bytes.europe > 0 && kmBetween(a.point, KAPRUN) < 40)
        .sort((a, b) => (b.was ?? b.name).length - (a.was ?? a.name).length)[0];
    if (!long) return console.log('skipped offline size line: no named European area near Kaprun');
    await moveTo(page, 14, long.point);
    await openFromMore(page, 'more-offline');
    const sheet = page.getByRole('dialog', {name: 'Offline maps'});
    const title = long.was ?? long.name; // as the sheet shows it
    const shown = sheet.locator('b', {hasText: title}).first();
    await shown.waitFor({timeout: 30000});
    const size = shown.locator('xpath=following-sibling::span[1]');
    check(/^\d+ MB$/.test(await size.innerText()), `the size stands beside "${title}"`);
    // the text's own lines: the box stretches to the height of the name beside it
    const lines = await size.evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set([...range.getClientRects()].map(r => Math.round(r.top))).size;
    });
    check(lines === 1, `the size beside "${title}" is on one line (got ${lines})`);
    await closeOfflineSheet(page);
}

/** A saved ski area and automatically kept tiles show with no network (needs the site's offline index). */
async function offlineScenario(browser, name, size, phone) {
    const areas = offlineAreas();
    // the track resorts of the e2e site: the one away from Kaprun with the most track tiles
    const second = areas.filter(a => a.was && a.bytes.tracks > 0 && kmBetween(a.point, KAPRUN) > 50)
        .sort((a, b) => b.bytes.tracks - a.bytes.tracks)[0];
    check(second, 'the offline index has a resort with tracks away from Kaprun');
    const secondName = second.was;
    const [slat, slon] = second.point;
    const kaprun = areas.find(a => a.was === kaprunName);
    check(kaprun, 'the offline index has Kaprun');
    // an area nobody has tracked: European runs, no track tiles; more than a single lift, so that there is a route to plan
    const bare = areas.filter(a => a.name && a.bytes.europe > 30000 && a.bytes.tracks === 0)
        .sort((a, b) => kmBetween(a.point, KAPRUN) - kmBetween(b.point, KAPRUN))[0];
    if (!manifest.europe) console.log('skipped offline without tracks and dashed slopes: the site has no European runs');
    else check(bare, 'the offline index has an area without tracks');

    step('offline save');
    let {context, page, errors} = await freshContext(browser, size, phone);
    await view(page, 14, KAPRUN[0], KAPRUN[1]);
    await page.evaluate(() => navigator.serviceWorker.ready); // the app shell is kept before the network goes
    await openFromMore(page, 'more-offline');
    const sheet = page.getByRole('dialog', {name: 'Offline maps'});
    await sheet.getByRole('button', {name: /^Save for offline use · /}).click();
    // A saved area moves into the Saved areas list (the This area block does not repeat it).
    await sheet.getByText('Saved areas', {exact: true}).waitFor({timeout: 120000});
    await sheet.getByRole('button', {name: 'Delete'}).first().waitFor({timeout: 120000});
    await sheet.getByRole('status').waitFor({state: 'detached', timeout: 120000});
    await page.screenshot({path: path.join(out, `${name}-offline-saved.png`)});
    await closeOfflineSheet(page);
    if (manifest.europe) {
        step('offline save without tracks');
        // seen only at a low zoom: what shows close up later comes from the save
        await moveTo(page, 10, bare.point);
        await openFromMore(page, 'more-offline');
        await sheet.getByRole('button', {name: /^Save for offline use · /}).click();
        await sheet.getByRole('listitem').filter({hasText: bare.name}).getByRole('button', {name: 'Delete'}).waitFor({timeout: 120000});
        await sheet.getByRole('status').waitFor({state: 'detached', timeout: 120000});
        check(await sheet.getByRole('alert').count() === 0, `saving ${bare.name} shows no failure`);
        check(await sheet.getByRole('listitem').count() === 2, 'both areas are in the saved list');
        await page.screenshot({path: path.join(out, `${name}-offline-saved-two.png`)});
        await closeOfflineSheet(page);
        step('offline size line');
        await checkSizeWhole(page, areas);
    }
    if (manifest.sun) {
        step('offline sun parts kept');
        const parts = await page.evaluate(async () => (await (await caches.open('skimap-assets')).keys()).map(r => r.url).filter(u => u.includes('sun.bin?part=')));
        check(parts.length >= 2, `the save kept the sun.bin directory and the resort's block (got ${JSON.stringify(parts)})`);
    }

    step('offline reload');
    await goOffline(context, page);
    await view(page, 14, KAPRUN[0], KAPRUN[1]);
    check(await page.getByTestId('offline-chip').isVisible(), 'the offline chip shows at Kaprun');
    for (const z of [13, 14, 16]) {
        await page.evaluate(([zoom, la, lo]) => window.__map.jumpTo({center: [lo, la], zoom: zoom - 1}), [z, KAPRUN[0], KAPRUN[1]]);
        await mapReady(page);
        check(await trackCount(page) > 0, `saved tracks render at Kaprun, zoom ${z}, with no network`);
    }
    await page.screenshot({path: path.join(out, `${name}-offline-kaprun.png`)});

    check(segTarget || !(manifest.segments && manifest.segstats), 'the site has segments, so one near Kaprun must be found for the offline card check');
    if (segTarget) {
        step('offline segment');
        await view(page, 16, segTarget.c[1], segTarget.c[0]);
        const spot = await segmentSpot(page, segTarget);
        check(spot, 'the saved segment is tappable with no network');
        await tap(page, phone, spot.x, spot.y);
        await page.getByTestId('segment-sheet').getByTestId('seg-scale').waitFor({timeout: 10000});
        await page.goBack();
        await page.getByTestId('segment-sheet').waitFor({state: 'detached', timeout: 5000});
    }

    if (manifest.europe) {
        step('offline dashed Kaprun');
        await view(page, 14, KAPRUN[0], KAPRUN[1]);
        await checkDashed(page, kaprun.point, 'Kaprun');
    }
    step('offline search Kaprun');
    await view(page, 14, slat, slon); // from the far resort, so arriving at Kaprun is the search's doing
    await searchFinds(page, kaprunName, kaprun.point);

    step('offline dropdown');
    await view(page, 14, KAPRUN[0], KAPRUN[1]);
    await dropdownOnTop(page);
    step('offline far');
    await view(page, 14, slat, slon);
    check(await trackCount(page) === 0, `no tracks render at ${secondName} (not saved)`);
    check(await page.getByTestId('offline-chip').isVisible(), 'the chip stays visible away from the saved area');
    if (manifest.routes) {
        step('offline route');
        const pair = routePair();
        check(pair, 'routes.json has a pair to plan');
        await view(page, 14, KAPRUN[0], KAPRUN[1]);
        const sheet = await planRoute(page, phone, pair);
        await planned(sheet);
        await page.screenshot({path: path.join(out, `${name}-offline-route.png`)});
        await page.goBack(); // the sheet's back entry
        await sheet.waitFor({state: 'detached', timeout: 5000});
        await clearRouteBar(page);
    }

    if (manifest.sun) {
        step('offline sun');
        // The realistic idiom, as view() does: open the address in the open tab, then reload straight away. The map's
        // moveend inside the hashchange handler used to write the address back without /sun before the layer rendered.
        await page.goto(SITE + SUN_HASH);
        await page.reload();
        await mapReady(page);
        await page.getByTestId('sun-slider').waitFor({timeout: 20000});
        check(await page.evaluate(() => window.__map.getLayoutProperty('sun-pieces', 'visibility')) === 'visible', 'the sun layer shows with no network');
        await page.waitForFunction(() => window.__map.querySourceFeatures('sun').length > 0, null, {timeout: 15000});
        check(page.url().endsWith('/sun'), `the address still ends in /sun after the reload (got ${page.url()})`);
        await page.getByTestId('sun-slider').focus();
        await page.keyboard.press('End');
        check(await sunLabel(page) === '17:00', 'the slider works with no network');
        const line = await page.getByTestId('sun-weather').innerText();
        check(/No forecast|forecast from \d+ h ago/.test(line), `the weather line shows the age or no forecast (got ${JSON.stringify(line)})`);
    }

    if (manifest.europe) {
        // A tab of its own, on the slopes: the one above is left in the sun view, which is remembered and hides them.
        await page.evaluate(key => localStorage.removeItem(key), 'skimap.layer');
        const tab = await context.newPage();
        tab.on('pageerror', e => errors.push(String(e)));
        await offlineWithoutTracks(tab, name, phone, bare);
    }

    check(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
    await context.close();

    step('offline kept');
    // Tiles the map loaded on its own are kept, with no save.
    ({context, page, errors} = await freshContext(browser, size, phone));
    await view(page, 14, slat, slon);
    check(await trackCount(page) > 0, `${secondName} has tracks online`);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForTimeout(3000);
    await goOffline(context, page);
    await view(page, 14, slat, slon);
    check(await trackCount(page) > 0, `tracks at ${secondName} render with no network after only viewing them`);
    if (manifest.routes) {
        step('offline route not saved');
        await openRoute(page);
        await page.getByText('save the area under Offline maps').waitFor({timeout: 10000});
        await page.waitForTimeout(600); // the sheet slides in
        await page.screenshot({path: path.join(out, `${name}-offline-route-not-saved.png`)});
    }
    check(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
    await context.close();
    console.log(`OK offline ${name}`);
}

/** The saved area nobody has tracked, still offline: dashed slopes, sun, search and a route on its runs. */
async function offlineWithoutTracks(page, name, phone, area) {
    const [lat, lon] = area.point;
    step('offline without tracks: dashed');
    await view(page, 14, lat, lon);
    await checkDashed(page, area.point, area.name);
    await page.screenshot({path: path.join(out, `${name}-offline-no-tracks.png`)});

    step('offline without tracks: search');
    await view(page, 14, KAPRUN[0], KAPRUN[1]);
    await searchFinds(page, area.name, area.point);

    if (manifest.routeseu) {
        step('offline without tracks: route');
        const index = JSON.parse(fs.readFileSync(path.join(site, manifest.routeseu), 'utf8'));
        const row = index.areas.find(r => r[0] === area.id);
        const pair = row && routePair(`routes/eu/${row[5]}.json`, area.point);
        check(pair, `${area.name} has a route file with a pair to plan`);
        await view(page, 14, lat, lon);
        const sheet = await planRoute(page, phone, pair);
        await planned(sheet);
        await page.screenshot({path: path.join(out, `${name}-offline-no-tracks-route.png`)});
        await page.goBack();
        await sheet.waitFor({state: 'detached', timeout: 5000});
        await clearRouteBar(page);
    } else console.log('skipped offline route without tracks: the site has no European routes');

    if (manifest.sun || manifest.suneu) {
        step('offline without tracks: sun');
        await page.goto(`${SITE}/#14/${lat.toFixed(5)}/${lon.toFixed(5)}/sun`);
        await page.reload();
        await mapReady(page);
        const none = page.getByTestId('sun-weather').filter({hasText: /No sun data for this area yet|coming soon/});
        const slider = page.getByTestId('sun-slider');
        await slider.or(none).first().waitFor({timeout: 20000});
        if (area.sun) await page.waitForFunction(() => window.__map.querySourceFeatures('sun').length > 0, null, {timeout: 15000});
        const says = await page.getByTestId('sun-panel').innerText();
        const drawn = await page.evaluate(() => window.__map.querySourceFeatures('sun').length);
        check(drawn > 0 || /No sun data for this area yet|coming soon/.test(says),
            `the sun view of ${area.name} shows sun or says it has none (got ${JSON.stringify(says)})`);
        console.log(`offline sun at ${area.name}: ${drawn > 0 ? 'drawn' : 'says none'}`);
    } else console.log('skipped offline sun without tracks: the site has no sun data');
}

/** A start and a destination for the router, read from a route file (routes.json by default): the top of a lift, and
 * the bottom of a lift down in the valley that skiing leads to from there, preferring about 600 m between them so two
 * taps are easy to tell apart. The first ski edge off the top belongs to a labelled run, so the sheet can show a run
 * name. */
function routePair(file = manifest.routes, centre = KAPRUN) {
    const g = JSON.parse(fs.readFileSync(path.join(site, file), 'utf8'));
    const km = (a, b) => Math.hypot((a[1] - b[1]) * 111, (a[0] - b[0]) * 75) * 1000;
    const ski = new Map();
    for (const e of g.edges) if (e[2] === 1) (ski.get(e[0]) ?? ski.set(e[0], []).get(e[0])).push(e);
    const bottoms = new Set(g.edges.filter(e => e[2] === 0).map(e => e[0]));
    const labelled = e => g.format === 2 ? e[6] >= 0 && !!g.runs[e[6]]?.[0] : true;
    const found = [];
    const tops = new Set(g.edges.filter(e => e[2] === 0).map(e => e[1]));
    for (const top of tops) {
        const from = g.nodes[top];
        // near the centre
        if (Math.abs(from[1] - centre[0]) >= 0.05 || Math.abs(from[0] - centre[1]) >= 0.07) continue;
        if (!(ski.get(top) ?? []).some(labelled)) continue;
        // lift bottoms that skiing from the top reaches within about 1.5 km of the top
        const seen = new Set([top]), queue = [top];
        while (queue.length) {
            const n = queue.shift();
            for (const e of ski.get(n) ?? []) {
                if (seen.has(e[1]) || km(from, g.nodes[e[1]]) > 1500) continue;
                seen.add(e[1]);
                queue.push(e[1]);
            }
        }
        for (const n of seen) {
            const d = km(from, g.nodes[n]);
            if (n !== top && bottoms.has(n) && d > 300) found.push({d, from, to: g.nodes[n]});
        }
    }
    found.sort((a, b) => Math.abs(a.d - 600) - Math.abs(b.d - 600));
    return found[0] ? {from: [found[0].from[1], found[0].from[0]], to: [found[0].to[1], found[0].to[0]]} : null; // [lat, lon]
}
const ROUTE_SUMMARY = /\d+ (min|h) · (\d+ lifts? · )?arrive \d\d:\d\d/;
/** The route is there and its sheet is at rest: on its way to another size it holds its small and its full content. */
async function planned(sheet, timeout = 15000) {
    await sheet.getByText(ROUTE_SUMMARY).first().waitFor({timeout});
    await sheet.locator('[inert]').first().waitFor({state: 'detached', timeout: 5000});
}
// the minimised bar leaves the arrival out: it would go stale
const BAR_SUMMARY = /^(?=\d)(\d+ h ?)?(\d+ min)?( · \d+ lifts?)?$/;

/** Screen points of two [lat, lon] spots with both in view, clear of the top bar and the bottom bar. */
async function screenPair(page, a, b) {
    await page.evaluate(([a, b]) => {
        const m = window.__map;
        // From 640 px the route window is a panel on the left that stays open while picking: keep the points beside it.
        const panel = document.querySelector('[role=dialog][aria-label="Plan a route"]');
        const r = panel && window.innerWidth >= 640 ? panel.getBoundingClientRect() : null;
        const left = r && r.left < 50 ? Math.round(r.right) + 50 : 50;
        // On a phone the card is at the top, with the line of messages under it.
        const card = document.querySelector('[data-testid=route-card]')?.getBoundingClientRect();
        m.fitBounds([[Math.min(a[1], b[1]), Math.min(a[0], b[0])], [Math.max(a[1], b[1]), Math.max(a[0], b[0])]],
            {padding: {top: Math.max(160, card ? card.bottom + 70 : 0), bottom: 160, left, right: 50}, maxZoom: 15, duration: 0, bearing: m.getBearing()});
    }, [a, b]);
    await mapReady(page);
    return page.evaluate(([a, b]) => {
        const m = window.__map;
        const pt = ([la, lo]) => { const p = m.project([lo, la]); return {x: p.x, y: p.y}; };
        return [pt(a), pt(b)];
    }, [a, b]);
}

/** Closing the route sheet leaves the route as a bar; end it so the next scenario starts clean. */
async function clearRouteBar(page) {
    const clear = page.getByTestId('route-bar-clear');
    if (await clear.count() > 0) await clear.click();
}

/** Opens the route sheet, taps From and To on the map, and returns the summary text. */
async function planRoute(page, phone, pair) {
    // a laptop's open key would lie over the points
    const hideKey = page.getByRole('button', {name: 'Hide legend', exact: true});
    if (await hideKey.count()) await hideKey.click();
    await openRoute(page);
    const sheet = page.getByRole('dialog', {name: 'Plan a route'});
    await sheet.waitFor();
    for (const [which, spot] of [['From', pair.from], ['To', pair.to]]) {
        // the sheet hides while picking, so the points are projected on the visible map each time
        await routeField(page, which).click();
        await page.getByText(`${which}: Tap the map`).waitFor();
        const [a, b] = await screenPair(page, pair.from, pair.to);
        const at = which === 'From' ? a : b;
        check(await page.evaluate(({x, y}) => !!document.elementFromPoint(x, y)?.closest('.maplibregl-canvas-container'), at),
            `nothing lies over the map where ${which} is tapped`);
        await tap(page, phone, at.x, at.y);
        await sheet.waitFor();
        check(await page.getByTestId('descent-sheet').count() === 0 && await page.getByTestId('segment-sheet').count() === 0,
            `tapping the map while picking ${which} opens no descent or segment card`);
    }
    return sheet;
}

/** Puts a planned route away into its bar: with the arrow of a phone's top card, or the X of a laptop's panel. */
const putRouteAway = async page => page.getByRole('button', {name: await isPhone(page) ? 'Back to the map' : 'Close', exact: true}).click();

/** A planned route leaves a phone's sheet at one line: pulls it up to the steps and the switches. */
async function pullUpRoute(page) {
    const line = page.getByRole('dialog', {name: 'Plan a route'}).locator('h2 button');
    if (await line.count()) await line.click();
    await planned(page.getByRole('dialog', {name: 'Plan a route'}));
}

/** The tapped slope stays in sight: the map slides it clear of its card, once, and never against the person. */
async function inViewScenario(browser, name, size, phone) {
    if (!segTarget) { console.log('  no segment in this site: the in-view scenario is skipped'); return; }
    step(`in view ${name}: a low tap slides clear of the card`);
    // Without a service worker, which would answer the card's request before the gate below sees it.
    const context = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'en-US', serviceWorkers: 'block'});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    // The card's numbers wait for `release`, so the map can be moved while the card is loading.
    let release = () => {};
    let gate = Promise.resolve();
    await page.route(`**/${manifest.segstats}`, async route => { await gate; await route.continue(); });
    const [slon, slat] = segTarget.c;
    const seg = page.getByTestId('segment-sheet');
    const card = seg.locator('xpath=ancestor::section');
    const still = () => page.waitForFunction(() => !window.__map.isMoving(), null, {timeout: 5000});
    let place; // the tapped place, [lat, lon]
    const where = () => spotOf(page, place);
    /** Loads the map afresh with the section at (x, y) on the screen, and taps it there. */
    const tapAt = async (x, y) => {
        await page.goto('about:blank');
        await page.goto(`${SITE}/#16/${slat.toFixed(5)}/${slon.toFixed(5)}`);
        await mapReady(page);
        const spot = await segmentSpot(page, segTarget);
        check(spot, `segment ${segTarget.id} is tappable`);
        place = await placeAt(page, spot);
        await page.evaluate(([dx, dy]) => window.__map.panBy([dx, dy], {animate: false}), [spot.x - x, spot.y - y]);
        await mapReady(page);
        await tap(page, phone, x, y);
        await seg.waitFor({timeout: 10000});
    };
    const sideways = size.height < 400;
    const [x, y] = phone ? [size.width / 2, size.height * 0.75] : [size.width - 150, size.height - 150];
    await tapAt(x, y);
    await seg.getByTestId('seg-scale').waitFor({timeout: 10000});
    await page.waitForTimeout(700); // the card slides in for 300 ms, the map for 250 ms
    await still();
    let p = await where(), box = await card.boundingBox();
    if (sideways) check(p.y > 0 && p.y < box.y, `the tapped point shows above the card (y ${p.y.toFixed(0)}, card from ${box.y.toFixed(0)})`);
    else if (phone) check(p.y <= box.y - 70 && p.y > 120, `the tapped point is clear above the card (y ${p.y.toFixed(0)}, card from ${box.y.toFixed(0)})`);
    else check(p.x <= box.x - 70 && p.x > box.x - 90, `the tapped point is just left of the card (x ${p.x.toFixed(0)}, card from ${box.x.toFixed(0)})`);
    await page.screenshot({path: path.join(out, `inview-${name}.png`)});
    const before = await center(page);
    await page.waitForTimeout(500);
    const later = await center(page);
    check(metres(before, later) < 0.5, 'the map rests after its slide');
    await page.goBack();
    await seg.waitFor({state: 'detached', timeout: 5000});
    await page.waitForTimeout(400);
    check(metres(before, await center(page)) < 0.5, 'closing the card does not move the map back');

    if (!sideways) {
        step(`in view ${name}: a map moved while the card loads stays there`);
        gate = new Promise(r => { release = r; });
        await tapAt(x, y);
        await page.waitForTimeout(700);
        await still();
        const low = (await card.boundingBox()).height;
        if (phone) await touchDrag(page, size.width / 2, 220, 150, 400);
        else {
            await page.mouse.move(400, 250);
            await page.mouse.down();
            await page.mouse.move(480, 330, {steps: 6});
            await page.mouse.move(550, 400, {steps: 6});
            await page.mouse.up();
        }
        await page.waitForTimeout(600);
        await still();
        const moved = await center(page);
        p = await where();
        release();
        await seg.getByTestId('seg-scale').waitFor({timeout: 10000});
        await page.waitForTimeout(600);
        box = await card.boundingBox();
        check(box.height > low + 40, `the card grew once its numbers came (${low.toFixed(0)} to ${box.height.toFixed(0)} px)`);
        check(phone ? p.y > box.y - 72 : p.x > box.x - 72, `the check bites: the place lies where the map would have slid for it (${JSON.stringify(p)})`);
        check(metres(moved, await center(page)) < 0.5, 'the map stays where the person left it');
    }
    if (phone && !sideways) {
        step(`in view ${name}: a double tap on a slope zooms in on that slope`);
        await tapAt(x, y); // from here on the numbers are there at once, and so is the full card
        await seg.getByTestId('seg-scale').waitFor({timeout: 10000});
        await page.goBack();
        await seg.waitFor({state: 'detached', timeout: 5000});
        await page.waitForTimeout(400);
        const high = 150; // above where the card will be, and high enough for the map to slide
        p = await where();
        await page.evaluate(([dx, dy]) => window.__map.panBy([dx, dy], {animate: false}), [p.x - x, p.y - high]);
        await mapReady(page);
        const zoom = await page.evaluate(() => window.__map.getZoom());
        await tap(page, phone, x, high);
        await page.waitForTimeout(180);
        await tap(page, phone, x, high);
        await page.waitForTimeout(1200);
        const zoomed = await page.evaluate(() => window.__map.getZoom());
        check(zoomed > zoom + 0.5, `the map zoomed in (${zoom.toFixed(2)} to ${zoomed.toFixed(2)})`);
        p = await where();
        check(Math.hypot(p.x - x, p.y - high) < 10, `the tapped place is still under the finger (${p.x.toFixed(0)}, ${p.y.toFixed(0)})`);
    }
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
}

async function allInView(browser) {
    await inViewScenario(browser, 'phone', {width: 390, height: 844}, true);
    await inViewScenario(browser, 'phone sideways', {width: 568, height: 320}, true);
    await inViewScenario(browser, 'desktop', {width: 1280, height: 800}, false);
}

/** Closing and reopening the route sheet keeps the view the person moved to: the route is fitted once. */
async function routeViewScenario(browser) {
    const pair = routePair();
    check(pair, 'routes.json has a route pair');
    const context = await browser.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'en-US'});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`${SITE}/#14/${KAPRUN[0]}/${KAPRUN[1]}`);
    await page.reload();
    await mapReady(page);
    step('route view: reopening keeps the view');
    const sheet = await planRoute(page, true, pair);
    await planned(sheet);
    await page.waitForTimeout(1000); // the fit animation
    const free = await sheet.evaluate(el => el.getBoundingClientRect().top - document.querySelector('[data-testid=route-card]').getBoundingClientRect().bottom);
    check(free > 844 / 2, `a planned route leaves the map more than half of the screen (${free} px)`);
    check(await sheet.getByTestId('go').isVisible(), 'and Start is on the line that stays');
    await pullUpRoute(page);
    check(await sheet.locator('ol li').first().isVisible(), 'pulled up it has the steps');
    await page.evaluate(() => window.__map.jumpTo({center: [12.60, 47.16], zoom: 13}));
    await page.keyboard.press('Escape');
    await sheet.waitFor({state: 'detached', timeout: 5000});
    // Closing the route window minimises the route to a bar that opens it again; the line stays drawn.
    const bar = page.getByTestId('route-bar');
    await bar.waitFor({timeout: 5000});
    check(await bar.getByText(BAR_SUMMARY).count() === 1, 'the route bar shows the route summary');
    check(await page.evaluate(async () => (await window.__map.getSource('route').getData()).features.length) > 0,
        'the route line stays drawn after the sheet closes');
    await page.getByTestId('route-bar-open').click();
    await planned(sheet);
    await page.waitForTimeout(1200);
    const v = await page.evaluate(() => ({c: window.__map.getCenter(), z: window.__map.getZoom()}));
    check(Math.abs(v.c.lng - 12.60) < 1e-4 && Math.abs(v.c.lat - 47.16) < 1e-4 && Math.abs(v.z - 13) < 1e-3,
        `reopening the route sheet leaves the map where it was (${v.c.lng.toFixed(4)}, ${v.c.lat.toFixed(4)} z${v.z.toFixed(2)})`);
    step('route view: Back while picking, and Clear');
    await routeField(page, 'To').click();
    await page.getByText('Tap the map', {exact: false}).waitFor({timeout: 5000});
    await page.goBack();
    await page.getByText('Tap the map', {exact: false}).waitFor({state: 'detached', timeout: 5000});
    await sheet.waitFor({timeout: 5000});
    check(await sheet.getByText(ROUTE_SUMMARY).count() === 1, 'Back while picking cancels the pick and keeps the route sheet');
    await page.keyboard.press('Escape');
    await bar.waitFor({timeout: 5000});
    await page.getByTestId('route-bar-clear').click();
    await bar.waitFor({state: 'detached', timeout: 5000});
    check(await page.evaluate(async () => (await window.__map.getSource('route').getData()).features.length) === 0,
        'Clear empties the route line');
    step('route view: a place chosen by its name keeps that name');
    await openRoute(page);
    await sheet.waitFor({timeout: 5000});
    await routeField(page, 'To').click();
    const picker = page.getByTestId('place-picker');
    await page.getByTestId('map-cross').waitFor({timeout: 5000});
    await picker.getByRole('searchbox').fill('bahn');
    const first = picker.locator('li button').first();
    const wanted = await first.locator('span').first().innerText();
    await first.click();
    await picker.waitFor({state: 'detached', timeout: 5000});
    const shown = await routeField(page, 'To').innerText();
    check(shown === wanted, `the field says what was chosen (${wanted}, got ${shown})`);
    step('route view: from the zoomed-out map to a route, for somebody new');
    await page.evaluate(() => window.__map.jumpTo({center: [11.9, 46.9], zoom: 6}));
    await page.getByRole('button', {name: 'Back to the map', exact: true}).click();
    await sheet.waitFor({state: 'detached', timeout: 5000});
    await openRoute(page);
    await sheet.getByText('First choose your ski area').waitFor({timeout: 5000});
    await sheet.getByRole('button', {name: 'Search', exact: true}).click();
    check(await page.evaluate(() => !!document.activeElement?.closest('[role=search]')), 'Search puts the cursor into the search field');
    await page.keyboard.type('Kaprun');
    await page.getByRole('option').first().click();
    await sheet.waitFor({timeout: 5000});
    await page.waitForFunction(() => window.__map.getZoom() > 9 && !window.__map.isMoving(), null, {timeout: 10000});
    await sheet.getByText(/your start on the map|Tap where you want to go/).first().waitFor({timeout: 5000});
    const room = await sheet.evaluate(el => el.getBoundingClientRect().top - document.querySelector('[data-testid=route-card]').getBoundingClientRect().bottom);
    check(room > 844 / 2, `while the points are missing the map keeps more than half of the screen (${room} px)`);
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
}

/** The sheet sequences on a 375 px phone: Back unwinds one sheet at a time, a closed route sheet leaves a bar, focus
 * follows the sheets, and no label is wider than its box in either language. */
async function sequencesScenario(browser) {
    const {context, page, errors} = await freshContext(browser, {width: 375, height: 812}, true);
    const open = async () => {
        await page.goto('about:blank'); // a clean history: no sheet entries left from the step before
        await page.goto(`${SITE}/#14/${KAPRUN[0]}/${KAPRUN[1]}`);
        await page.reload();
        await mapReady(page);
    };
    const moreButton = page.getByRole('button', {name: /^(More|Menü)$/});
    const routeLine = () => page.evaluate(async () => (await window.__map.getSource('route').getData()).features.length);
    const onSite = () => page.url().startsWith(SITE) && page.locator('canvas.maplibregl-canvas').isVisible();
    await open();

    step('sequences: More > Offline > Back lands on More');
    await moreButton.click();
    const more = page.getByRole('dialog', {name: 'More', exact: true});
    await more.waitFor({timeout: 5000});
    await page.getByTestId('more-offline').click();
    const offline = page.getByRole('dialog', {name: 'Offline maps'});
    await offline.waitFor({timeout: 5000});
    await page.goBack();
    await offline.waitFor({state: 'detached', timeout: 5000});
    await more.waitFor({timeout: 5000});
    check(await more.isVisible(), 'Back from Offline maps lands on More');
    await page.goBack();
    await more.waitFor({state: 'detached', timeout: 5000});
    check(await page.getByRole('dialog').count() === 0, 'a second Back leaves More and the map is bare');
    check(await onSite(), `a second Back stays on the site (got ${page.url()})`);

    if (segTarget) {
        step('sequences: run card > segment > Back lands on the run card');
        const hit = await descentPoint(page);
        check(hit, 'a descent is on screen at Kaprun');
        await tap(page, true, hit.x, hit.y);
        const descent = page.getByTestId('descent-sheet');
        await descent.getByText('Steepest').waitFor({timeout: 10000});
        const [slon, slat] = segTarget.c;
        await page.evaluate(([lon, lat]) => window.__map.jumpTo({center: [lon, lat], zoom: 15}), [slon, slat]);
        await mapReady(page);
        const spot = await segmentSpot(page, segTarget);
        check(spot, `segment ${segTarget.id} is tappable beside the run card`);
        await tap(page, true, spot.x, spot.y);
        const seg = page.getByTestId('segment-sheet');
        await seg.getByTestId('seg-scale').waitFor({timeout: 10000});
        // The run's card waits under the section's: its run must not lie over the section or fade its colours.
        const litRun = () => page.evaluate(() => { const m = window.__map;
            return {on: m.getFilter('highlight-piste')[0] !== 'boolean', wash: m.getPaintProperty('surface-wash', 'raster-opacity')}; });
        { const l = await litRun(); check(!l.on && l.wash === 1, `the section's colours are full and the run is not over them (got ${JSON.stringify(l)})`); }
        await page.goBack();
        await seg.waitFor({state: 'detached', timeout: 5000});
        await descent.waitFor({timeout: 5000});
        { const l = await litRun(); check(l.on && l.wash === 0.15, `back on the run's card the run is on top again (got ${JSON.stringify(l)})`); }
        check(await descent.isVisible(), 'Back from the segment card shows the run card');
        await page.goBack();
        await descent.waitFor({state: 'detached', timeout: 5000});
        check(await onSite(), 'Back closes the run card and stays on the site');
    }

    if (manifest.routes) {
        const pair = routePair();
        check(pair, 'routes.json has a route pair');
        await open();
        step('sequences: the route stays after its sheet closes');
        const sheet = await planRoute(page, true, pair);
        await planned(sheet);
        await page.keyboard.press('Escape');
        await sheet.waitFor({state: 'detached', timeout: 5000});
        // Closing the route window leaves the bar.
        const bar = page.getByTestId('route-bar');
        await bar.waitFor({timeout: 5000});
        check(await bar.getByText(BAR_SUMMARY).count() === 1, 'the route bar shows the summary');
        check(await routeLine() > 0, 'the route line stays drawn');
        await page.getByTestId('route-bar-open').click();
        await sheet.waitFor({timeout: 5000});
        check(await routeField(page, 'From').count() === 1 && await routeField(page, 'To').count() === 1,
            'the bar opens the sheet with its inputs');
        await page.keyboard.press('Escape');
        await bar.waitFor({timeout: 5000});
        await page.getByTestId('route-bar-clear').click();
        await bar.waitFor({state: 'detached', timeout: 5000});
        check(await routeLine() === 0, 'Clear empties the route line');
    }

    if (manifest.routes) {
        await open();
        step('sequences: Back while picking keeps the sheet');
        await openRoute(page);
        const sheet = page.getByRole('dialog', {name: 'Plan a route'});
        await sheet.waitFor({timeout: 5000});
        await routeField(page, 'From').click();
        const banner = page.getByText('From: Tap the map');
        await banner.waitFor({timeout: 5000});
        await page.goBack();
        await banner.waitFor({state: 'detached', timeout: 5000});
        await sheet.waitFor({timeout: 5000});
        check(await sheet.isVisible(), 'Back while picking returns to the sheet');
        await page.goBack();
        await sheet.waitFor({state: 'detached', timeout: 5000});
        check(await onSite(), 'a second Back closes the sheet and stays on the site');
    }

    step('sequences: focus lands in the sheet and returns');
    await open();
    await moreButton.click();
    await more.waitFor({timeout: 5000});
    await page.waitForFunction(() => document.activeElement?.tagName === 'H2' && !!document.activeElement.closest('[role=dialog]'), null, {timeout: 5000});
    check(await page.evaluate(() => document.activeElement.textContent) === 'More', 'focus is on the sheet title when More opens');
    await page.keyboard.press('Escape');
    await more.waitFor({state: 'detached', timeout: 5000});
    await page.waitForFunction(() => (document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.trim()) === 'More', null, {timeout: 5000});
    check(true, 'focus returns to the More button');

    step('sequences: labels fit at 375 px');
    for (const lang of ['en', 'hu']) {
        await page.evaluate(l => localStorage.setItem('skimap.lang', l), lang);
        await open();
        const fit = async what => {
            const bad = await page.evaluate(() => {
                const wide = el => el.scrollWidth > el.clientWidth;
                const out = [...document.querySelectorAll('[role=dialog] h2, [role=dialog] button, [data-testid^=more-]')]
                    .filter(wide).map(el => (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 40));
                if (document.documentElement.scrollWidth > innerWidth) out.push('page');
                return out;
            });
            check(bad.length === 0, `${what} (${lang}): nothing is wider than its box (${bad.join(' | ')})`);
        };
        await moreButton.click();
        await page.getByTestId('more-offline').waitFor({timeout: 5000});
        await fit('More');
        if (manifest.routes) {
            await page.keyboard.press('Escape');
            await page.getByTestId('more-offline').waitFor({state: 'detached', timeout: 5000});
            await openRoute(page);
            await page.getByRole('dialog').first().waitFor({timeout: 5000});
            await fit('Plan a route');
        }
        await page.keyboard.press('Escape');
    }
    await page.evaluate(() => localStorage.removeItem('skimap.lang'));
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
    console.log('OK sequences');
}

/** Routing and sharing: plan a route over Kaprun, open shared pins and bad links. Needs a site with routes.json. */
async function routingScenario(browser, name, size, phone) {
    const pair = routePair();
    check(pair, 'routes.json has a lift top with a way on skis down to a lift bottom more than 300 m away');
    const [slat, slon] = pair.from;
    const open = async url => {
        const context = await browser.newContext({
            viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'en-US',
            geolocation: {latitude: slat, longitude: slon}, permissions: ['geolocation'],
        });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(String(e)));
        await page.goto(url);
        await page.reload();
        await mapReady(page);
        return {context, page, errors};
    };

    step('route by taps');
    let {context, page, errors} = await open(`${SITE}/#14/${KAPRUN[0]}/${KAPRUN[1]}`);
    let sheet = await planRoute(page, phone, pair);
    await planned(sheet);
    const features = await page.evaluate(async () => {
        const s = window.__map.getSource('route');
        return s ? (await s.getData()).features.length : -1;
    });
    check(features > 0, `the route source has features (got ${features})`);
    await pullUpRoute(page);
    // Run network: ski steps carry the run's label, and two ski steps in a row never share one.
    const rows = await sheet.locator('ol li').evaluateAll(lis => lis.map(li => {
        const spans = li.querySelectorAll('span.block');
        return {label: spans[0]?.textContent ?? '', detail: spans[1]?.textContent ?? ''};
    }));
    const isSki = r => /%/.test(r.detail) && !/\d\d:\d\d/.test(r.detail);
    const generic = /^(Ski|Descent|Lesiklás|Unnamed .* run|Lift|Walk)$/;
    const skiLabels = rows.filter(isSki).map(r => r.label);
    check(skiLabels.some(l => !generic.test(l)), `a ski step is named for its run (got ${JSON.stringify(rows.map(r => r.label))})`);
    check(rows.every((r, i) => !(isSki(r) && i > 0 && isSki(rows[i - 1]) && r.label === rows[i - 1].label)),
        `two ski steps in a row never share a name (got ${JSON.stringify(rows.map(r => r.label))})`);
    await page.screenshot({path: path.join(out, `${name}-route.png`)});
    await inputsReadable(page, `${name} route`);

    if (segTarget) {
        step('segment over a route');
        // One sheet at a time: a tapped segment covers the route sheet, the route stays drawn underneath,
        // and back brings the route sheet again before the next back closes it.
        const dialogs = () => page.locator('section[role=dialog], aside[role=dialog]').count();
        const routeDialog = page.getByRole('dialog', {name: 'Plan a route'});
        const routeFeatures = () => page.evaluate(async () => {
            const src = window.__map.getSource('route');
            return src ? (await src.getData()).features.length : -1;
        });
        const endpoints = async () => [
            await routeField(page, 'From').first().innerText(),
            await routeField(page, 'To').innerText(),
        ];
        const before = await endpoints();
        check(await dialogs() === 1, `one sheet shows while the route is planned (got ${await dialogs()})`);
        // bring the segment into the part of the map the route sheet leaves free
        await page.evaluate(({c}) => {
            const m = window.__map;
            const phone = window.innerWidth < 640;
            m.jumpTo({center: [c[0], c[1]], zoom: 15, padding: phone ? {top: 170, bottom: Math.round(window.innerHeight * 0.6), left: 0, right: 0} : {top: 0, bottom: 0, left: 0, right: 420}});
        }, {c: segTarget.c});
        await mapReady(page);
        const spot = await segmentSpot(page, segTarget);
        check(spot, `segment ${segTarget.id} is tappable beside the route sheet`);
        await tap(page, phone, spot.x, spot.y);
        await page.getByTestId('segment-sheet').waitFor();
        // On a laptop the route panel stays beside the segment card; on a phone the card replaces the route sheet.
        check(await routeDialog.count() === (phone ? 0 : 1), 'the route sheet is gone while the segment sheet shows (a laptop keeps its panel)');
        check(await dialogs() === (phone ? 1 : 2), `the segment card shows over the route (got ${await dialogs()})`);
        check(await routeFeatures() > 0, 'the route is still drawn under the segment sheet');
        await page.screenshot({path: path.join(out, `${name}-route-segment.png`)});
        await page.goBack();
        await page.getByTestId('segment-sheet').waitFor({state: 'detached', timeout: 5000});
        await routeDialog.waitFor();
        check(await dialogs() === 1, `one sheet shows after back (got ${await dialogs()})`);
        check(JSON.stringify(await endpoints()) === JSON.stringify(before), 'the route sheet is back with the same From and To');
        check(await routeFeatures() > 0, 'the route is still drawn');
        await page.goBack();
        await routeDialog.waitFor({state: 'detached', timeout: 5000});
        check(await dialogs() === 0, 'no sheet shows after the second back');
        await page.getByTestId('route-bar').waitFor({timeout: 5000});
        check(await routeFeatures() > 0, 'the route stays drawn under the bar after the second back');
        check(page.url().startsWith(SITE), `the second back stays on the site (got ${page.url()})`);
    }
    {
        step('info over a route');
        // The info sheet takes part in the back button: back closes it and the route sheet returns, the page stays.
        // The route window closes to its bar first: the phone's bottom bar (with More) is only there for a minimised route.
        const routeDialog = page.getByRole('dialog', {name: 'Plan a route'});
        if (await routeDialog.count() === 0) await openRoute(page);
        await routeDialog.waitFor({timeout: 5000});
        await page.keyboard.press('Escape');
        await routeDialog.waitFor({state: 'detached', timeout: 5000});
        await page.getByTestId('route-bar').waitFor({timeout: 5000});
        await openFromMore(page, 'more-about');
        const infoDialog = page.getByRole('dialog', {name: 'About siterkep.hu'});
        await infoDialog.waitFor({timeout: 5000});
        await page.goBack();
        await infoDialog.waitFor({state: 'detached', timeout: 5000});
        // About was opened from More, so Back returns to More; the route stays drawn as its bar.
        const moreDialog = page.getByRole('dialog', {name: 'More', exact: true});
        await moreDialog.waitFor({timeout: 5000});
        await page.keyboard.press('Escape');
        await moreDialog.waitFor({state: 'detached', timeout: 5000});
        await page.getByTestId('route-bar').waitFor({timeout: 5000});
        check(page.url().startsWith(SITE), `back from the info sheet stays on the site (got ${page.url()})`);
        check(await page.locator('canvas.maplibregl-canvas').isVisible(), 'the map is still there after back from the info sheet');
    }
    check(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
    await context.close();

    step('shared pin');
    const [la, lo] = pair.to;
    ({context, page, errors} = await open(`${SITE}/?pin=${la},${lo}&label=Meet%20%3Cb%3Ehere%3C%2Fb%3E&at=14:30#15/${la}/${lo}`));
    const card = page.getByRole('dialog', {name: 'Dropped pin'});
    await card.waitFor();
    check(await card.getByText('Meet <b>here</b>', {exact: true}).count() === 1, 'the label shows as plain text');
    check(await card.locator('b').count() === 0, 'the label made no <b> element');
    await card.getByText('14:30', {exact: true}).waitFor();
    check(await page.evaluate(() => location.search) === '', 'the address no longer has the query');
    await page.screenshot({path: path.join(out, `${name}-pin.png`)});
    await card.getByRole('button', {name: 'Route here'}).click();
    sheet = page.getByRole('dialog', {name: 'Plan a route'});
    await planned(sheet);
    await page.screenshot({path: path.join(out, `${name}-pin-route.png`)});
    check(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
    await context.close();

    step('link sheet');
    {
        const [pla, plo] = pair.to;
        ({context, page, errors} = await open(`${SITE}/#13/${slat}/${slon}`));
        await openFromMore(page, 'more-link');
        const links = page.getByRole('dialog', {name: 'Share or open a link'});
        await links.waitFor();
        await inputsReadable(page, 'link sheet');
        await links.getByPlaceholder('Paste a link someone sent you').fill('hello');
        await links.getByRole('button', {name: 'Open', exact: true}).click();
        await links.getByText('This is not a siterkep.hu link').waitFor();
        await links.getByPlaceholder('Paste a link someone sent you').fill(`siterkep.hu/?pin=${pla},${plo}&label=Kaprun%20spot`);
        await links.getByRole('button', {name: 'Open', exact: true}).click();
        const pasted = page.getByRole('dialog', {name: 'Dropped pin'});
        await pasted.waitFor();
        check(await pasted.getByText('Kaprun spot', {exact: true}).count() === 1, 'the pasted pin link opens its card');
        check(await page.getByRole('dialog', {name: 'Share or open a link'}).count() === 0, 'the link sheet closed after opening');
        await page.screenshot({path: path.join(out, `${name}-link-pin.png`)});
        check(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
        await context.close();
    }

    step('shared route link');
    {
        // opened without the reload helper: the link must be read once, and closing the sheet must not bring it back
        const [fla, flo] = pair.from.map(v => v.toFixed(5));
        const [tla, tlo] = pair.to.map(v => v.toFixed(5));
        const ctx = await browser.newContext({
            viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'en-US',
        });
        const pg = await ctx.newPage();
        const errs = [];
        pg.on('pageerror', e => errs.push(String(e)));
        await pg.goto(`${SITE}/?from=${fla},${flo}&to=${tla},${tlo}&mode=fastest#15/${tla}/${tlo}`);
        await mapReady(pg);
        const linkSheet = pg.getByRole('dialog', {name: 'Plan a route'});
        await planned(linkSheet);
        check(await pg.evaluate(() => location.search) === '', 'the address has no query while the shared route is open');
        await putRouteAway(pg);
        await linkSheet.waitFor({state: 'hidden'});
        check(await pg.evaluate(() => location.search) === '', 'closing the shared route sheet does not bring the query back');
        check(await pg.getByTestId('route-bar').count() === 1, 'closing the shared route sheet leaves the route bar');
        check(errs.length === 0, `no page errors (got ${JSON.stringify(errs)})`);
        await ctx.close();
    }

    step('shared route link while the map is late');
    {
        // The map's style is ready an animation frame after the map: late on a slow phone, or in a tab in the background.
        const ctx = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'en-US'});
        await ctx.addInitScript(() => { const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = f => setTimeout(() => raf(f), 400); });
        const pg = await ctx.newPage();
        const errs = [];
        pg.on('pageerror', e => errs.push(String(e)));
        await pg.goto(`${SITE}/?from=${pair.from.map(v => v.toFixed(5))}&to=${pair.to.map(v => v.toFixed(5))}&mode=fastest#15/${pair.to[0]}/${pair.to[1]}`);
        // Asked again and again: a waitForFunction with an async function does not wait for its answer.
        let drawn = false;
        for (let i = 0; i < 40 && !drawn && !errs.length; i++) {
            await pg.waitForTimeout(500);
            drawn = await pg.evaluate(async () => { try { return (await window.__map.getSource('route').getData()).features.length > 0; } catch { return false; } });
        }
        check(errs.length === 0, `no page errors (got ${JSON.stringify(errs)})`);
        check(drawn, 'the route is on the map');
        await ctx.close();
    }

    step('bad link');
    ({context, page, errors} = await open(`${SITE}/?pin=999,abc#14/47.2/12.69`));
    check(await page.getByRole('dialog', {name: 'Dropped pin'}).count() === 0, 'a bad pin link opens no pin card');
    check(await page.locator('canvas.maplibregl-canvas').isVisible(), 'the map opens normally');
    check(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
    await context.close();
    console.log(`OK routing ${name}`);
}

/** Following a route: Go, the next step, an off-route re-route, back from info, arrival. Needs a site with routes.json. */
async function followScenario(browser, name, size, phone, shot) {
    const found = routePair();
    check(found, 'routes.json has a pair to follow');
    // To is tapped 15 m beside the lift bottom, so the route ends with a real walk.
    const pair = {from: found.from, to: [found.to[0] + 15 / 111320, found.to[1]]};
    const [slat, slon] = pair.from;
    const context = await browser.newContext({
        viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'en-US',
        geolocation: {latitude: slat, longitude: slon, accuracy: 10}, permissions: ['geolocation'],
    });
    // Date.now (the follow tick) is the page clock; fixes carry their own timestamp.
    const page = await context.newPage();
    await page.clock.install();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`${SITE}/#14/${KAPRUN[0]}/${KAPRUN[1]}`);
    await page.reload();
    await mapReady(page);

    const bar = page.getByTestId('follow-bar');
    const barName = () => bar.locator('span[title]').first();
    const barText = async () => (await bar.count() ? await bar.innerText() : '');
    const at = async (lat, lon) => { await context.setGeolocation({latitude: lat, longitude: lon, accuracy: 10}); await page.waitForTimeout(400); };
    // [lat, lon] vertices of each drawn step, in order
    const lines = () => page.evaluate(async () => {
        const src = window.__map.getSource('route');
        const data = src ? await src.getData() : {features: []};
        return data.features.filter(f => f.geometry.type === 'LineString')
            .map(f => ({kind: f.properties.kind, pts: f.geometry.coordinates.map(([lo, la]) => [la, lo])}));
    });
    const drawn = async () => JSON.stringify(await lines());

    step(`follow ${name}: Go`);
    const sheet = await planRoute(page, phone, pair);
    await planned(sheet);
    await sheet.getByTestId('go').click();
    await bar.waitFor({timeout: 10000});
    await barName().waitFor({timeout: 15000}); // the first fix plans from the skier; then the bar names the step
    check(await page.getByRole('dialog', {name: 'Plan a route'}).count() === 0, 'Go closes the route sheet to the bar');
    const first = await barName().getAttribute('title');
    check(first && first.length > 0, 'the bar names the first step');
    if (shot) await page.screenshot({path: shot});
    if (phone) {
        // the bar clears the controls it sits among
        const boxes = await page.evaluate(() => {
            const r = sel => [...document.querySelectorAll(sel)].map(e => e.getBoundingClientRect())
                .filter(b => b.width > 0 && b.height > 0).map(b => ({x: b.x, y: b.y, w: b.width, h: b.height}));
            return {bar: r('[data-testid=follow-bar]')[0], others: {
                locate: r('[data-testid=locate]'), chipOffline: r('[data-testid=offline-chip]'),
                chipGroup: r('[data-testid=group-chip]'), legend: r('[data-testid=legend]'),
            }, attribution: r('.maplibregl-ctrl-attrib-button, .maplibregl-ctrl-attrib-inner')};
        });
        // the run or lift name keeps room: about 10 characters of the bar's 22 px type
        const nameW = await barName().evaluate(e => e.getBoundingClientRect().width);
        check(nameW >= 100, `the step name on line 1 is at least 100 px wide (got ${Math.round(nameW)})`);
        // the licence needs the attribution visible: it must not sit under the bar
        const bb = boxes.bar;
        check(boxes.attribution.length > 0, 'the attribution is shown while following');
        const covered = boxes.attribution.filter(o => o.x < bb.x + bb.w && bb.x < o.x + o.w && o.y < bb.y + bb.h && bb.y < o.y + o.h);
        check(covered.length === 0, `the attribution is not under the follow bar: ${JSON.stringify(covered)} vs bar ${JSON.stringify(bb)}`);
        for (const [what, list] of Object.entries(boxes.others)) {
            for (const o of list) {
                const b = boxes.bar;
                const hit = o.x < b.x + b.w && b.x < o.x + o.w && o.y < b.y + b.h && b.y < o.y + o.h;
                check(!hit, `the follow bar overlaps nothing: ${what} ${JSON.stringify(o)} vs bar ${JSON.stringify(b)}`);
            }
        }
    }

    step(`follow ${name}: next step`);
    let route = await lines();
    check(route.length >= 2, `the route has at least two steps to advance through (got ${route.length})`);
    const second = route[1].pts[Math.floor(route[1].pts.length / 2)];
    const before = await barName().getAttribute('title');
    await at(...second);
    await page.waitForFunction(b => document.querySelector('[data-testid=follow-bar] span[title]')?.getAttribute('title') !== b, before, {timeout: 10000});
    // the bar's height changes with the names in it, and the map goes on following all the same
    const leads = () => page.evaluate(() => window.__map._controls.find(c => c._watchState !== undefined)._watchState);
    check(await leads() === 'ACTIVE_LOCK', `the map follows the skier after the bar has changed (got ${await leads()})`);
    const advanced = await barName().getAttribute('title');
    check(advanced !== before, `the bar moved to the next step (still ${before})`);

    step(`follow ${name}: re-route off the route`);
    // a spot 60 m from every vertex and segment of the drawn route, tried north, south, east, west of the current step
    const off = await page.evaluate(([lines, here]) => {
        const k = Math.cos(here[0] * Math.PI / 180) * 111320, M = 111320;
        const segs = [];
        for (const l of lines) for (let i = 0; i + 1 < l.pts.length; i++) segs.push([l.pts[i], l.pts[i + 1]]);
        const dist = (p, [a, b]) => {
            const px = (p[1] - a[1]) * k, py = (p[0] - a[0]) * M, dx = (b[1] - a[1]) * k, dy = (b[0] - a[0]) * M;
            const len2 = dx * dx + dy * dy, u = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
            return Math.hypot(px - u * dx, py - u * dy);
        };
        for (const [dn, de] of [[60, 0], [-60, 0], [0, 60], [0, -60], [43, 43], [-43, -43], [43, -43], [-43, 43]]) {
            const p = [here[0] + dn / M, here[1] + de / k];
            if (Math.min(...segs.map(s => dist(p, s))) > 55) return p;
        }
        return null;
    }, [route, second]);
    check(off, 'a spot 60 m off the route exists');
    await page.clock.runFor(3000); // let any plan from the earlier fixes settle first
    await page.waitForTimeout(1000);
    const drawnBefore = await drawn();
    await at(...off);
    await page.clock.runFor(16000);
    // a real re-route: the drawn route changed and the new one starts within 50 m of where the skier is
    const metresFromOff = pt => Math.hypot((pt[0] - off[0]) * 111320, (pt[1] - off[1]) * 111320 * Math.cos(off[0] * Math.PI / 180));
    let rerouted = null;
    for (let i = 0; i < 40 && !rerouted; i++) {
        const now = await lines();
        if (now.length > 0 && JSON.stringify(now) !== drawnBefore && metresFromOff(now[0].pts[0]) < 50) rerouted = now;
        else await page.waitForTimeout(500);
    }
    check(rerouted, `the route was drawn again from the skier's position after 16 s off route (it still starts ${JSON.stringify((await lines())[0]?.pts[0])}, skier at ${JSON.stringify(off)})`);
    check(await bar.count() === 1, 'the bar is still there after the re-route');

    step(`follow ${name}: info hides the bar, back returns it`);
    await openFromMore(page, 'more-about');
    const info = page.getByRole('dialog', {name: 'About siterkep.hu'});
    await info.waitFor();
    check(await bar.count() === 0, 'the bar is hidden while the info sheet shows');
    await page.goBack();
    await info.waitFor({state: 'detached', timeout: 5000});
    // About was opened from More, so the first back returns there; the second leaves the bar.
    const moreSheet = page.getByRole('dialog', {name: 'More', exact: true});
    await moreSheet.waitFor({timeout: 5000});
    await page.goBack();
    await moreSheet.waitFor({state: 'detached', timeout: 5000});
    await bar.waitFor({timeout: 5000});
    check(await page.getByRole('dialog', {name: 'Plan a route'}).count() === 0, 'back from info and More leaves the bar, not the route sheet');
    await page.goBack();
    await bar.waitFor({state: 'detached', timeout: 5000});
    await page.getByRole('dialog', {name: 'Plan a route'}).waitFor({timeout: 5000});
    check(page.url().startsWith(SITE), `back stays on the site (got ${page.url()})`);

    step(`follow ${name}: arrival`);
    await page.getByRole('dialog', {name: 'Plan a route'}).getByTestId('go').click();
    await bar.waitFor({timeout: 10000});
    await at(off[0] + 0.00001, off[1]); // a fresh fix: the one from before Go is old on the page clock
    await barName().waitFor({timeout: 15000}).catch(async e => { throw new Error(`${e.message}\nthe bar reads: ${JSON.stringify(await barText())}`); });
    route = await lines();
    for (const l of route) await at(...l.pts[l.pts.length - 1]);
    await at(...pair.to);
    await bar.getByText('Arrived', {exact: true}).waitFor({timeout: 10000}).catch(async e => {
        throw new Error(`${e.message}\nthe bar reads: ${JSON.stringify(await barText())}; steps ${JSON.stringify(route.map(l => [l.kind, l.pts.length]))}; to ${JSON.stringify(pair.to)}; last ${JSON.stringify(route.at(-1)?.pts.at(-1))}`);
    });
    await page.clock.runFor(6000);
    await bar.waitFor({state: 'detached', timeout: 10000});
    check(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
    await context.close();
    console.log(`OK follow ${name}`);
}

/** Where the top edge of the open card, or of the picture of a closed one, was painted on each frame while `act` ran. */
async function topEdges(page, act, which = 'section[role=dialog]') {
    await page.evaluate(sel => {
        const tops = window.__tops = [], after = new MessageChannel();
        after.port1.onmessage = () => { const e = document.querySelector(sel); if (e) tops.push(e.getBoundingClientRect().top); };
        const frame = () => { after.port2.postMessage(0); if (window.__tops === tops) requestAnimationFrame(frame); };
        requestAnimationFrame(frame);
    }, which);
    await act();
    await page.waitForTimeout(900);
    return page.evaluate(() => { const t = window.__tops; window.__tops = null; return t; });
}
const largestStep = tops => Math.max(0, ...tops.slice(1).map((y, i) => Math.abs(y - tops[i])));

/** Cards on a phone go with the finger and slide on from there: no jump on any frame. */
async function cardsScenario(browser) {
    const {context, page, errors} = await freshContext(browser, {width: 375, height: 812}, true);
    const card = name => page.getByRole('dialog', {name, exact: true});
    const smooth = (tops, what) => check(tops.length > 15 && largestStep(tops) < 110, `${what} in small steps (largest ${Math.round(largestStep(tops))} px, ${tops.length} frames)`);
    step('cards: one opens over another');
    await view(page, 13, KAPRUN[0], KAPRUN[1]);
    await page.getByRole('button', {name: 'More', exact: true}).click();
    await card('More').waitFor({timeout: 5000});
    await page.waitForTimeout(700);
    smooth(await topEdges(page, () => card('More').getByRole('button', {name: /^About/}).click(), 'section[role=dialog][aria-label^=About]'), 'About comes up');
    check(await page.locator('.sheet-left').count() === 0, 'nothing of More is left behind');
    const about = page.getByRole('dialog', {name: 'About siterkep.hu'});
    const top = () => about.evaluate(e => e.getBoundingClientRect().top);
    const medium = await top();
    step('cards: pulled up and down');
    const up = await topEdges(page, () => touchDrag(page, 187, medium + 20, -200, 250));
    smooth(up, 'the card goes up');
    check(await top() < medium - 200, `it is at its large size (${await top()})`);
    smooth(await topEdges(page, () => touchDrag(page, 187, 142, 240, 250)), 'the card goes down');
    check(Math.abs(await top() - medium) < 1, 'and is back at medium');
    step('cards: a pull on the content');
    smooth(await topEdges(page, () => touchDrag(page, 187, 700, -450, 400)), 'a pull on the content takes the card up');
    check(await about.locator('.overflow-y-auto').evaluate(e => e.scrollTop) > 50, 'and then scrolls the content');
    step('cards: closing');
    smooth(await topEdges(page, () => about.getByRole('button', {name: 'Close'}).click(), '.sheet-left'), 'a closed card slides out');
    check(await card('More').count() === 1 && await page.locator('.sheet-left').count() === 0, 'More is back and nothing is left behind');
    if (manifest.routes) {
        step('cards: the route planner and its black bar');
        await page.goto(`${SITE}/?from=${WAYS.from}&to=${WAYS.to}&mode=fastest#14/${WAYS.to[0]}/${WAYS.to[1]}`);
        const planner = page.getByRole('dialog', {name: 'Plan a route'}), bar = page.getByTestId('route-bar');
        await planned(planner);
        await page.waitForTimeout(700);
        const nothingLeft = async what => check(await page.locator('.sheet-left, .fold-black').count() === 0, `${what}: nothing is left behind`);
        const small = await planner.evaluate(e => e.getBoundingClientRect().top);
        smooth(await topEdges(page, () => touchDrag(page, 187, small + 12, 75, 300), 'section[role=dialog], .bottom-sheet.sheet-left'), 'the planner goes into its bar');
        check(await bar.count() === 1 && await planner.count() === 0 && await bar.evaluate(e => getComputedStyle(e).opacity) === '1', 'pulled down, the planner is its bar');
        check(await page.getByTestId('bottom-bar').count() === 1 && await page.getByRole('search').count() === 1 && await page.getByTestId('route-card').count() === 0, 'search and the bottom bar are back in place of From and To');
        await nothingLeft('the bar');
        const box = await bar.boundingBox();
        await touchDrag(page, 100, box.y + 26, -70, 300);
        await planned(planner);
        await page.waitForTimeout(900);
        check(await bar.count() === 0 && await page.getByTestId('route-card').count() === 1, 'pulled up, the bar is the planner again');
        await nothingLeft('the planner');
    }
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
    await windowsOfALaptop(browser);
    console.log('OK cards');
}

/** On a laptop the route panel slides in from the left and out to it, and pushes the map key along. */
async function windowsOfALaptop(browser) {
    if (!manifest.routes) return;
    step('cards: the route panel of a laptop');
    const {context, page, errors} = await freshContext(browser, {width: 1180, height: 760}, false);
    await page.goto(`${SITE}/?from=${WAYS.from}&to=${WAYS.to}&mode=fastest#14/${WAYS.to[0]}/${WAYS.to[1]}`);
    const panel = page.getByRole('dialog', {name: 'Plan a route'}), key = page.getByTestId('legend');
    await panel.getByTestId('go').waitFor({timeout: 20000});
    await page.waitForTimeout(900);
    const place = async () => (await key.boundingBox()).x, pushed = await place();
    // What the browser was given to play: the map draws too slowly here to see each step of it.
    const slides = async (button, from, to) => {
        const xs = await button.evaluate(async b => {
            b.click();
            await new Promise(done => setTimeout(done));
            const key = document.querySelector('aside')?.getAnimations()[0]?.effect.getKeyframes() ?? [];
            return key.map(k => Math.round(parseFloat(k.transform.slice('translateX('.length))));
        });
        check(xs.length > 15 && xs[0] === from && xs.at(-1) === to && largestStep(xs) < 90, `the panel goes from ${from} to ${to} in small steps (got ${xs})`);
        await page.waitForTimeout(1200);
    };
    await slides(panel.getByRole('button', {name: 'Close'}), 0, -450);
    check(await page.locator('.sheet-left').count() === 0, 'nothing of the panel is left behind');
    check(pushed > 400 && await place() < 20, `the key is back at the edge (from ${pushed})`);
    await slides(page.getByTestId('route-bar').getByRole('button', {name: 'Open'}), -450, 0);
    check(await place() === pushed && Math.round((await panel.boundingBox()).x) === 0, 'panel and key are in place');
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
}

/** A slope section shows only its steepness colours and height lines: a ground covers the recorded lines behind it,
 *  with no dividing lines or arrows; a tap brings its direction arrow. */
async function calmScenario(browser) {
    if (!segTarget) { console.log('skipped calm: the site has no slope sections'); return; }
    const drawn = (page, ids) => page.evaluate(layers => window.__map.queryRenderedFeatures({layers}).length, ids);
    for (const [name, size, phone] of [['phone', {width: 375, height: 812}, true], ['desktop', {width: 1280, height: 800}, false]]) {
        for (const zoom of [15, 17]) {
            step(`calm ${name}: a slope section at #${zoom}`);
            const {context, page, errors} = await freshContext(browser, size, phone);
            await view(page, zoom, segTarget.c[1], segTarget.c[0]);
            const spot = await segmentSpot(page, segTarget);
            check(spot, `segment ${segTarget.id} is tappable at #${zoom}`);
            const at = await page.evaluate(({x, y}) => window.__map.queryRenderedFeatures([x, y], {layers: ['segment-ground']}).map(f => f.properties.id), spot);
            check(at.includes(segTarget.id), `the ground lies under the section (got ${JSON.stringify(at)})`);
            const marks = await page.evaluate(() => ['segment-breaks', 'segment-way'].filter(id => window.__map.getLayer(id)));
            check(marks.length === 0, `no dividing lines or arrows on the map (got ${marks})`);
            check(await drawn(page, ['surface-contours']) > 0, 'height lines are drawn on the sections');
            check(await drawn(page, ['segment-way-selected']) === 0, 'no arrow before a tap');
            await page.screenshot({path: path.join(out, `calm-${name}-${zoom}.png`)});
            await tap(page, phone, spot.x, spot.y);
            await page.getByTestId('segment-sheet').getByTestId('seg-scale').waitFor({timeout: 10000});
            await page.waitForFunction(() => window.__map.queryRenderedFeatures({layers: ['segment-way-selected']}).length > 0, null, {timeout: 5000})
                .catch(() => check(false, 'the tapped section shows its direction arrow'));
            check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
            await context.close();
        }
    }
    console.log('OK calm');
}

/** The recorded runs' file answers with an error until the map's own quick tries are used up: the map must still get
 *  it, with nobody reloading. Every source goes this way, the background map too. */
async function basemapRetryScenario(browser) {
    step('a map file that failed comes back');
    const context = await browser.newContext({viewport: {width: 375, height: 812}, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'en-US', serviceWorkers: 'block'});
    const page = await context.newPage();
    let asked = 0;
    await page.route('**/tracks.pmtiles', route => (++asked <= 4
        ? route.fulfill({status: 503, headers: {'Access-Control-Allow-Origin': '*'}, body: 'busy'}) : route.continue()));
    const start = Date.now();
    await page.goto(`${SITE}/#14/${KAPRUN[0]}/${KAPRUN[1]}`);
    await page.waitForFunction(layers => {
        const m = window.__map;
        return !!m && layers.every(l => m.getLayer(l)) && m.queryRenderedFeatures({layers}).length > 0;
    }, TRACK_LAYERS, {timeout: 25000}).catch(() => check(false, `the runs of Kaprun are drawn within 25 s without a reload (${asked} requests)`));
    check(asked > 4, `the file was asked for again after four errors (got ${asked} requests)`);
    await context.close();
    console.log(`OK basemap-retry (drawn after ${((Date.now() - start) / 1000).toFixed(1)} s, ${asked} requests)`);
}

/** The basemap still draws away from the ski areas: 30 km from Kaprun at zoom 12 it has features. Needs a site with a basemap. */
async function basemapStep(browser) {
    step('basemap away from Kaprun');
    const {context, page, errors} = await freshContext(browser, {width: 375, height: 812}, true);
    await page.goto(`${SITE}/#14/${KAPRUN[0]}/${KAPRUN[1]}`);
    await page.reload();
    await mapReady(page);
    // wait for the map's own idle after the jump: loaded() can still be true from before it
    await page.evaluate(([lat, lon]) => new Promise((resolve, reject) => {
        const m = window.__map;
        const timer = setTimeout(() => reject(new Error('the map did not go idle after the jump')), 30000);
        m.once('idle', () => { clearTimeout(timer); resolve(); });
        m.jumpTo({center: [lon, lat + 30 / 111.32], zoom: 12});
    }), KAPRUN);
    const found = await page.evaluate(() => {
        const m = window.__map;
        // 30 km out at z12 is outside the detail footprint: only the low copy (basemap-low) can draw here
        const ids = m.getStyle().layers.filter(l => l.source === 'basemap-low').map(l => l.id);
        const feats = m.queryRenderedFeatures({layers: ids});
        return {layers: ids.length, sources: [...new Set(feats.map(f => f.source))], n: feats.length};
    });
    check(found.layers > 0, 'the style has basemap-low layers');
    check(found.n > 0, `basemap-low draws features 30 km from Kaprun at zoom 12 (got ${JSON.stringify(found)})`);
    check(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
    await context.close();
    console.log(`OK basemap (${found.n} features from ${found.sources.join(', ')})`);
}

/** A two-finger twist about (x, y): the fingers turn around it by deg degrees (clockwise), as real touch events. */
async function twist(page, x, y, deg, radius = 80) {
    const cdp = await page.context().newCDPSession(page);
    const at = a => {
        const dx = radius * Math.cos(a * Math.PI / 180), dy = radius * Math.sin(a * Math.PI / 180);
        return [{x: x - dx, y: y - dy, id: 1}, {x: x + dx, y: y + dy, id: 2}];
    };
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: at(0)});
    for (let i = 1; i <= 12; i++) {
        await page.waitForTimeout(30);
        await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: at(deg * i / 12)});
    }
    await page.waitForTimeout(250); // fingers rest before lifting: no spin afterwards
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await cdp.detach();
}

/** A drag to the side with the right button, or with Ctrl and the left one. */
async function turnDrag(page, ctrl) {
    const button = ctrl ? 'left' : 'right';
    if (ctrl) await page.keyboard.down('Control');
    await page.mouse.move(800, 250);
    await page.mouse.down({button});
    await page.mouse.move(950, 250, {steps: 10});
    await page.waitForTimeout(250);
    await page.mouse.up({button});
    if (ctrl) await page.keyboard.up('Control');
}

/** Turning the map: the compass, no pin from the gesture, the app's camera moves keep the turn, north again. */
async function rotateScenario(browser, name, size, phone) {
    step(`rotate ${name}: open`);
    const context = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'en-US',
        geolocation: {latitude: KAPRUN[0], longitude: KAPRUN[1]}, permissions: ['geolocation', 'accelerometer', 'gyroscope', 'magnetometer']});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`${SITE}/#14/47.20500/12.69000`);
    await mapReady(page);
    const compass = page.getByTestId('compass');
    const pin = page.getByRole('dialog', {name: 'Dropped pin'});
    const bearing = () => page.evaluate(() => window.__map.getBearing());
    const settled = async () => { await page.waitForTimeout(300); await mapReady(page); };
    const turn = async () => {
        if (phone) await twist(page, size.width / 2, size.height * 0.4, 60);
        else await turnDrag(page, false);
        await settled();
    };
    check(await compass.count() === 0, 'no compass while the map faces north');

    step(`rotate ${name}: turn`);
    await turn();
    let turnedTo = await bearing();
    check(Math.abs(turnedTo) > 10, `${phone ? 'a two-finger twist' : 'a right-drag'} turns the map (bearing ${turnedTo})`);
    check(await page.evaluate(() => window.__map.getPitch()) === 0, 'the map never tilts');
    await compass.waitFor({timeout: 5000});
    await page.waitForTimeout(700); // past the long press
    check(await pin.count() === 0, 'turning the map drops no pin');
    check(!/pin=/.test(await page.evaluate(() => location.hash)) && (await page.evaluate(() => location.hash)).split('/').length === 3,
        'the turn is not in the address');
    if (!phone) {
        await turnDrag(page, true);
        await settled();
        check(Math.abs(await bearing() - turnedTo) > 10, 'a Ctrl-drag turns the map');
        check(await pin.count() === 0, 'a Ctrl-drag drops no pin');
        turnedTo = await bearing();
    }

    step(`rotate ${name}: place`);
    const box = await compass.boundingBox();
    const locate = await page.getByTestId('locate').boundingBox();
    check(box.width === 44 && box.height === 44, `the compass is a 44 px target (got ${JSON.stringify(box)})`);
    check(Math.abs(box.x - locate.x) < 2 && box.y >= locate.y + locate.height && box.y - (locate.y + locate.height) <= 16,
        `the compass is just under the location button (${JSON.stringify({box, locate})})`);
    await page.screenshot({path: path.join(out, `rotate-${name}-turned.png`)});

    step(`rotate ${name}: search keeps the turn`);
    const search = page.getByRole('combobox');
    await search.fill('Kaprun');
    await search.press('Enter');
    // the "Showing ..." toast is in the status line; it goes away by itself, so measure it at once
    const status = page.getByTestId('status-line');
    await status.waitFor({timeout: 8000});
    const line = await status.boundingBox();
    check(line.x + line.width <= box.x || line.y >= box.y + box.height || line.y + line.height <= box.y,
        `the compass does not cover the status line (${JSON.stringify({line, box})})`);
    await page.waitForFunction(() => window.__map.isMoving(), null, {timeout: 5000}).catch(() => {});
    await mapReady(page);
    check(Math.abs(await bearing() - turnedTo) < 0.01, `flying to a resort keeps the turn (${turnedTo} -> ${await bearing()})`);

    step(`rotate ${name}: follow and cone`);
    await page.getByTestId('locate').click();
    await page.locator('.maplibregl-user-location-dot').waitFor({timeout: 10000});
    await settled();
    check(Math.abs(await bearing() - turnedTo) < 0.01, `going to the position keeps the turn (got ${await bearing()})`);
    await page.evaluate(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', {alpha: 270, absolute: true})));
    const cone = await page.evaluate(() => document.querySelector('#locate-cone').closest('.maplibregl-marker').style.transform);
    const shown = Number(/rotateZ\((-?[\d.]+)deg\)/.exec(cone)?.[1]);
    check(Math.abs(((shown - (90 - turnedTo)) % 360 + 540) % 360 - 180) < 0.5, `the cone heads east on the turned map (${cone}, bearing ${turnedTo})`);

    step(`rotate ${name}: north`);
    const following = () => page.evaluate(() => !!document.querySelector('.maplibregl-ctrl-geolocate-active'));
    check(await following(), 'following before the compass tap');
    await compass.click();
    // a new position while the map is still turning must not leave it half turned
    await page.waitForTimeout(80);
    await context.setGeolocation({latitude: KAPRUN[0] + 0.001, longitude: KAPRUN[1]});
    await page.waitForTimeout(1500);
    await mapReady(page);
    check(Math.abs(await bearing()) < 0.5, `a tap on the compass brings north back (got ${await bearing()})`);
    check(await compass.count() === 0, 'the compass hides again');
    check(await following(), 'the tap did not end following');

    if (!phone) {
        step(`rotate ${name}: right-click`);
        await page.mouse.click(800, 300, {button: 'right'});
        await pin.waitFor({timeout: 5000});
    }
    check(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
    await context.close();

    if (manifest.routes) {
        step(`rotate ${name}: route fit keeps the turn`);
        const r = await freshContext(browser, size, phone);
        await r.page.goto(`${SITE}/#14/47.20500/12.69000`);
        await mapReady(r.page);
        await r.page.evaluate(() => window.__map.setBearing(40));
        await planRoute(r.page, phone, routePair());
        await r.page.waitForTimeout(900);
        await mapReady(r.page);
        check(Math.abs(await r.page.evaluate(() => window.__map.getBearing()) - 40) < 0.01, 'fitting the route keeps the turn');
        await r.page.screenshot({path: path.join(out, `rotate-${name}-route.png`)});
        await r.context.close();
    } else {
        console.log('skipped rotate route fit: the site has no routes');
    }
    console.log(`OK rotate ${name} ${size.width}x${size.height}`);
}

async function viewport(browser, name, size, phone) {
    const context = await browser.newContext({
        viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'en-US',
        geolocation: {latitude: KAPRUN[0], longitude: KAPRUN[1]},
        permissions: ['geolocation', 'accelerometer', 'gyroscope', 'magnetometer'],
    });
    // a planned route asks for the forecast: never from the real network
    await context.route('https://api.open-meteo.com/**', route => route.fulfill({status: 200, contentType: 'application/json',
        headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify(forecastStub('Europe/Vienna', 10, -1))}));
    const page = await context.newPage();
    const errors = [];
    const areaRequests = [];
    page.on('request', r => { if (/\/areas\.json/.test(r.url())) areaRequests.push(r.url()); });
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('pageerror', e => errors.push(String(e)));
    const shot = step => page.screenshot({path: path.join(out, `${name}-${step}.png`)});

    step('open');
    // The map opens a shared view.
    await page.goto(`${SITE}/#14/47.20500/12.69000`);
    await mapReady(page);
    check(await page.locator('canvas.maplibregl-canvas').isVisible(), 'the map canvas renders');
    const c = await center(page);
    check(Math.abs(c[0] - KAPRUN[0]) < 1e-3 && Math.abs(c[1] - KAPRUN[1]) < 1e-3, `#14/47.205/12.69 centres there (got ${c})`);
    check(await page.evaluate(() => Math.round(window.__map.getZoom())) === 13, 'hash zoom 14 is MapLibre zoom 13');
    await shot('piste');

    step('descent tap');
    // A tap on a descent opens the sheet with its numbers; a tap on empty map closes it.
    const hit = await descentPoint(page);
    check(hit, 'a descent is on screen at Kaprun');
    const place = await placeAt(page, hit);
    await tap(page, phone, hit.x, hit.y);
    const sheet = page.getByTestId('descent-sheet');
    await sheet.getByText('Steepest').waitFor({timeout: 10000});
    const text = await sheet.innerText();
    check(/\d+%/.test(text) && /\d+(\.\d)? (m|km)/.test(text), `the sheet shows numbers (got ${JSON.stringify(text)})`);
    check(await page.evaluate(() => JSON.stringify(window.__map.getFilter('descent-selected'))) === JSON.stringify(['==', ['get', 'd'], hit.d]),
        'the tapped descent is highlighted');
    await shot('sheet');
    check(await pageStays(page), 'the open sheet does not let the page scroll');
    if (phone) {
        step('sheet pull');
        // A small slow pull snaps back; pulling the card down closes it.
        const box = await sheet.boundingBox();
        await touchDrag(page, box.x + box.width / 2, box.y + 30, 30, 600);
        await page.waitForTimeout(400);
        check(await sheet.isVisible(), 'a small pull leaves the sheet open');
        await touchDrag(page, box.x + box.width / 2, box.y + 30, 220, 300);
        await sheet.waitFor({state: 'detached', timeout: 5000});
        check(await page.evaluate(() => JSON.stringify(window.__map.getFilter('descent-selected'))) === JSON.stringify(['==', ['get', 'd'], -1]),
            'closing by pulling clears the highlight');
        // The map slid to keep the slope clear of the card and stays there: tap the same place, not the same pixel.
        const again = await spotOf(page, place);
        await tap(page, phone, again.x, again.y);
        await sheet.getByText('Steepest').waitFor({timeout: 10000});
    }
    step('empty tap');
    const empty = await emptyPoint(page);
    check(empty, 'an empty spot is on screen');
    await tap(page, phone, empty.x, empty.y);
    await sheet.waitFor({state: 'detached', timeout: 5000});
    check(await pageStays(page), 'after the sheet closes the controls are still on screen');

    if (phone) {
        step('info sheet');
        await openFromMore(page, 'more-about');
        const info = page.getByRole('dialog', {name: 'About siterkep.hu'});
        await info.waitFor({timeout: 5000});
        await page.waitForTimeout(400); // the sheet slides in for 300 ms
        const ib = await info.boundingBox();
        check(ib.x >= 0 && ib.y >= 0 && ib.x + ib.width <= size.width + 0.5 && ib.y + ib.height <= size.height + 0.5,
            `the info sheet lies within the viewport (got ${JSON.stringify(ib)})`);
        const closeBtn = info.getByRole('button', {name: 'Close'});
        const cb = await closeBtn.boundingBox();
        const onTop = await closeBtn.evaluate((el, [x, y]) => { const t = document.elementFromPoint(x, y); return t === el || el.contains(t); },
            [cb.x + cb.width / 2, cb.y + cb.height / 2]);
        check(onTop, 'the info sheet close button is clickable');
        await shot('info');
        await closeBtn.click();
        await info.waitFor({state: 'detached', timeout: 5000});
        // About was opened from More, so closing it returns there; close More too.
        const moreBack = page.getByRole('dialog', {name: 'More', exact: true});
        await moreBack.waitFor({timeout: 5000});
        await page.keyboard.press('Escape');
        await moreBack.waitFor({state: 'detached', timeout: 5000});
    }

    if (phone) {
        step('layers back');
        // The layers sheet closes with the back button too.
        const legend = await openLayers(page);
        await page.goBack();
        await legend.waitFor({state: 'detached', timeout: 5000});
        check(page.url().startsWith(SITE) && await page.locator('canvas.maplibregl-canvas').isVisible(), `back closes the layers sheet and stays on the map (got ${page.url()})`);
    }

    if (segTarget) {
        step('segment tap');
        // A tap on a segment opens its sheet; the phone's back button closes it; a pull or the close button too.
        const [slon, slat] = segTarget.c;
        await page.goto(`${SITE}/#16/${slat.toFixed(5)}/${slon.toFixed(5)}`);
        await mapReady(page);
        const spot = await segmentSpot(page, segTarget);
        check(spot, `segment ${segTarget.id} is tappable near its centre`);
        console.log(`  segment ${segTarget.id} tapped ${spot.exact ? 'at its centre' : 'near its centre'}`);
        const seg = page.getByTestId('segment-sheet');
        const filterIs = async id => await page.evaluate(() => JSON.stringify(window.__map.getFilter('segment-selected')))
            === JSON.stringify(['==', ['get', 'id'], id]);
        const tappedAt = await placeAt(page, spot);
        await tap(page, phone, spot.x, spot.y);
        await seg.getByTestId('seg-scale').waitFor({timeout: 10000});
        const segText = await seg.innerText();
        check(/steepest/.test(segText) && /\d+%/.test(segText) && /recorded runs/.test(segText),
            `the segment sheet shows numbers (got ${JSON.stringify(segText)})`);
        if (segTarget.run) check((await page.getByRole('dialog').first().innerText()).includes(segTarget.run), 'the sheet names the run');
        if (segTarget.tilt !== null) {
            check(await seg.getByTestId('tilt-mark').isVisible(), 'the picture of the tilt shows');
            await page.waitForFunction(() => window.__map.queryRenderedFeatures({layers: ['segment-tilt']}).length > 0, null, {timeout: 10000});
            console.log('  the low edge is marked on the map');
            check(/Leans to the (left|right)/.test(segText), `the lean sentence shows (got ${JSON.stringify(segText)})`);
        }
        check(await filterIs(segTarget.id), 'the tapped segment is outlined');
        const card = seg.locator('xpath=ancestor::section');
        const box = await card.boundingBox();
        const vp = page.viewportSize();
        check(box.x >= 0 && box.x + box.width <= vp.width + 0.5 && box.y >= 0, `the sheet is inside the screen (got ${JSON.stringify(box)})`);
        check(await card.evaluate(el => el.scrollWidth <= el.clientWidth), 'nothing in the sheet is cut off sideways');
        check(await pageStays(page), 'the segment sheet does not let the page scroll');
        if (phone) check(box.width >= vp.width - 1 && box.y + box.height >= vp.height - 1, `on a phone the sheet is a full-width bottom sheet (got ${JSON.stringify(box)})`);
        else check(box.x + box.width > vp.width - 20 && box.y > vp.height / 3, `on desktop the sheet floats bottom-right (got ${JSON.stringify(box)})`);
        await shot('segment');

        step('segment back');
        const hashBefore = await page.evaluate(() => location.hash);
        await page.goBack();
        await seg.waitFor({state: 'detached', timeout: 5000});
        // Back pops the address from before the tap; the app then writes the map's position again (hashchange comes a moment later).
        await page.waitForFunction(h => location.hash === h, hashBefore, {timeout: 2000}).catch(() => {});
        const hashAfter = await page.evaluate(() => location.hash);
        check(hashAfter === hashBefore, `back keeps the address (got ${hashAfter}, wanted ${hashBefore})`);
        check(await filterIs(''), 'back clears the outline');
        await mapReady(page); // still the map page, not the one before it

        step('segment close');
        const again = await spotOf(page, tappedAt);
        await tap(page, phone, again.x, again.y);
        await seg.getByTestId('seg-scale').waitFor({timeout: 10000});
        if (phone) {
            const b = await seg.boundingBox();
            await touchDrag(page, b.x + b.width / 2, b.y + 30, 260, 300);
        } else {
            await page.getByRole('dialog').getByRole('button', {name: 'Close'}).click();
        }
        await seg.waitFor({state: 'detached', timeout: 5000});
        check(await filterIs(''), 'closing clears the outline');
        // The sheet's history entry was popped: one back now would leave the page, not reopen anything.
        await page.waitForTimeout(300);
        check(await page.evaluate(() => location.hash) === hashBefore, 'closing keeps the address');
        check(await page.evaluate(() => history.state === null), 'closing leaves no sheet entry on top');

        step('segment pan back');
        // Panning with the sheet open, then closing it (back button, then the X): the map stays where it was panned.
        for (const how of ['back', 'close']) {
            await page.goto(`${SITE}/#16/${slat.toFixed(5)}/${slon.toFixed(5)}`);
            await mapReady(page);
            await tap(page, phone, spot.x, spot.y);
            await seg.getByTestId('seg-scale').waitFor({timeout: 10000});
            const target = [slat + 0.004, slon + 0.004];
            await page.evaluate(([la, lo]) => window.__map.jumpTo({center: [lo, la]}), target);
            await mapReady(page);
            await page.waitForTimeout(200);
            if (how === 'back') await page.goBack(); else await page.getByRole('dialog').getByRole('button', {name: 'Close'}).click();
            await seg.waitFor({state: 'detached', timeout: 5000});
            await page.waitForTimeout(500);
            const there = await center(page);
            check(Math.abs(there[0] - target[0]) < 1e-4 && Math.abs(there[1] - target[1]) < 1e-4,
                `${how} after a pan keeps the map where it was panned (got ${there}, wanted ${target})`);
            const h = await page.evaluate(() => location.hash);
            const m = /^#16\/(-?[\d.]+)\/(-?[\d.]+)/.exec(h);
            check(m && Math.abs(+m[1] - target[0]) < 1e-4 && Math.abs(+m[2] - target[1]) < 1e-4, `${how} after a pan leaves the new position in the address (got ${h})`);
        }

        if (manifest.routes) {
            step('segment: Route here');
            await page.goto(`${SITE}/#16/${slat.toFixed(5)}/${slon.toFixed(5)}`);
            await mapReady(page);
            const from = await placeAt(page, spot);
            await tap(page, phone, spot.x, spot.y);
            await seg.getByTestId('seg-scale').waitFor({timeout: 10000});
            // The card's main button plans the way to the tapped point; closing the plan brings the card back.
            const here = card.getByRole('button', {name: 'Route here'});
            check((await here.boundingBox()).height >= 44, 'Route here is at least 44 px high');
            await here.click();
            await page.getByRole('dialog', {name: 'Plan a route'}).waitFor({timeout: 10000});
            await seg.waitFor({state: 'detached', timeout: 5000});
            const end = await page.waitForFunction(async () => {
                const ends = (await window.__map.getSource('pins')?.getData())?.features ?? [];
                return ends.find(f => f.properties.label === 'B')?.geometry.coordinates ?? null;
            }, null, {timeout: 10000}).then(h => h.jsonValue());
            check(metres(from, [end[1], end[0]]) < 30, `the route ends at the tapped point (${metres(from, [end[1], end[0]]).toFixed(0)} m away)`);
            await page.keyboard.press('Escape');
            await seg.getByTestId('seg-scale').waitFor({timeout: 10000});
            check(await filterIs(segTarget.id), 'closing the route shows the slope card again, with its section outlined');
            await page.goBack();
            await seg.waitFor({state: 'detached', timeout: 5000});
            await clearRouteBar(page);
        }

        if (roughTarget) {
            step('rough segment');
            // A rough segment shows approximate numbers, says so right under them, and gives no verdict.
            await page.goto(`${SITE}/#16/${roughTarget.c[1].toFixed(5)}/${roughTarget.c[0].toFixed(5)}`);
            await mapReady(page);
            const rspot = await segmentSpot(page, roughTarget);
            check(rspot, `rough segment ${roughTarget.id} is tappable`);
            await tap(page, phone, rspot.x, rspot.y);
            await seg.getByTestId('seg-scale').waitFor({timeout: 10000});
            const rt = await seg.innerText();
            check(/≈\d+%/.test(rt), `a rough segment's numbers carry ≈ (got ${JSON.stringify(rt)})`);
            const why = roughTarget.passes <= 2 ? 'Few recorded runs' : 'The recordings cover only part of it';
            check(rt.includes(why), `a rough segment with ${roughTarget.passes} runs says why`);
            check(!/than marked|marked colour|Not on a marked piste|No marked grade/.test(rt), `a rough segment has no verdict (got ${JSON.stringify(rt)})`);
            check(!/Based on/.test(rt) || rt.indexOf(why) < rt.indexOf('Based on'), 'the rough label sits above the passes line');
            await shot('segment-rough');
            await page.goBack();
            await seg.waitFor({state: 'detached', timeout: 5000});
        }

        step('descent back');
        // The descent sheet closes with the back button too.
        await rested(page);
        await page.goto(`${SITE}/#14/47.20500/12.69000`);
        await mapReady(page);
        const dh = await descentPoint(page);
        await tap(page, phone, dh.x, dh.y);
        await page.getByTestId('descent-sheet').getByText('Steepest').waitFor({timeout: 10000});
        await page.goBack();
        await page.getByTestId('descent-sheet').waitFor({state: 'detached', timeout: 5000});
    }

    step('heat');
    // The heat view from a link.
    await rested(page);
    await page.goto(`${SITE}/#14/47.20500/12.69000/heat`);
    await mapReady(page);
    const vis = await page.evaluate(() => ['heat', 'pieces-piste'].map(id => window.__map.getLayoutProperty(id, 'visibility') ?? 'visible'));
    check(vis[0] === 'visible' && vis[1] === 'none', `#…/heat shows the heat layer (got ${vis})`);
    check(/\/heat$/.test(await page.evaluate(() => location.hash)), 'the heat view stays in the address');
    await shot('heat');

    step('locate');
    // You are here.
    await page.goto(`${SITE}/#12/47.30000/12.80000`);
    await mapReady(page);
    await page.getByTestId('locate').click();
    await page.locator('.maplibregl-user-location-dot').waitFor({timeout: 10000});
    await mapReady(page);
    const here = await center(page);
    check(Math.abs(here[0] - KAPRUN[0]) < 2e-3 && Math.abs(here[1] - KAPRUN[1]) < 2e-3, `locate centres on the position (got ${here})`);
    await shot('locate');

    step('search');
    // Search flies to a resort.
    await page.goto(`${SITE}/#7/47.85000/16.01000`);
    await mapReady(page);
    const search = page.getByRole('combobox');
    await search.fill('Kaprun');
    await search.press('Enter');
    await page.waitForFunction(() => window.__map.isMoving(), null, {timeout: 5000}).catch(() => {});
    await mapReady(page);
    if (manifest.resorts) {
        // the whole of it, clear of the search field and of a phone's bottom bar
        const {resorts} = JSON.parse(fs.readFileSync(path.join(site, manifest.resorts), 'utf8'));
        const {box} = resorts.find(r => r.name === kaprunName);
        const at = await page.evaluate(([w, s, e, n]) => {
            const m = window.__map, a = m.project([w, n]), b = m.project([e, s]);
            const under = id => document.querySelector(`[data-testid=${id}]`)?.getBoundingClientRect();
            return {left: a.x, top: a.y, right: b.x, bottom: b.y, w: innerWidth, from: under('top-bar').top + 44, to: under('bottom-bar')?.top ?? innerHeight};
        }, box);
        check(at.left >= 0 && at.right <= at.w && at.top >= at.from && at.bottom <= at.to, `the search shows the whole of ${kaprunName} (${JSON.stringify(at)})`);
        check(at.right - at.left > at.w / 2 || at.bottom - at.top > (at.to - at.from) / 2, `and no more than that (${JSON.stringify(at)})`);
    } else {
        const there = await center(page);
        const [lat, lon] = skiAreas[kaprunName];
        check(Math.abs(there[0] - lat) < 1e-3 && Math.abs(there[1] - lon) < 1e-3, `search flies to ${kaprunName} (got ${there})`);
    }
    await shot('search');
    await inputsReadable(page, `${name} search`);

    if (manifest.areas) {
        step('search every area');
        // The European list loads when the search opens, not before; every area can be found and picked.
        await page.goto(`${SITE}/#7/47.85000/16.01000`);
        await mapReady(page);
        areaRequests.length = 0; // the Kaprun search above opened it already; a reload starts clean
        await page.reload();
        await mapReady(page);
        await page.waitForTimeout(500);
        check(areaRequests.length === 0, `areas.json is not requested before the search opens (got ${areaRequests.length})`);
        const box = page.getByRole('combobox');
        await box.click();
        await box.pressSequentially('hogfjall');
        const opt = page.getByRole('option', {name: 'Högfjället'});
        await opt.waitFor({timeout: 10000});
        check(areaRequests.length === 1, `areas.json is requested once when the search opens (got ${areaRequests.length})`);
        check(await page.getByRole('option').count() <= 50, 'the list is capped');
        const toast = page.getByRole('button', {name: 'Showing Högfjället', exact: true}).waitFor({timeout: 8000}).then(() => true, () => false);
        await opt.click();
        check(await toast, 'the "Showing Högfjället" toast appears');
        await page.waitForFunction(() => window.__map.isMoving(), null, {timeout: 5000}).catch(() => {});
        await mapReady(page);
        const se = await center(page);
        // to its runs where its card is known: its point in areas.json lies some km beside them
        const row = JSON.parse(fs.readFileSync(path.join(site, manifest.areas), 'utf8')).areas.find(a => a.name === 'Högfjället');
        const card = path.join(site, `cards/eu/${row.card}.json`);
        const [w, s, e, n] = fs.existsSync(card) ? JSON.parse(fs.readFileSync(card, 'utf8')).box : [row.lon, row.lat, row.lon, row.lat];
        check(se[0] > s - 1e-2 && se[0] < n + 1e-2 && se[1] > w - 1e-2 && se[1] < e + 1e-2, `picking Högfjället flies there (got ${se})`);
        await shot('search-eu');
    }

    check(errors.length === 0, `no console errors (got ${JSON.stringify(errors)})`);
    await context.close();

    step('locate retry');
    // The first position attempt fails (no GPS fix yet): one more tap finds the position.
    const flaky = await browser.newContext({
        viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'en-US',
        geolocation: {latitude: KAPRUN[0], longitude: KAPRUN[1]}, permissions: ['geolocation'],
    });
    await flaky.addInitScript(() => {
        const geo = navigator.geolocation;
        const real = geo.watchPosition.bind(geo);
        let first = true;
        geo.watchPosition = (ok, fail, opts) => {
            if (!first) return real(ok, fail, opts);
            first = false;
            setTimeout(() => fail({code: 2, message: 'no fix', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3}), 50);
            return 9999;
        };
    });
    const rp = await flaky.newPage();
    await rp.goto(`${SITE}/#12/47.30000/12.80000`);
    await mapReady(rp);
    const locate = rp.getByTestId('locate');
    await locate.click();
    // The failure message itself, not any alert that mentions "position": the compass notice ("showing your
    // position only") shows first, before the fake failure at 50 ms, and a tap then would cancel the search.
    await rp.getByRole('alert').getByText('Your position is not available right now.').waitFor({timeout: 5000});
    await locate.click();
    await rp.locator('.maplibregl-user-location-dot').waitFor({timeout: 10000});
    check(await locate.getAttribute('aria-pressed') === 'true', 'the button shows the position as on');
    await flaky.close();

    step('offline');
    // Tiles unavailable: a translated message and a retry that recovers.
    const failing = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'en-US'});
    const fp = await failing.newPage();
    let down = true;
    await fp.route(`${TILES}/latest.json`, route => (down ? route.fulfill({status: 500, body: 'down'}) : route.continue()));
    await fp.goto(`${SITE}/`);
    const alert = fp.getByRole('alert');
    await alert.getByText('The map is unavailable right now').waitFor({timeout: 10000});
    await fp.screenshot({path: path.join(out, `${name}-offline.png`)});
    down = false;
    await alert.getByRole('button', {name: 'Try again'}).click();
    await mapReady(fp);
    await failing.close();
    console.log(`OK ${name} ${size.width}x${size.height}`);
}

/** Two phones split up at the top of a lift and meet again: one looks for the place, both choose a way, one is closed on the
 * slope, and the other one still knows when it is expected, also after being loaded again without the group server. */
async function splitScenario(browser) {
    const top = {latitude: 46.10955, longitude: 12.49824, accuracy: 8}; // the top of Tremol 1, Piancavallo
    const beside = {...top, longitude: 12.49834};
    // Around noon wherever this runs, so that the lifts are open.
    const shift = Math.max(-12, Math.min(14, 12 - new Date().getUTCHours()));
    const phone = async (geolocation, size = {width: 375, height: 812}) => {
        const c = await browser.newContext({viewport: size, deviceScaleFactor: 2, isMobile: size.width < 640, hasTouch: true, locale: 'en-US', geolocation, permissions: ['geolocation'],
            timezoneId: `Etc/GMT${shift > 0 ? '-' : '+'}${Math.abs(shift)}`, serviceWorkers: 'block'});
        await c.route('**/status?*', r => r.abort()); // what is closed there today must not decide
        await c.addInitScript(() => { window.__shared = []; navigator.share = async d => { window.__shared.push(d.url ?? d.text); }; });
        const errors = [], page = await c.newPage();
        page.on('pageerror', e => errors.push(String(e)));
        page.on('console', m => { if (m.type() === 'error' && /Error:|\bat /.test(m.text())) errors.push(m.text().slice(0, 600)); });
        return {c, page, errors};
    };
    const at = `#14/${top.latitude}/${top.longitude}`;
    const shot = (p, name) => p.page.screenshot({path: path.join(out, `split-${name}.png`)});
    const card = p => p.page.getByTestId('split-card');
    const waitCard = (p, re, ms = 40000) => p.page.waitForFunction(([src]) => new RegExp(src).test(document.querySelector('[data-testid=split-card]')?.innerText ?? ''), [re.source], {timeout: ms});
    const A = await phone(top), B = await phone(beside);
    try {
        step('split: Anna and Bea are in one group');
        await A.page.goto(`${SITE}/${at}`);
        await mapReady(A.page);
        await openFriends(A.page);
        await A.page.getByLabel('Your name').fill('Anna');
        await A.page.getByRole('button', {name: 'Share my location'}).click();
        await A.page.getByRole('button', {name: 'Invite friends'}).click();
        await A.page.waitForFunction(() => window.__shared.length > 0, null, {timeout: 20000});
        const group = /group=([A-Za-z0-9_-]{22})/.exec(await A.page.evaluate(() => window.__shared[0]))[1];
        await B.page.goto(`${SITE}/?group=${group}${at}`);
        await mapReady(B.page);
        const join = B.page.getByRole('dialog', {name: 'Join the group?'});
        await join.getByLabel('Your name').fill('Bea');
        await join.getByRole('button', {name: 'Join and share my location', exact: true}).click();
        await B.page.getByTestId('group-chip').waitFor();

        step('split: Anna looks for a place');
        const friends = A.page.getByRole('dialog', {name: /Ski with friends|Sharing with/});
        await friends.getByText('Bea', {exact: true}).waitFor({timeout: 30000});
        await shot(A, 'friends');
        await friends.getByRole('button', {name: 'Split up and meet again'}).click();
        const find = A.page.getByRole('dialog', {name: 'Split up', exact: true});
        await find.getByTestId('split-place').waitFor({timeout: 30000});
        const place = await find.getByTestId('split-place').innerText();
        check(/Busa Grande|Casere/.test(place), `a lift that two ways lead to, got ${place}`);
        await A.page.waitForFunction(() => window.__map.querySourceFeatures('split').length > 0, null, {timeout: 10000});
        await find.getByRole('button', {name: 'Other place'}).waitFor({timeout: 20000});
        await A.page.waitForTimeout(1200);
        await shot(A, 'find');
        await find.getByRole('button', {name: 'Other place'}).click();
        check(await find.getByTestId('split-place').innerText() !== place, 'another place comes');
        await find.locator('[data-way=hard]').click();
        await A.page.waitForTimeout(900);
        await shot(A, 'find-hard');
        for (let i = 0; i < 6 && await find.getByTestId('split-place').innerText() !== place; i++) await find.getByRole('button', {name: 'Other place'}).click();
        await find.getByTestId('split-send').click();

        step('split: Anna goes the easier way');
        const pickA = A.page.getByRole('dialog', {name: 'Which way do you go?'}), pickB = B.page.getByRole('dialog', {name: 'Which way do you go?'});
        await pickA.waitFor({timeout: 10000});
        await A.page.waitForFunction(() => /\d+ min/.test(document.querySelector('[data-testid=split-ways]')?.innerText ?? ''), null, {timeout: 20000});
        await A.page.waitForTimeout(900);
        await shot(A, 'pick');
        await pickA.getByTestId('split-go-easy').click();
        await A.page.getByTestId('follow-bar').waitFor({timeout: 30000});
        await card(A).waitFor();

        step('split: Bea is asked, and goes the harder way');
        await pickB.waitFor({timeout: 40000});
        check((await pickB.innerText()).includes('Anna'), 'the question says whose idea it is');
        await B.page.waitForFunction(() => /Easier[\s\S]*Anna/.test(document.querySelector('[data-testid=split-ways]')?.innerText ?? ''), null, {timeout: 40000});
        await shot(B, 'asked');
        await pickB.getByTestId('split-go-hard').click();
        await B.page.getByTestId('follow-bar').waitFor({timeout: 30000});
        await waitCard(A, /Harder · Bea[\s\S]*≈\d\d:\d\d/);
        await waitCard(B, /Easier · Anna[\s\S]*≈\d\d:\d\d/);
        // A phone reports again and again; the browser only when it moves.
        await A.c.setGeolocation({...top, longitude: top.longitude - 0.00006, accuracy: 7});
        await B.c.setGeolocation({...top, longitude: top.longitude + 0.0002, accuracy: 7});
        for (const p of [A, B]) await p.page.waitForFunction(() => /\d (m|km|min)/.test(document.querySelector('[data-testid=follow-bar]')?.innerText ?? ''), null, {timeout: 20000});
        await A.page.waitForTimeout(700);
        await shot(A, 'riding');
        await shot(B, 'riding-hard');
        const told = /Harder · Bea\s+(≈\d\d:\d\d)/.exec(await card(A).innerText())[1];

        step('split: both phones go away, and Anna looks again where nothing answers');
        await B.page.goto('about:blank');
        await A.page.route('**/g/*', r => r.abort());
        await A.page.reload();
        await mapReady(A.page);
        await waitCard(A, /Harder · Bea[\s\S]*≈\d\d:\d\d/, 20000);
        await A.page.waitForTimeout(500);
        await shot(A, 'back');
        check((await card(A).innerText()).includes(told), `Bea is still expected at ${told}, got ${await card(A).innerText()}`);
        await card(A).getByRole('button', {name: 'Route me there'}).click();
        await A.page.getByTestId('follow-bar').waitFor({timeout: 30000});
        await A.page.unroute('**/g/*');

        step('split: they meet again');
        const {lat, lon} = await A.page.evaluate(() => { const [f] = window.__map.querySourceFeatures('meet').filter(f => f.geometry.type === 'Point'); return f ? {lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1]} : {}; })
            .then(p => p.lat ? p : {lat: 46.10513, lon: 12.51084});
        for (const p of [A, B]) await p.c.setGeolocation({latitude: lat, longitude: lon, accuracy: 8});
        await B.page.goto(`${SITE}/${at}`);
        await mapReady(B.page);
        await waitCard(B, /Everyone is there|Harder · you\s+there/, 60000);
        await waitCard(A, /Everyone is there/, 60000);
        await A.page.waitForTimeout(500);
        await shot(A, 'there');
        await card(A).getByRole('button', {name: 'Done'}).click();
        await card(A).waitFor({state: 'detached', timeout: 10000});
        await card(B).waitFor({state: 'detached', timeout: 40000});
        check(A.errors.length === 0 && B.errors.length === 0, `no page errors: ${[...A.errors, ...B.errors]}`);
    } catch (e) {
        await shot(A, 'FAILED-anna').catch(() => {});
        await shot(B, 'FAILED-bea').catch(() => {});
        for (const x of [...A.errors, ...B.errors]) console.log(`  page error: ${x}`);
        throw e;
    } finally {
        await A.c.close();
        await B.c.close();
    }
    console.log('OK split up and meet again');
}

/** Two phones form a live group through the real server and see each other's dots. */
async function liveScenario(browser) {
    const size = {width: 375, height: 812};
    const spots = {anna: {latitude: 47.205, longitude: 12.69}, bence: {latitude: 47.208, longitude: 12.694}};
    const phone = async (spot) => {
        const c = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'en-US',
            geolocation: spot, permissions: ['geolocation']});
        await c.addInitScript(() => {
            window.__shared = [];
            navigator.share = async d => { window.__shared.push(d.url ?? d.text); };
        });
        const page = await c.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(String(e)));
        // an error while drawing the page is caught by the app's error screen and only written to the console
        page.on('console', m => { if (m.type() === 'error' && /Error:|\bat /.test(m.text())) errors.push(m.text().slice(0, 600)); });
        return {c, page, errors};
    };
    const listed = (page, name) => page.getByRole('dialog', {name: 'Ski with friends'}).getByText(name, {exact: true});
    // a point on a tile edge is returned once per tile: count names
    const dots = page => page.evaluate(() => new Set(window.__map.querySourceFeatures('live').map(f => f.properties.name)).size);
    const open = async page => {
        const dlg = page.getByRole('dialog', {name: 'Ski with friends'});
        if (await dlg.count() === 0) await openFriends(page); // the Friends tab is under the sheet when it is already open
        await dlg.waitFor();
    };
    const A = await phone(spots.anna), B = await phone(spots.bence);
    try {
        step('live: Anna starts');
        await A.page.goto(`${SITE}/#15/47.20500/12.69000`);
        await mapReady(A.page);
        await open(A.page);
        await A.page.getByLabel('Your name').fill('Anna');
        await inputsReadable(A.page, 'live name');
        await A.page.getByRole('button', {name: 'Share my location'}).click();
        await A.page.getByRole('button', {name: 'Invite friends'}).click();
        await A.page.waitForFunction(() => window.__shared.length > 0, null, {timeout: 20000});
        const invite = await A.page.evaluate(() => window.__shared[0]);
        check(/\?group=[A-Za-z0-9_-]{22}/.test(invite), `an invite link was shared, got ${invite}`);

        step('live: Bence joins');
        await B.page.goto(`${SITE}/#15/47.20800/12.69400`);
        await mapReady(B.page);
        const card = B.page.getByRole('dialog', {name: 'Join the group?'});
        const links = B.page.getByRole('dialog', {name: 'Share or open a link'});
        const paste = async () => {
            await openFromMore(B.page, 'more-link');
            await links.getByPlaceholder('Paste a link someone sent you').fill(invite.replace(/^https?:\/\/[^/]+/, SITE));
            await links.getByRole('button', {name: 'Open', exact: true}).click();
        };
        await paste();
        await card.waitFor();
        check(await links.count() === 0, 'the link sheet closed once the invite opened the join card');
        // the same invite pasted again, after the card was put away, shows the card again (it covers the bar while open)
        await B.page.keyboard.press('Escape');
        await card.waitFor({state: 'detached', timeout: 5000});
        const more = B.page.getByRole('dialog', {name: 'More', exact: true}); // the card was opened from there
        if (await more.count()) { await B.page.waitForTimeout(500); await B.page.keyboard.press('Escape'); await more.waitFor({state: 'detached', timeout: 5000}); }
        await paste();
        await card.waitFor();
        // a sheet opened over the card does not cancel the invite: the status line keeps it, and a tap brings the card back
        await B.page.getByTestId('bottom-group').dispatchEvent('click'); // the join card is over the bar: the tap is made on the tab itself
        await B.page.getByRole('dialog', {name: 'Ski with friends'}).waitFor();
        check(await card.count() === 0, 'the group sheet covers the join card');
        await B.page.keyboard.press('Escape');
        const chip = B.page.getByTestId('invite-chip');
        await card.or(chip).first().waitFor();
        if (await chip.count()) await chip.click();
        await card.waitFor();
        await card.getByLabel('Your name').fill('Bence');
        await card.getByRole('button', {name: 'Join and share my location', exact: true}).click();
        await B.page.getByTestId('group-chip').waitFor();

        step('live: Anna sees Bence');
        await A.page.keyboard.press('Escape');
        await open(A.page).catch(() => {});
        const row = listed(A.page, 'Bence');
        await row.waitFor({timeout: 20000});
        const rowOf = page => page.getByRole('dialog', {name: 'Ski with friends'}).getByRole('listitem').filter({hasText: 'Bence'});
        // the distance needs both positions, so it may arrive a post later than the name
        await A.page.waitForFunction(() => /\d (m|km)/.test([...document.querySelectorAll('[role=dialog] li')]
            .find(li => li.textContent.includes('Bence'))?.textContent ?? ''), null, {timeout: 20000});
        const rowText = await rowOf(A.page).innerText();
        const metres = /([\d.]+) (m|km)/.exec(rowText);
        const away = metres[2] === 'km' ? +metres[1] * 1000 : +metres[1];
        check(away > 300 && away < 500, `Bence is about 400 m away, got ${rowText}`);
await A.page.waitForFunction(() => new Set(window.__map.querySourceFeatures('live').map(f => f.properties.name)).size === 1, null, {timeout: 20000});
        await A.page.screenshot({path: path.join(out, 'live-anna.png')});

        step('live: Bence sees Anna');
        await open(B.page);
        await listed(B.page, 'Anna').waitFor({timeout: 20000});
        await B.page.waitForFunction(() => new Set(window.__map.querySourceFeatures('live').map(f => f.properties.name)).size === 1, null, {timeout: 20000});
        await B.page.screenshot({path: path.join(out, 'live-bence.png')});
        await B.page.keyboard.press('Escape');

        if (manifest.routes) {
            const pair = routePair();
            check(pair, 'routes.json has a pair for the meeting point');
            const [la, lo] = pair.to;
            const url = `${SITE}/?pin=${la},${lo}&label=Gipfelbahn%20top#15/${la}/${lo}`;
            const meetFeatures = (page, label) => page.waitForFunction(l => window.__map.querySourceFeatures('meet')
                .some(f => f.properties.label === l), label, {timeout: 20000});
            const meetCount = page => page.evaluate(() => (window.__map.style && window.__map.getSource('meet') ? window.__map.querySourceFeatures('meet').length : 0));

            step('live meet: an old server hides it');
            await A.page.route('**/g/*', async route => {
                const res = await route.fetch();
                const body = await res.json().catch(() => null);
                if (body && typeof body === 'object') delete body.meet;
                await route.fulfill({response: res, json: body});
            });
            await A.page.goto(url);
            await A.page.getByTestId('group-chip').waitFor({timeout: 20000});
            await A.page.waitForTimeout(1500);
            check(await A.page.getByRole('button', {name: 'Meet here'}).count() === 0, 'no Meet here without the meet key');
            await A.page.unroute('**/g/*');
            await A.page.goto(url);

            step('live meet: Anna sets it from a pin');
            await A.page.getByRole('dialog', {name: 'Dropped pin'}).waitFor({timeout: 20000});
            const meetHere = A.page.getByRole('button', {name: 'Meet here'});
            await meetHere.waitFor({timeout: 20000});
            await meetHere.click();
            const setCard = A.page.getByRole('dialog', {name: 'Meet here'});
            await setCard.waitFor();
            check(await setCard.getByRole('textbox').inputValue() === 'Gipfelbahn top', 'the meet label starts as the pin label');
            await inputsReadable(A.page, 'meet label');
            await setCard.getByRole('button', {name: 'Set meeting point', exact: true}).click();
            await meetFeatures(A.page, 'Gipfelbahn top');
            await A.page.waitForFunction(() => /Meet|Meeting point/.test(document.querySelector('[data-testid=group-chip]')?.textContent ?? ''), null, {timeout: 20000});

            step('live meet: Bence sees marker and banner');
            await B.c.setGeolocation({latitude: pair.from[0], longitude: pair.from[1], accuracy: 10});
            const banner = B.page.getByTestId('meet-banner');
            await banner.waitFor({timeout: 30000});
            const bannerText = await banner.innerText();
            check(bannerText.includes('Anna set a meeting point: Gipfelbahn top'), `the banner names Anna and the place, got ${bannerText}`);
            await meetFeatures(B.page, 'Gipfelbahn top');
            await B.page.screenshot({path: path.join(out, 'live-meet-bence.png')});

            step('live meet: Bence routes there');
            await banner.getByRole('button', {name: 'Route me there'}).click();
            await B.page.getByTestId('follow-bar').waitFor({timeout: 30000});
            check(await B.page.getByTestId('meet-banner').count() === 0, 'the banner is gone once Bence routes there');

            step("live meet: Anna sees Bence's ETA");
            await open(A.page);
            await A.page.waitForFunction(() => /\d+ min/.test([...document.querySelectorAll('[role=dialog] li')]
                .find(li => li.textContent.includes('Bence'))?.textContent ?? ''), null, {timeout: 60000});
            const sheetText = await A.page.getByRole('dialog', {name: 'Ski with friends'}).innerText();
            check(/Everyone there in ~\d+ min/.test(sheetText), `the sheet sums up the ETAs, got ${sheetText}`);
            const chipText = await A.page.getByTestId('group-chip').innerText();
            check(/Meet · \d+ min/.test(chipText), `the chip shows the ETA, got ${chipText}`);
            await A.page.screenshot({path: path.join(out, 'live-meet-anna.png')});

            step('live meet: the flag opens the group sheet');
            await A.page.keyboard.press('Escape');
            await A.page.getByRole('dialog', {name: 'Ski with friends'}).waitFor({state: 'detached', timeout: 5000});
            await A.page.evaluate(([la, lo]) => window.__map.jumpTo({center: [lo, la], zoom: 15}), [la, lo]);
            await mapReady(A.page);
            const spot = await A.page.evaluate(([la, lo]) => { const p = window.__map.project([lo, la]); return {x: p.x, y: p.y}; }, [la, lo]);
            await A.page.touchscreen.tap(spot.x + 14, spot.y - 24);
            await A.page.getByRole('dialog', {name: 'Ski with friends'}).waitFor({timeout: 10000});

            step('live meet: Bence arrives');
            await B.c.setGeolocation({latitude: pair.to[0], longitude: pair.to[1], accuracy: 10});
            await A.page.waitForFunction(() => /there ✓/.test([...document.querySelectorAll('[role=dialog] li')]
                .find(li => li.textContent.includes('Bence'))?.textContent ?? ''), null, {timeout: 60000});

            step('live meet: Anna clears it');
            const groupDlg = A.page.getByRole('dialog', {name: 'Ski with friends'});
            await groupDlg.getByRole('button', {name: 'End meeting point', exact: true}).click();
            await groupDlg.getByRole('button', {name: 'End meeting point for everyone?'}).waitFor({timeout: 3000});
            check(await meetCount(A.page) > 0, 'the first tap on Clear only asks, the point stays');
            await groupDlg.getByRole('button', {name: 'End meeting point for everyone?'}).click();
            await A.page.waitForFunction(() => !!window.__map.style && (!window.__map.getSource('meet') || window.__map.querySourceFeatures('meet').length === 0), null, {timeout: 5000});
            await B.page.waitForFunction(() => !!window.__map.style && (!window.__map.getSource('meet') || window.__map.querySourceFeatures('meet').length === 0), null, {timeout: 30000});
            check(await meetCount(A.page) === 0 && await meetCount(B.page) === 0, 'the marker is gone on both phones');
            await A.page.keyboard.press('Escape');
        } else {
            console.log('skipped live meet: the site has no routes');
        }

        step('live: Anna stops');
        await open(A.page).catch(() => {});
        await A.page.getByRole('button', {name: 'Stop sharing'}).click();
        await A.page.getByRole('button', {name: 'Stop sharing your location?'}).click();
        await B.page.waitForTimeout(500);
        await open(B.page).catch(() => {});
        await B.page.getByRole('dialog', {name: 'Ski with friends'}).getByText('Anna', {exact: true}).waitFor({state: 'detached', timeout: 20000});
        check(await dots(B.page) === 0, 'no dots left on the map for Bence');
        await B.page.screenshot({path: path.join(out, 'live-bence-after.png')});
        check(A.errors.length === 0 && B.errors.length === 0, `no page errors: ${[...A.errors, ...B.errors]}`);
    } catch (e) {
        await A.page.screenshot({path: path.join(out, 'FAILED-anna.png')}).catch(() => {});
        await B.page.screenshot({path: path.join(out, 'FAILED-bence.png')}).catch(() => {});
        for (const x of [...A.errors, ...B.errors]) console.log(`  page error: ${x}`);
        throw e;
    } finally {
        await A.c.close();
        await B.c.close();
    }
    console.log('OK live');
}

/** The top area and the key bar in Hungarian at 390 px, at normal and 1.5 times text size: nothing overlaps, overflows or clips. */
async function topAreaScenario(browser) {
    const size = {width: 390, height: 844};
    const context = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'hu-HU'});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`${SITE}/#14/${KAPRUN[0]}/${KAPRUN[1]}`);
    await mapReady(page);
    await goOffline(context, page);
    await page.getByTestId('offline-chip').waitFor({timeout: 10000});
    for (const ts of ['1', '1.5']) {
        step(`top area: Hungarian, text scale ${ts}`);
        await page.evaluate(v => document.documentElement.style.setProperty('--ts', v), ts);
        await page.waitForTimeout(200);
        const m = await page.evaluate(() => {
            const r = sel => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return {l: b.left, r: b.right, t: b.top, b: b.bottom}; };
            const hit = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
            const st = r('[data-testid=status-line]'), ctl = r('[data-testid=map-controls]'), key = r('[data-testid=legend]'), search = r('[data-testid=top-bar] > div');
            const chip = document.querySelector('[data-testid=offline-chip] span:last-child');
            const cut = e => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1; // an ellipsis or a clamped line
            return {st, ctl, key, wide: document.documentElement.scrollWidth > window.innerWidth, hit: {stCtl: hit(st, ctl), stSearch: hit(st, search), keyCtl: hit(key, ctl)},
                minH: st && st.b - st.t, chipClipped: chip ? cut(chip) : null, keyRight: key && key.r, ctlRight: ctl && ctl.r, ctlW: ctl && ctl.r - ctl.l};
        });
        check(m.chipClipped === false, `the offline chip text is not cut off (ts ${ts})`);
        check(!m.wide, `no horizontal page overflow (ts ${ts})`);
        check(m.st && m.ctl && m.key, `the status line, controls and key bar show (ts ${ts})`);
        check(!m.hit.stCtl && !m.hit.stSearch && !m.hit.keyCtl, `the status line, search, controls and key bar do not overlap (ts ${ts}): ${JSON.stringify(m)}`);
        check(m.minH >= 43.5, `the status line is at least 44 px tall (ts ${ts}, got ${m.minH})`);
        check(m.keyRight <= size.width && m.ctlRight <= size.width, `the key bar and controls stay on screen (ts ${ts})`);
        check(m.ctlW >= 43.5, `the controls are at least 44 px wide (ts ${ts})`);
        await page.getByRole('button', {name: 'Menü', exact: true}).click();
        const dlg = page.getByRole('dialog', {name: 'Menü'});
        await dlg.waitFor({timeout: 5000});
        await page.waitForTimeout(400);
        const rows = await dlg.evaluate(el => {
            const box = el.getBoundingClientRect();
            return [...el.querySelectorAll('[data-testid^=more-]')].map(r => {
                const b = r.getBoundingClientRect();
                const texts = [...r.querySelectorAll('span')];
                return {id: r.dataset.testid, h: b.height, inside: b.left >= box.left - 0.5 && b.right <= box.right + 0.5, clip: r.scrollWidth > r.clientWidth + 1,
                    longest: Math.max(...texts.map(t => t.scrollWidth - t.clientWidth)),
                    widest: texts.map(t => `${t.className.slice(0, 30)}|${t.textContent.slice(0, 20)}|${t.scrollWidth - t.clientWidth}`).filter(x => !x.endsWith('|0'))};
            });
        });
        check(rows.length >= 4, `More lists its rows (ts ${ts}): ${JSON.stringify(rows)}`);
        check(rows.every(r => r.inside && !r.clip && r.h >= 43.5), `the More rows fit the sheet and are 44 px tall (ts ${ts}): ${JSON.stringify(rows)}`);
        check(rows.every(r => r.longest <= 1), `no More row text is wider than its box (ts ${ts}): ${JSON.stringify(rows)}`);
        check(await page.getByTestId('more-group').count() === 0 && await page.getByTestId('bottom-group').count() === 0, 'no Group row or tab without a live server');
        const wrapped = await dlg.evaluate(el => [...el.querySelectorAll('[data-testid^=more-] span')].filter(t => {
            const cs = getComputedStyle(t);
            const line = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3;
            return t.getBoundingClientRect().height > 2 * line + 1;
        }).map(t => t.textContent));
        check(wrapped.length === 0, `no More row text wraps past two lines (ts ${ts}): ${wrapped}`);
        // Each sheet with a segmented control: every option's label fits its segment (nothing is cut with an ellipsis).
        const segmentsFit = async (name, what, within) => {
            const sheet = page.getByRole('dialog', {name});
            await sheet.waitFor({timeout: 5000});
            await page.waitForTimeout(300);
            const opts = await (within ?? sheet).evaluate(el => [...el.querySelectorAll('[role=radiogroup] [role=radio]')].map(o => ({text: o.textContent, over: o.scrollWidth - o.clientWidth})));
            check(opts.length >= 2, `${what} shows a segmented control (ts ${ts}): ${JSON.stringify(opts)}`);
            check(opts.every(o => o.over <= 1), `every ${what} option fits its segment (ts ${ts}): ${JSON.stringify(opts)}`);
            const tall = await sheet.evaluate(el => el.scrollWidth <= el.clientWidth + 1);
            check(tall, `the ${what} sheet does not scroll sideways (ts ${ts})`);
            await page.keyboard.press('Escape');
            await sheet.waitFor({state: 'detached', timeout: 5000});
        };
        await page.keyboard.press('Escape');
        await dlg.waitFor({state: 'detached', timeout: 5000});
        if (await page.getByTestId('bottom-route').count() > 0) {
            await page.getByTestId('bottom-route').click();
            await segmentsFit('Útvonaltervezés', 'Route', page.getByTestId('route-card')); // the mode chips are in the top card
        }
        await page.getByTestId('legend').click();
        await segmentsFit('Térképnézet', 'Layers');
    }
    // Links that cannot do what they say tell the visitor so (English, signed out).
    {
        const ctx = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'en-US', serviceWorkers: 'block'});
        const p = await ctx.newPage();
        p.on('pageerror', e => errors.push(String(e)));
        step('top area: ?review=1 signed out says the link is for the owner');
        await p.goto(`${SITE}/?review=1#14/${KAPRUN[0]}/${KAPRUN[1]}`);
        await p.getByRole('button', {name: 'This link is for the site owner', exact: true}).waitFor({timeout: 10000});
        check(true, '?review=1 signed out shows "This link is for the site owner"');
        step('top area: ?group=bogus says the invite is not valid');
        await p.goto(`${FAKE_LIVE_SITE}/?group=bogus#14/${KAPRUN[0]}/${KAPRUN[1]}`);
        await p.getByRole('button', {name: 'This invite has expired or is not valid', exact: true}).waitFor({timeout: 10000});
        check(true, '?group=bogus shows "This invite has expired or is not valid"');
        await ctx.close();
    }
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
    console.log('OK top area hungarian 390');
}

/** A group server that is only the browser: answers the calls the live client makes, so the group UI is reachable without --live. */
async function fakeLive(context, group, meet) {
    const members = [{id: 'anna', name: 'Anna', lat: KAPRUN[0], lon: KAPRUN[1], acc: 10, age: 0, eta: null}];
    await context.route(`http://127.0.0.1:${LIVE_PORT}/**`, route => {
        const req = route.request();
        const headers = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS'};
        if (req.method() === 'OPTIONS') return route.fulfill({status: 204, headers});
        const url = new URL(req.url());
        if (req.method() === 'POST' && url.pathname === `/g/${group}`) { // my own position comes back with the others
            const {member: id, name, lat = null, lon = null} = req.postDataJSON();
            if (!members.some(m => m.id === id)) members.push({id, name, acc: 10, age: 0, eta: null});
            Object.assign(members.find(m => m.id === id), {lat, lon});
        }
        const body = req.method() === 'POST' && url.pathname === '/g' ? {group} : req.method() === 'DELETE' ? {} : {members, meet};
        return route.fulfill({status: 200, contentType: 'application/json', headers, body: JSON.stringify(body)});
    });
}

/** The status line's meeting-point banner, group chip and invite chip, in both languages at 390 px, at normal and 1.5 times text size:
 * the text is never cut and the actions stay on screen. Needs no group server: the group client talks to fakeLive. */
async function liveChipsScenario(browser) {
    const size = {width: 390, height: 844};
    const GROUP = 'AAAAAAAAAAAAAAAAAAAAAA';
    const PLACE = 'Gipfelbahn Bergstation Kaprun, Parkplatz'; // 40 characters, the longest a label can be
    const cut = el => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
    for (const [locale, lang] of [['hu-HU', 'hu'], ['en-US', 'en']]) {
        const T = lang === 'hu'
            ? {join: 'Csatlakozom, és megosztom a helyem', notNow: 'Most nem', close: 'Bezárás', more: 'Menü', routeMe: 'Útvonal oda'}
            : {join: 'Join and share my location', notNow: 'Not now', close: 'Close', more: 'More', routeMe: 'Route me there'};
        const context = await browser.newContext({viewport: size, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale, serviceWorkers: 'block'});
        await fakeLive(context, GROUP, {lat: KAPRUN[0], lon: KAPRUN[1], label: PLACE, mode: 'fastest', noLifts: false, by: 'anna', age: 0});
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(String(e)));
        step(`live chips (${lang}): the join card`);
        await page.goto(`${FAKE_LIVE_SITE}/?group=${GROUP}#14/${KAPRUN[0]}/${KAPRUN[1]}`);
        await mapReady(page);
        const card = page.getByRole('dialog').first();
        await card.waitFor({timeout: 10000});
        // The join card is a task sheet: Join is pinned in the footer, the header says Not now.
        check(await card.getByRole('button', {name: T.notNow, exact: true}).count() === 1, `the join card's header button says "${T.notNow}" (${lang})`);
        const joinBtn = card.getByRole('button', {name: T.join, exact: true});
        const pinned = await joinBtn.evaluate(b => { const f = b.parentElement; return getComputedStyle(f).borderTopWidth !== '0px' && !f.closest('.overflow-y-auto'); });
        check(pinned, `Join sits in the sheet's pinned footer, outside the scrolling body (${lang})`);
        // 2. The invite chip: a second sheet on top of the join card leaves the invite waiting.
        await page.evaluate(() => document.documentElement.style.setProperty('--ts', '1'));
        await page.getByTestId('bottom-more').dispatchEvent('click'); // the join card covers the bar: a tap goes to the card
        const chip = page.getByTestId('invite-chip');
        await chip.waitFor({timeout: 5000});
        for (const ts of ['1', '1.5']) {
            step(`live chips (${lang}): invite chip, text scale ${ts}`);
            await page.evaluate(v => document.documentElement.style.setProperty('--ts', v), ts);
            await page.waitForTimeout(250);
            const m = await chip.evaluate((el, src) => {
                const span = el.querySelector('span:last-child');
                const r = el.closest('[data-testid=status-line]').getBoundingClientRect();
                return {cut: eval(src)(span), right: r.right, text: span.textContent};
            }, cut.toString());
            check(!m.cut, `the invite chip text is not cut off (${lang}, ts ${ts}): ${JSON.stringify(m)}`);
            check(m.right <= size.width - 56 + 1, `the invite chip stays clear of the controls (${lang}, ts ${ts}): ${m.right}`);
        }
        await page.evaluate(() => document.documentElement.style.setProperty('--ts', '1'));
        await chip.click(); // the chip brings the join card back
        // 3. Join: the group starts, and the fake server's meeting point arrives as the banner.
        const dlg = page.getByRole('dialog').first();
        await dlg.waitFor({timeout: 5000});
        await dlg.getByRole('textbox').fill('Bela');
        await dlg.getByRole('button', {name: T.join, exact: true}).click();
        const banner = page.getByTestId('meet-banner');
        await banner.waitFor({timeout: 15000});
        for (const ts of ['1', '1.5']) {
            step(`live chips (${lang}): meeting-point banner, text scale ${ts}`);
            await page.evaluate(v => document.documentElement.style.setProperty('--ts', v), ts);
            await page.waitForTimeout(250);
            const m = await banner.evaluate((el, src) => {
                const text = el.querySelector('[data-testid=meet-banner-text]');
                const st = el.closest('[data-testid=status-line]').getBoundingClientRect();
                const tb = text.getBoundingClientRect();
                const btns = [...el.querySelectorAll('button')].map(b => { const r = b.getBoundingClientRect(); return {t: b.textContent.trim() || b.getAttribute('aria-label'), l: r.left, r: r.right, top: r.top, b: r.bottom}; });
                return {cut: eval(src)(text), textW: tb.width, textB: tb.bottom, text: text.textContent, btns, stR: st.right, stB: st.bottom, stL: st.left};
            }, cut.toString());
            check(!m.cut, `the banner text is not cut off (${lang}, ts ${ts}): ${JSON.stringify(m)}`);
            check(m.textW >= 200, `the banner text has at least 200 px (${lang}, ts ${ts}): ${m.textW}`);
            check(m.text.includes(PLACE), `the banner shows the whole place name (${lang}, ts ${ts}): ${m.text}`);
            check(m.btns.every(b => b.l >= m.stL - 1 && b.r <= m.stR + 1 && b.top >= m.textB - 1 && b.b <= m.stB + 1), `the banner's actions sit under the text, inside the status line (${lang}, ts ${ts}): ${JSON.stringify(m)}`);
            check(m.stR <= size.width - 56 + 1, `the banner stays clear of the controls (${lang}, ts ${ts}): ${m.stR}`);
            if (ts === '1.5' && lang === 'en') await page.screenshot({path: path.join(out, 'large-meet-banner.png')});
        }
        // 4. Dismiss the banner: the group chip is next. No position is going out here, which is the longest text.
        await banner.getByRole('button', {name: T.close, exact: true}).click();
        const group = page.getByTestId('group-chip');
        await group.waitFor({timeout: 10000});
        for (const ts of ['1', '1.5']) {
            step(`live chips (${lang}): group chip, text scale ${ts}`);
            await page.evaluate(v => document.documentElement.style.setProperty('--ts', v), ts);
            await page.waitForTimeout(250);
            const m = await group.evaluate((el, src) => ({cut: eval(src)(el.querySelector('span:last-child')), text: el.textContent, right: el.closest('[data-testid=status-line]').getBoundingClientRect().right}), cut.toString());
            check(!m.cut, `the group chip text is not cut off (${lang}, ts ${ts}): ${JSON.stringify(m)}`);
            check(m.right <= size.width - 56 + 1, `the group chip stays clear of the controls (${lang}, ts ${ts}): ${m.right}`);
            if (ts === '1.5' && lang === 'hu') await page.screenshot({path: path.join(out, 'large-group-chip.png')});
        }
        check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
        await context.close();
    }
    console.log('OK live chips and banner (fake group server)');
}

/** The Sun day control in Hungarian at 390 px, at normal and 1.5 times text size: every day fits its segment. */
async function sunDayHungarianScenario(browser) {
    const size = {width: 390, height: 844};
    const context = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'hu-HU'});
    await context.route('https://api.open-meteo.com/**', route => route.fulfill({status: 200, contentType: 'application/json',
        headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify(forecastStub(sunResort.tz, 10, -1))}));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(SITE + SUN_HASH);
    await page.reload();
    await mapReady(page);
    await page.getByTestId('sun-slider').waitFor({timeout: 20000});
    for (const ts of ['1', '1.5']) {
        step(`top area: Hungarian sun day control, text scale ${ts}`);
        await page.evaluate(v => document.documentElement.style.setProperty('--ts', v), ts);
        await page.waitForTimeout(300);
        const opts = await page.getByTestId('sun-days').evaluate(el => [...el.querySelectorAll('[role=radiogroup] [role=radio]')]
            .map(o => ({text: o.textContent, over: o.scrollWidth - o.clientWidth})));
        check(opts.length >= 2, `the Sun day control shows its days (ts ${ts}): ${JSON.stringify(opts)}`);
        check(opts.every(o => o.over <= 1), `every Sun day option fits its segment (ts ${ts}): ${JSON.stringify(opts)}`);
        check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `the sun panel does not widen the page (ts ${ts})`);
    }
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
    console.log('OK sun day hungarian 390');
}

/** Mean luminance (0-255) of a clip of the page: a real screenshot, decoded and drawn in the page. */
async function meanLuma(page, clip) {
    const png = await page.screenshot({clip});
    return page.evaluate(async b64 => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let sum = 0;
        for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        return sum / (d.length / 4);
    }, png.toString('base64'));
}

/** Dark and large text on the whole app at 390 px, plus the owner's screenshots (light and dark, 2x). */
async function lookScenario(browser) {
    const size = {width: 390, height: 844};
    const shots = arg('--shots') ?? path.join(out, 'look'); // the owner's screenshots
    fs.mkdirSync(shots, {recursive: true});
    const pair = manifest.routes ? routePair() : null;
    const luma = {};
    for (const scheme of ['light', 'dark']) {
        step(`look: ${scheme}`);
        const context = await browser.newContext({viewport: size, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-US', colorScheme: scheme});
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(String(e)));
        await view(page, 14, KAPRUN[0], KAPRUN[1]);
        const shot = name => page.screenshot({path: path.join(shots, `${scheme}-${name}.png`)});
        await shot('map');
        await idle(page);
        // The free middle of the map, clear of the search, controls and key bar: real drawn pixels.
        luma[scheme] = await meanLuma(page, {x: 10, y: 150, width: 250, height: 450});
        const canvas = await page.locator('.maplibregl-canvas').boundingBox();
        check(canvas && canvas.width > 300 && canvas.height > 300, `the map canvas is visible (${scheme})`);
        const ink = {light: 'rgb(20, 26, 38)', dark: 'rgb(232, 236, 243)'}[scheme];
        const surface = {light: 'rgb(255, 255, 255)', dark: 'rgb(28, 35, 49)'}[scheme];
        const colours = dlg => dlg.evaluate(el => ({bg: getComputedStyle(el).backgroundColor, ink: getComputedStyle(el).color}));

        await page.getByRole('button', {name: 'More', exact: true}).click();
        let dlg = page.getByRole('dialog', {name: 'More'});
        await dlg.waitFor({timeout: 5000});
        await page.waitForTimeout(500);
        let c = await colours(dlg);
        check(c.bg === surface && c.ink === ink, `the More sheet uses the ${scheme} surface and ink (${JSON.stringify(c)})`);
        await shot('more');
        if (await page.getByTestId('more-route').count() > 0) {
            await page.getByTestId('more-route').click();
            dlg = page.getByRole('dialog', {name: 'Plan a route'});
            await dlg.waitFor({timeout: 5000});
            await page.waitForTimeout(500);
            c = await colours(dlg);
            check(c.bg === surface && c.ink === ink, `the Route sheet uses the ${scheme} surface and ink (${JSON.stringify(c)})`);
            // The medium detent scrolls its body: wait for the sheet to settle, then the last switch must be reachable.
            let prev = '';
            for (let i = 0; i < 40; i++) {
                const now = JSON.stringify(await dlg.boundingBox());
                if (now === prev) break;
                prev = now;
                await page.waitForTimeout(100);
            }
            const sw = dlg.getByText('Avoid lifts', {exact: true});
            await sw.scrollIntoViewIfNeeded();
            const reach = await dlg.evaluate(el => {
                const body = el.querySelector('.overflow-y-auto');
                const box = el.getBoundingClientRect();
                const t = [...el.querySelectorAll('*')].find(n => n.children.length === 0 && n.textContent === 'Avoid lifts').getBoundingClientRect();
                return {scrolls: body.scrollHeight > body.clientHeight, inSheet: t.top >= box.top - 0.5 && t.bottom <= box.bottom + 0.5,
                    inView: t.top >= 0 && t.bottom <= window.innerHeight, t: [t.top, t.bottom], box: [box.top, box.bottom], vh: window.innerHeight};
            });
            check(reach.scrolls, `the Route sheet body scrolls in the empty state (${scheme}): ${JSON.stringify(reach)}`);
            check(reach.inSheet && reach.inView, `the No lifts switch is fully inside the sheet and viewport after scrolling (${scheme}): ${JSON.stringify(reach)}`);
            await page.evaluate(() => document.querySelector('[role=dialog] .overflow-y-auto').scrollTop = 0);
            await shot('route');
            await page.keyboard.press('Escape');
        } else {
            await page.keyboard.press('Escape');
        }
        await dlg.waitFor({state: 'detached', timeout: 5000});
        dlg = await openLayers(page);
        await page.waitForTimeout(500);
        c = await colours(dlg);
        check(c.bg === surface && c.ink === ink, `the Layers sheet uses the ${scheme} surface and ink (${JSON.stringify(c)})`);
        await shot('layers');
        await page.keyboard.press('Escape');
        await dlg.waitFor({state: 'detached', timeout: 5000});
        // The map's credits, opened: links and the close button read on the card (OSM requires legible credits).
        await view(page, 14, KAPRUN[0], KAPRUN[1]);
        await page.locator('.maplibregl-ctrl-attrib-button').click();
        const attrib = page.locator('.maplibregl-ctrl-attrib.maplibregl-compact-show');
        await attrib.waitFor({timeout: 5000});
        await page.waitForTimeout(300);
        const cr = await attrib.evaluate(el => {
            const rgb = c => c.match(/[\d.]+/g).slice(0, 3).map(Number);
            const lum = c => { const [r, g, b] = rgb(c).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
            const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
            const bg = getComputedStyle(el).backgroundColor;
            const links = [...el.querySelectorAll('a')].map(a => ({text: a.textContent, ratio: ratio(getComputedStyle(a).color, bg)}));
            const btn = el.querySelector('.maplibregl-ctrl-attrib-button');
            // The button's icon is a background SVG, black unless inverted: with the filter it is white on the card.
            const inverted = getComputedStyle(btn).filter.includes('invert');
            return {bg, links, inverted, text: ratio(getComputedStyle(el).color, bg), font: parseFloat(getComputedStyle(el).fontSize)};
        });
        check(cr.links.length >= 1 && cr.links.every(l => l.ratio >= 4.5), `the credit links reach 4.5:1 on the card (${scheme}): ${JSON.stringify(cr)}`);
        check(cr.text >= 4.5, `the credit text reaches 4.5:1 on the card (${scheme}): ${JSON.stringify(cr)}`);
        check(cr.inverted === (scheme === 'dark'), `the credits button icon is inverted in dark only (${scheme}): ${JSON.stringify(cr)}`);
        await shot('credits');
        await page.locator('.maplibregl-ctrl-attrib-button').click();
        await view(page, 14, KAPRUN[0], KAPRUN[1]);
        const spot = await descentPoint(page);
        if (spot) {
            await page.touchscreen.tap(spot.x, spot.y);
            await page.getByTestId('descent-sheet').waitFor({timeout: 10000});
            await page.waitForTimeout(400);
            c = await colours(page.getByRole('dialog').filter({has: page.getByTestId('descent-sheet')}));
            check(c.bg === surface && c.ink === ink, `the run card uses the ${scheme} surface and ink (${JSON.stringify(c)})`);
            await shot('run');
        }
        check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
        await context.close();
    }
    check(luma.light > 150, `the light map is bright (mean luminance ${luma.light})`);
    check(luma.dark > 150 && Math.abs(luma.dark - luma.light) < 12, `the map stays light in dark mode (mean luminance light ${luma.light}, dark ${luma.dark})`);

    // Larger text: nothing overlaps or clips at 1.5 times.
    step('look: large text');
    const context = await browser.newContext({viewport: size, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-US'});
    const page = await context.newPage();
    await view(page, 14, KAPRUN[0], KAPRUN[1]);
    await page.evaluate(() => document.documentElement.style.setProperty('--ts', '1.5'));
    await page.waitForTimeout(300);
    if (pair) {
        const sheet = await planRoute(page, true, pair);
        await planned(sheet);
        await page.waitForTimeout(400);
        const m = await sheet.evaluate(el => {
            const h = el.querySelector('h2'), hb = h.getBoundingClientRect(), box = el.getBoundingClientRect();
            const go = document.querySelector('[data-testid=go]'), gb = go?.getBoundingClientRect();
            return {title: h.textContent, titleClipped: h.scrollWidth > h.clientWidth + 1 || hb.left < box.left - 0.5 || hb.right > box.right + 0.5 || hb.top < 0,
                go: gb ? {t: gb.top, b: gb.bottom, l: gb.left, r: gb.right} : null, vh: window.innerHeight, vw: window.innerWidth};
        });
        check(!m.titleClipped, `the Route title is fully visible at 1.5 (${JSON.stringify(m)})`);
        check(m.go && m.go.t >= 0 && m.go.b <= m.vh && m.go.l >= 0 && m.go.r <= m.vw, `the Route footer button is inside the viewport at 1.5 (${JSON.stringify(m)})`);
        await page.screenshot({path: path.join(shots, 'large-route.png')});
        await page.goBack();
        await sheet.waitFor({state: 'detached', timeout: 5000});
        await clearRouteBar(page);
    }
    await goOffline(context, page);
    await page.getByTestId('offline-chip').waitFor({timeout: 10000});
    await page.waitForTimeout(300);
    const boxes = await page.evaluate(() => {
        const r = sel => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return {l: b.left, r: b.right, t: b.top, b: b.bottom}; };
        const hit = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
        const search = r('[data-testid=top-bar] > div'), st = r('[data-testid=status-line]'), ctl = r('[data-testid=map-controls]');
        return {search, st, ctl, searchSt: hit(search, st), searchCtl: hit(search, ctl), stCtl: hit(st, ctl)};
    });
    check(boxes.search && boxes.st && boxes.ctl, `the search, status line and controls show at 1.5 (${JSON.stringify(boxes)})`);
    check(!boxes.searchSt && !boxes.searchCtl && !boxes.stCtl, `the search, status line and controls do not overlap at 1.5 (${JSON.stringify(boxes)})`);
    await page.screenshot({path: path.join(shots, 'large-map.png')});
    await context.close();
    console.log('OK look: dark and large text');
}

/** UI polish: viewport meta, collapsed credits, route planner alignment, safe-area top bar. A real
 * iPhone is needed for the pinch guard (gesture events) and the standalone status bar. */
async function polishScenario(browser, name, size, phone) {
    const context = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'en-US'});
    const page = await context.newPage();
    const shot = what => page.screenshot({path: path.join(out, `polish-${name}-${what}.png`)});
    step(`polish ${name}: viewport meta`);
    await page.goto(`${SITE}/#5/47.85/16.01`);
    await mapReady(page);
    const meta = await page.evaluate(() => document.querySelector('meta[name=viewport]').content);
    for (const part of ['initial-scale=1', 'viewport-fit=cover']) check(meta.split(/,\s*/).includes(part), `the viewport meta has ${part} (got ${meta})`);
    check(!/maximum-scale|user-scalable/.test(meta), `small print can be enlarged by pinching (got ${meta})`);
    check(await page.evaluate(() => getComputedStyle(document.body).touchAction) === 'manipulation' && await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid=top-bar]')).touchAction) === 'pan-x pan-y',
        'no double-tap zoom, and no pinch on the bar over the map');

    step(`polish ${name}: credits collapsed`);
    const attrib = page.locator('.maplibregl-ctrl-attrib');
    await attrib.waitFor();
    await page.waitForFunction(() => { const c = document.querySelector('.maplibregl-ctrl-attrib').classList; return c.contains('maplibregl-compact') && !c.contains('maplibregl-compact-show'); }, null, {timeout: 8000})
        .catch(() => check(false, 'after a few seconds the credits wait on the info button'));
    const small = await attrib.boundingBox();
    check(small.width < 60, `the collapsed credits are only the button (width ${small.width})`);
    await shot('start');
    await page.locator('.maplibregl-ctrl-attrib-button').click();
    check(await attrib.evaluate(el => el.classList.contains('maplibregl-compact-show')), 'tapping the info button opens the credits');
    const card = await attrib.boundingBox();
    check(card.x >= 0 && card.x + card.width <= size.width && card.y >= 0 && card.y + card.height <= size.height,
        `the open credits lie within the screen (got ${JSON.stringify(card)})`);
    check(await attrib.evaluate(el => getComputedStyle(el.querySelector('.maplibregl-ctrl-attrib-inner')).fontSize) === '12px', 'credits text is 12 px');
    const covered = await page.evaluate(() => {
        const r = document.querySelector('.maplibregl-ctrl-attrib').getBoundingClientRect();
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !top?.closest('.maplibregl-ctrl-attrib');
    });
    check(!covered, 'nothing covers the open credits');
    await shot('credits');
    await page.locator('.maplibregl-ctrl-attrib-button').click();
    check(await attrib.evaluate(el => !el.classList.contains('maplibregl-compact-show')), 'tapping the info button again closes the credits');

    if (phone) {
        step(`polish ${name}: pinch`);
        // Only the map zooms: a pinch on the top bar leaves the page scale alone, a pinch on the map zooms it.
        // (iOS gesture events cannot be emulated here; this covers the viewport meta and touch-action.)
        const scale = () => page.evaluate(() => window.visualViewport.scale);
        const barBox = await page.getByTestId('top-bar').boundingBox();
        await pinch(page, barBox.x + barBox.width / 2, barBox.y + 25, 40, 200);
        check(await scale() === 1, `a pinch on the top bar leaves the page scale at 1 (got ${await scale()})`);
        await mapReady(page);
        const z0 = await page.evaluate(() => window.__map.getZoom());
        await pinch(page, size.width / 2, size.height / 2, 40, 220);
        const z1 = await page.evaluate(() => window.__map.getZoom());
        check(z1 > z0 + 0.5, `a pinch on the map zooms it (zoom ${z0} -> ${z1})`);
        check(await scale() === 1, `the map pinch leaves the page scale at 1 (got ${await scale()})`);
    }

    step(`polish ${name}: top bar below the safe area`);
    const bar = await page.evaluate(() => {
        const probe = document.createElement('div');
        probe.style.cssText = 'position:absolute;top:env(safe-area-inset-top);height:0';
        document.body.append(probe);
        const inset = probe.getBoundingClientRect().top;
        probe.remove();
        const el = document.querySelector('[data-testid="top-bar"]');
        return {inset, top: el.getBoundingClientRect().top, css: getComputedStyle(el).top};
    });
    check(bar.top >= bar.inset, `the top bar starts at or below the safe-area inset (top ${bar.top}, inset ${bar.inset})`);
    check(bar.top >= 8, `the top bar keeps its 8 px margin (top ${bar.top})`);

    step(`polish ${name}: map controls beside the search field`);
    // A column under the search field on phones; from 640 px the toolbar is a row on the search field's line, at the right.
    const place = await page.evaluate(() => {
        const box = el => el.getBoundingClientRect();
        const search = box(document.querySelector('[data-testid="top-bar"] input'));
        const field = document.querySelector('[data-testid="top-bar"] input').closest('.pointer-events-auto');
        return {search: box(field), controls: box(document.querySelector('[data-testid="map-controls"]') ?? document.querySelector('[data-testid="toolbar"]')), width: window.innerWidth, inputTop: search.top};
    });
    if (phone) {
        check(place.controls.top >= place.search.bottom, `on a phone the map controls sit below the search field (${JSON.stringify(place)})`);
    } else {
        const mid = r => r.top + r.height / 2;
        check(Math.abs(mid(place.controls) - mid(place.search)) <= 1,
            `on a wide screen the map controls sit centred on the search field's line (controls ${JSON.stringify(place.controls)}, search ${JSON.stringify(place.search)})`);
        check(Math.abs(place.search.width - 300) <= 1, `the search field stays 300 px wide (${place.search.width})`);
        check(Math.abs(place.width - place.controls.right - 8) <= 1, `the map controls keep the 8 px right margin (right ${place.controls.right} of ${place.width})`);
    }

    step(`polish ${name}: status bar colour strip`);
    // iOS 26+ fills the status bar from a full-width opaque fixed box at the top centre, 4 px down;
    // without one it blurs the page there. The strip must qualify, paint nothing and take no taps.
    const strip = await page.evaluate(() => {
        const el = document.querySelector('.status-strip');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const probe = document.createElement('div');
        probe.style.cssText = 'background:var(--surface)';
        document.body.append(probe);
        const surface = getComputedStyle(probe).backgroundColor;
        probe.remove();
        const hit = document.elementFromPoint(window.innerWidth / 2, 4);
        return {x: r.x, y: r.y, w: r.width, h: r.height, position: cs.position, bg: cs.backgroundColor, surface,
            clip: cs.webkitBackgroundClip || cs.backgroundClip, pe: cs.pointerEvents, hitIsStrip: hit === el,
            statusStyle: document.querySelector('meta[name=apple-mobile-web-app-status-bar-style]')?.content ?? null};
    });
    check(strip !== null, 'the page has the status bar colour strip');
    if (strip) {
        check(strip.position === 'fixed' && strip.x === 0 && strip.y === 0 && strip.w === size.width && strip.h > 10,
            `the strip is fixed, full width and over 10 px tall at the top (got ${JSON.stringify(strip)})`);
        check(strip.bg === strip.surface && !/rgba\(.*,\s*0(\.\d+)?\)$/.test(strip.bg),
            `the strip declares the opaque surface colour (${strip.bg} vs ${strip.surface})`);
        check(strip.clip === 'text' && strip.pe === 'none' && !strip.hitIsStrip, 'the strip paints nothing and takes no taps');
        check(strip.statusStyle !== 'black-translucent', `no translucent status bar style (got ${strip.statusStyle})`);
    }

    if (manifest.routes) {
        step(`polish ${name}: route planner alignment`);
        await openRoute(page);
        const sheet = page.getByRole('dialog', {name: 'Plan a route'});
        await sheet.waitFor();
        await page.waitForTimeout(400);
        // The phone's top card or the laptop's left panel: the locate and swap buttons match, and From and To end at one edge.
        const boxes = await page.evaluate(() => {
            const r = el => { const b = el.getBoundingClientRect(); return {cx: b.x + b.width / 2, cy: b.y + b.height / 2, w: b.width, h: b.height, right: b.right}; };
            const where = document.querySelector('[data-testid=route-card]') ?? document.querySelector('aside[role=dialog]');
            const locate = where.querySelector('button[aria-label="My location"]');
            const swap = where.querySelector('button[aria-label="Swap start and destination"]');
            const fields = [...where.querySelectorAll('button[aria-label^="From: "], button[aria-label^="To: "]')].map(r);
            return {locate: r(locate), swap: r(swap), fields};
        });
        check(Math.abs(boxes.swap.cx - boxes.locate.cx) <= 1, `the locate and swap buttons share a centre line (${boxes.locate.cx} vs ${boxes.swap.cx})`);
        check(Math.abs(boxes.swap.w - boxes.locate.w) <= 0.5 && Math.abs(boxes.swap.h - boxes.locate.h) <= 0.5,
            `the locate and swap buttons are the same size (${boxes.locate.w}x${boxes.locate.h} vs ${boxes.swap.w}x${boxes.swap.h})`);
        check(boxes.fields.length === 2 && Math.abs(boxes.fields[0].right - boxes.fields[1].right) <= 1,
            `From and To end at the same edge (${JSON.stringify(boxes.fields.map(f => f.right))})`);
        await shot('route');
    }
    await context.close();
}

// ---- Sun mode ----------------------------------------------------------------------------------------------------
// The resort to open: one that is really in the site's sun.bin (12-byte header, then the JSON directory).
const sunResort = (() => {
    if (!manifest.sun) return null;
    const buf = fs.readFileSync(path.join(site, manifest.sun));
    const dir = JSON.parse(buf.subarray(12, 12 + buf.readUInt32LE(8)).toString('utf8'));
    const kaprun = dir.resorts.find(r => /kaprun/i.test(r.name));
    if (!kaprun) throw new Error('sun.bin has no Kaprun resort: the offline steps save Kaprun, so the e2e site must have sun data there');
    return kaprun;
})();
const SUN_HASH = sunResort ? `#14/${sunResort.lat.toFixed(5)}/${sunResort.lon.toFixed(5)}/sun` : '';

/** A canned Open-Meteo answer: hourly local times from yesterday to five days ahead in the resort's zone, at a fixed cloud cover. */
function forecastStub(tz, cloudPct, tempC, snow = 0) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit'})
        .formatToParts(new Date()).map(x => [x.type, x.value]));
    const time = [];
    for (let d = -1; d <= 5; d++) {
        const ymd = new Date(Date.UTC(+p.year, +p.month - 1, +p.day + d)).toISOString().slice(0, 10);
        for (let h = 0; h < 24; h++) time.push(`${ymd}T${String(h).padStart(2, '0')}:00`);
    }
    const col = v => time.map(() => v);
    return {hourly: {time, temperature_2m: col(tempC), cloud_cover_low: col(cloudPct / 2), cloud_cover_mid: col(cloudPct / 2),
        cloud_cover_high: col(0), snowfall: col(snow), rain: col(0), showers: col(0), is_day: col(1)}};
}

/** forecast: 'clear' (10 % cloud), 'overcast' (90 %), 'snowfall' (90 % and fresh snow, a line of text more) or 'none' (the request fails). A fresh context, so no kept forecast is reused. */
async function openSun(browser, size, phone, forecast, at = null) {
    const {context, page, errors} = await freshContext(browser, size, phone);
    if (at) await page.clock.setFixedTime(at);
    // Only the failing forecast request may log a console error; anything else counts.
    page.on('console', msg => { if (msg.type() === 'error' && !(forecast === 'none' && /ERR_FAILED/i.test(msg.text()))) errors.push(msg.text()); });
    await context.route('https://api.open-meteo.com/**', route => forecast === 'none'
        ? route.abort()
        : route.fulfill({status: 200, contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'},
            body: JSON.stringify(forecastStub(sunResort.tz, forecast === 'clear' ? 10 : 90, -1, forecast === 'snowfall' ? 1 : 0))}));
    await page.goto(SITE + SUN_HASH);
    await page.reload();
    await mapReady(page);
    await page.getByTestId('sun-slider').waitFor({timeout: 20000});
    return {context, page, errors};
}

/** A resorts.json of one area made of the site's own sections, for a site built before there were pages. */
function resortStub() {
    const all = Object.entries(JSON.parse(fs.readFileSync(path.join(site, manifest.segstats), 'utf8')))
        .filter(([, s]) => s.run && !s.kind && !s.rough && s.up === undefined && s.avg !== null && s.max !== null
            && Math.abs(s.c[1] - KAPRUN[0]) < 0.03 && Math.abs(s.c[0] - KAPRUN[1]) < 0.03);
    const runs = new Map();
    for (const [id, s] of all) if (!runs.has(s.run)) runs.set(s.run, {name: s.run, signed: s.signed, len: Math.round(s.len), avg: Math.round(s.avg), max: Math.round(s.max),
        sections: 1, steeper: s.verdict === 'steeper' ? 1 : 0, rec: 2, at: id, c: s.c.slice(0, 2)});
    return {format: 1, resorts: [{id: 'smoke-kaprun', slug: 'kaprun', name: 'Kaprun', country: 'AT',
        box: [KAPRUN[1] - 0.05, KAPRUN[0] - 0.05, KAPRUN[1] + 0.05, KAPRUN[0] + 0.05], recordings: 3, last: 2027, marked: runs.size + 4, runs: [...runs.values()]}]};
}

const NAMELESS = {
    areas: {areas: [{id: 'smoke-place', name: null, unnamed: true, near: 'Vogel', lat: 46.26, lon: 13.84, elev: 900, country: 'SI', slug: 'terep-vogel', card: 'smoke'}]},
    card: {format: 1, id: 'smoke-place', box: [13.8, 46.24, 13.87, 46.28],
        runs: [{name: null, signed: 0, len: 900, drop: 150, avg: 17, max: 24, at: 'smoke-run', c: [13.84, 46.26]}]},
};

/** A name for an area that has none: typed, kept through the question to sign in, sent, and in the owner's list. */
async function suggestScenario(browser) {
    const context = await browser.newContext({viewport: {width: 375, height: 812}, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-US', serviceWorkers: 'block'});
    const log = [];
    await fakeDay(context, {log});
    const reply = (glob, json) => context.route(glob, route => route.fulfill({contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify(json)}));
    await reply('**/latest.json', {...manifest, areas: 'v/smoke/areas.json'});
    await reply('**/v/smoke/areas.json', NAMELESS.areas);
    await reply('**/cards/eu/smoke.json', NAMELESS.card);
    await context.route('https://api.open-meteo.com/**', route => route.abort()); // the card's weather
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    const open = async () => {
        await page.goto('about:blank');
        await page.goto(`${DAY_SITE}/?terep=terep-vogel`);
        await page.getByTestId('resort-estimated').waitFor({timeout: 20000});
    };

    step('suggest: the card asks for the name, and to sign in first');
    await open();
    check((await page.getByTestId('suggest-open').boundingBox()).height >= 44, 'the button is a 44 px target');
    await page.screenshot({path: path.join(out, 'suggest-button-phone.png')});
    await page.getByTestId('suggest-open').click();
    const field = page.getByTestId('suggest-form').getByRole('textbox');
    await field.fill('Vogel Kobla');
    const send = await page.getByRole('button', {name: 'Send', exact: true}).boundingBox(), foot = await page.getByRole('button', {name: 'Add a ski day', exact: true}).boundingBox();
    check(send.y + send.height <= foot.y, `Send is in sight above the footer (${send.y + send.height}, ${foot.y})`);
    await page.screenshot({path: path.join(out, 'suggest-form-phone.png')});
    await page.getByRole('button', {name: 'Send', exact: true}).click();
    await page.getByRole('dialog', {name: 'Sign in', exact: true}).waitFor({timeout: 5000});
    await page.goBack();
    check(await field.inputValue() === 'Vogel Kobla', 'the text is still there after the sign-in sheet');

    step('suggest: signed in, it is sent with the place');
    await page.evaluate(t => localStorage.setItem('skimap.day.token', t), DAY_TOKEN);
    await open();
    await page.getByTestId('suggest-open').click();
    await field.fill(' Vogel Kobla ');
    await page.getByRole('button', {name: 'Send', exact: true}).click();
    await page.getByTestId('suggest-done').waitFor({timeout: 5000});
    const sent = log.find(r => r.path === '/day/names');
    check(sent && JSON.stringify(JSON.parse(sent.body)) === JSON.stringify({area: 'smoke-place', lat: 46.26, lon: 13.84, near: 'Vogel, SI', name: 'Vogel Kobla'}), `the name and its place are sent (${sent?.body})`);

    step('suggest: the owner sees it in Reports, on the map, and approves it corrected');
    await page.goBack();
    await openAccount(page);
    await page.getByTestId('account-sheet').getByTestId('account-row-reports').click();
    const idea = page.getByTestId('name-idea').first();
    await idea.waitFor({timeout: 10000});
    await idea.scrollIntoViewIfNeeded();
    await page.screenshot({path: path.join(out, 'suggest-owner-phone.png')});
    check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'the list does not scroll the page sideways');
    await idea.getByRole('button', {name: 'Show on map'}).click();
    await page.waitForFunction(() => Math.abs(window.__map.getCenter().lat - 46.26) < 0.05 && !window.__map.isMoving(), null, {timeout: 15000});
    await page.waitForFunction(() => window.__map.areTilesLoaded() && window.__map.queryRenderedFeatures({layers: ['marker-circle']}).length > 0, null, {timeout: 15000}); // the pin
    await page.screenshot({path: path.join(out, 'suggest-owner-map-phone.png')});
    await page.goBack();
    await idea.waitFor({timeout: 5000});
    await idea.getByRole('textbox').fill('Vogel - Kobla');
    await idea.getByRole('button', {name: 'Approve'}).click();
    await page.getByTestId('name-approved').waitFor({timeout: 5000});
    const decided = log.find(r => r.path === '/day/admin/names');
    check(JSON.parse(decided.body).name === 'Vogel - Kobla' && JSON.parse(decided.body).action === 'approve', `the corrected name is approved (${decided.body})`);
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
    console.log('OK suggest');
}

/** The page of a ski area: by its address, a run's card over it and back, the line that offers it, and an unknown address. */
async function resortScenario(browser) {
    const stub = resortStub();
    check(stub.resorts[0].runs.length >= 3, 'the site has measured runs with names');
    const context = await browser.newContext({viewport: {width: 375, height: 812}, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'en-US', serviceWorkers: 'block'});
    await context.route('**/latest.json', route => route.fulfill({contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'},
        body: JSON.stringify({...manifest, resorts: 'v/smoke/resorts.json', areas: 'v/smoke/areas.json'})}));
    await context.route('**/v/smoke/resorts.json', route => route.fulfill({contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify(stub)}));
    // an area without a name that nobody recorded: a row in areas.json and a card
    const reply = (glob, json) => context.route(glob, route => route.fulfill({contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify(json)}));
    await reply('**/v/smoke/areas.json', NAMELESS.areas);
    await reply('**/cards/eu/smoke.json', NAMELESS.card);
    await reply('https://api.open-meteo.com/**', forecastStub('Europe/Vienna', 10, -4, 0.5));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    const sheet = page.getByTestId('resort-sheet'), chip = page.getByTestId('resort-chip'), signs = page.getByTestId('sign'), board = page.getByTestId('board-slopes').getByRole('button').first();

    step('resort: its address opens the page over the area');
    await page.goto(`${SITE}/?terep=kaprun`);
    await sheet.waitFor({timeout: 20000});
    check(await signs.count() === 0 && (await board.boundingBox()).height >= 44, 'the slopes are closed, in a tile that is easy to hit');
    check(new RegExp(`^Slopes\\s+${stub.resorts[0].runs.length}$`).test(await board.innerText()), `it counts every measured run (${await board.innerText()})`);
    check(!page.url().includes('terep'), 'the address is clean again');
    const weather = page.getByTestId('resort-weather');
    await weather.waitFor({timeout: 10000});
    check(/Temperature at noon[\s\S]*−4°[\s\S]*New snow[\s\S]*12 cm/.test(await weather.innerText()) && await weather.getByTestId('weather-day').count() === 5, `five days of weather (${await weather.innerText()})`);
    check(await weather.evaluate(e => [...e.querySelectorAll('[data-testid=weather-day] > span')].every(x => x.getBoundingClientRect().width <= e.clientWidth / 5)), 'every day fits its column');
    await mapReady(page);
    await page.waitForTimeout(3500); // the flight
    const c = await page.evaluate(() => window.__map.getBounds().toArray().flat());
    check(c[0] < KAPRUN[1] && c[2] > KAPRUN[1] && c[1] < KAPRUN[0] && c[3] > KAPRUN[0], 'the map shows the area');
    await page.screenshot({path: path.join(out, 'resort-phone.png')});

    step('resort: a sign leads to the card of its slope, Back returns to it, and the next time the tile is closed');
    await board.click();
    const size = await signs.first().boundingBox();
    check(size.height >= 44 && size.width >= 44, `a sign is a 44 px target (${size.width} x ${size.height})`);
    await signs.first().click();
    const about = page.getByTestId('sign-about');
    check(/average ≈?\d+%/.test(await about.innerText()), `it says how steep the slope is (${await about.innerText()})`);
    await page.screenshot({path: path.join(out, 'resort-signs-phone.png')});
    await about.getByRole('button', {name: 'Show on the map'}).click();
    await page.getByTestId('segment-sheet').waitFor({timeout: 10000});
    await page.goBack();
    await about.waitFor({timeout: 5000});
    await page.goBack();
    await chip.click();
    await sheet.waitFor({timeout: 5000});
    check(await signs.count() === 0, 'the page opens with the tile closed again');

    step('resort: the line offers the page until the map leaves the area');
    await page.goBack();
    await chip.waitFor({timeout: 5000});
    check(/^Kaprun\s+\d+ measured runs$/.test(await chip.innerText()), `the line names the area (${await chip.innerText()})`);
    await chip.click();
    await sheet.waitFor({timeout: 5000});
    await page.goBack();
    await chip.waitFor({timeout: 5000});
    await page.evaluate(() => window.__map.jumpTo({center: [14.9, 47.7], zoom: 12}));
    await chip.waitFor({state: 'detached', timeout: 5000});

    step('resort: zooming in brings the line by itself, and it goes with the zoom');
    const go = (zoom, dLon = 0) => page.evaluate(([c, z]) => window.__map.jumpTo({center: c, zoom: z}), [[stub.resorts[0].runs[0].c[0] + dLon, stub.resorts[0].runs[0].c[1]], zoom]);
    await go(8);
    await page.waitForTimeout(800);
    check(await chip.count() === 0, 'no line over a whole region');
    await go(13);
    await chip.waitFor({timeout: 5000});
    const line = await page.getByTestId('status-line').boundingBox(), x = page.getByTestId('resort-chip-close');
    const xBox = await x.boundingBox();
    check(line.height <= 60 && xBox.width >= 44 && xBox.height >= 44, `a low line with a 44 px X (${line.height}, ${xBox.width} x ${xBox.height})`);
    await page.screenshot({path: path.join(out, 'resort-zoomed-phone.png')});
    await go(9);
    await chip.waitFor({state: 'detached', timeout: 5000});

    step('resort: it stays away while a window is open, and comes back after');
    await page.getByRole('button', {name: 'More', exact: true}).click();
    await go(13);
    await page.waitForTimeout(800);
    check(await chip.count() === 0, 'no line under an open window');
    await page.goBack();
    await chip.waitFor({timeout: 5000});

    step('resort: closed, the line does not come again');
    await x.click();
    await chip.waitFor({state: 'detached', timeout: 5000});
    await go(9);
    await page.waitForTimeout(600);
    await go(13);
    await page.waitForTimeout(800);
    check(await chip.count() === 0, 'the closed line stays away');

    step('resort: the short address of its own opens the same page');
    for (const own of ['/t/kaprun', '/t/Kaprun/?fbclid=x', '/t/kaprun/en']) {
        await page.goto('about:blank');
        await page.goto(SITE + own);
        await sheet.waitFor({timeout: 20000});
        const now = new URL(page.url());
        check(now.pathname === '/' && !now.search.includes('terep'), `the address is the app's again (${page.url()})`);
    }
    step('resort: the page of an area that says where it is starts the map there, before the list of areas is here');
    const area = JSON.stringify({box: stub.resorts[0].box}).replaceAll('"', '&quot;');
    let release;
    const held = new Promise(r => { release = r; });
    const holdList = async route => { await held; await route.fallback(); };
    await context.route('**/v/smoke/resorts.json', holdList);
    await context.route('**/t/kaprun/', async route => { // as tools/area_pages.py writes it
        const index = await route.fetch({url: `${SITE}/`});
        await route.fulfill({response: index, body: (await index.text()).replace('</title>', `</title><meta name="skimap:area" content="${area}" />`)});
    });
    const view = () => page.evaluate(() => ({zoom: window.__map.getZoom(), at: window.__map.getCenter().toArray()}));
    await page.goto('about:blank');
    await page.goto(`${SITE}/t/kaprun/`);
    await page.waitForFunction(() => window.__map, null, {timeout: 20000});
    const start = await view();
    check(start.zoom > 9 && await sheet.count() === 0, `the map starts at the area (zoom ${start.zoom})`);
    release();
    await sheet.waitFor({timeout: 20000});
    await page.waitForFunction(() => !window.__map.isMoving());
    const end = await view();
    check(Math.abs(end.zoom - start.zoom) < 0.01 && Math.hypot(end.at[0] - start.at[0], end.at[1] - start.at[1]) < 0.0005, `and stays there when the card opens (${JSON.stringify([start, end])})`);
    await context.unroute('**/v/smoke/resorts.json', holdList);

    step('resort: Share gives the short address');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.evaluate(() => { Object.defineProperty(navigator, 'share', {value: undefined, configurable: true}); });
    await page.getByRole('button', {name: 'Share', exact: true}).click();
    await page.waitForFunction(async () => (await navigator.clipboard.readText()).includes('/t/kaprun'), null, {timeout: 5000});

    step('resort: an area nobody recorded has a page of estimates, called after its town');
    await page.goto('about:blank');
    await page.goto(`${SITE}/?terep=terep-vogel`);
    await page.getByTestId('resort-estimated').waitFor({timeout: 20000});
    await page.getByText('Ski area near Vogel', {exact: true}).waitFor({timeout: 5000});
    check(/Estimated steepness of 1 run/.test(await sheet.innerText()), `it says so (${await sheet.innerText()})`);
    await weather.getByText('at 900 m above').waitFor({timeout: 5000});
    await page.screenshot({path: path.join(out, 'resort-estimated-phone.png')});
    await board.click();
    await signs.first().click();
    check(/average ≈17%[\s\S]*Estimated from/.test(await page.getByTestId('sign-about').innerText()), 'the numbers are estimates');
    await page.getByRole('button', {name: 'Show on the map'}).click();
    await page.getByText('≈150 m').waitFor({timeout: 10000}); // the card of an estimated run

    step('resort: an address without a page says so');
    await page.goto('about:blank');
    await page.goto(`${SITE}/?terep=nowhere`);
    await page.getByRole('button', {name: 'There is no page for this ski area yet'}).waitFor({timeout: 20000});
    check(await sheet.count() === 0, 'no empty page opens');
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
    console.log('OK resort');
}

/** The map inside another site: the code copied from a ski area's card, on a page with another address. */
async function embedScenario(browser) {
    const errors = [];
    const phone = async () => {
        const context = await browser.newContext({viewport: {width: 375, height: 667}, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-US', serviceWorkers: 'block'});
        const reply = (glob, json) => context.route(glob, route => route.fulfill({contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify(json)}));
        await reply('**/latest.json', {...manifest, resorts: 'v/smoke/resorts.json', areas: 'v/smoke/areas.json'});
        await reply('**/v/smoke/resorts.json', resortStub());
        await reply('**/v/smoke/areas.json', NAMELESS.areas);
        await reply('**/cards/eu/smoke.json', NAMELESS.card);
        await context.route('https://api.open-meteo.com/**', route => route.abort()); // the card's weather
        const page = await context.newPage();
        page.on('pageerror', e => errors.push(String(e)));
        return {context, page};
    };
    let {context, page} = await phone();
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {origin: SITE});

    step('embed: the card of an area gives the code, with a preview');
    await page.goto(`${SITE}/?terep=kaprun`);
    await page.getByTestId('resort-sheet').waitFor({timeout: 20000});
    const open = page.getByRole('button', {name: 'Embed on a website'});
    check((await open.boundingBox()).height >= 44, 'the button is a 44 px target');
    await open.click();
    const sheet = page.getByTestId('embed-sheet');
    await sheet.getByRole('radio', {name: 'Magyar'}).click();
    check(/&amp;lang=hu"/.test(await sheet.getByRole('textbox').inputValue()), 'the language is in the code');
    await sheet.getByRole('radio', {name: 'English'}).click();
    await sheet.getByRole('radio', {name: '400 px'}).click();
    await sheet.getByRole('button', {name: 'Copy the code'}).click();
    await sheet.getByText('Code copied').waitFor({timeout: 5000});
    const code = await page.evaluate(() => navigator.clipboard.readText());
    check(/^<iframe [^>]*><\/iframe>$/.test(code) && code.includes('embed/?terep=kaprun&amp;lang=en') && code.includes('height="400"'), `one iframe (${code})`);
    await page.screenshot({path: path.join(out, 'embed-code-phone.png')});
    await sheet.locator('iframe').scrollIntoViewIfNeeded();
    await sheet.frameLocator('iframe').getByTestId('embed-link').waitFor({timeout: 20000});
    await page.goBack();
    await page.getByTestId('resort-sheet').waitFor({timeout: 5000});

    // Another site, as the browser sees it (127.0.0.1 is not localhost), and a visitor who never opened ours.
    await context.close();
    ({context, page} = await phone());
    let body = '';
    const host = http.createServer((_req, res) => res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(
        `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px/1.5 Georgia,serif"><h1 style="margin:12px">Winter in Kaprun</h1>${body}<p style="margin:12px;height:1500px">Lift passes and prices</p>`));
    await new Promise(resolve => host.listen(HOST_PORT, '127.0.0.1', resolve));
    const visit = async code => {
        body = code;
        await page.goto(`http://127.0.0.1:${HOST_PORT}/`);
        const frame = await (await page.waitForSelector('iframe')).contentFrame();
        await frame.getByTestId('embed-link').waitFor({timeout: 20000});
        await mapReady(frame);
        return {frame, top: (await page.locator('iframe').boundingBox()).y};
    };
    const middle = frame => frame.evaluate(() => window.__map.getCenter().toArray());
    try {
        step('embed: another site shows the map at the area, and nothing else of the app');
        const {frame, top} = await visit(code);
        const b = await frame.evaluate(() => window.__map.getBounds().toArray().flat());
        check(b[0] < KAPRUN[1] && b[2] > KAPRUN[1] && b[1] < KAPRUN[0] && b[3] > KAPRUN[0], 'the map shows the area');
        check(await trackCount(frame) > 0, 'the slopes are drawn');
        for (const id of ['top-bar', 'legend', 'resort-sheet']) check(await frame.getByTestId(id).count() === 0, `no ${id}`);
        const link = frame.getByTestId('embed-link');
        check(await link.getAttribute('target') === '_blank' && await link.getAttribute('href') === `${SITE}/t/kaprun`, 'the link opens the area on the site');
        check(/^Kaprun\s+Open on siterkep\.hu/.test(await link.innerText()), `the link says where it goes (${await link.innerText()})`);
        for (const target of [link, frame.getByRole('button', {name: 'Zoom in'}), frame.getByRole('button', {name: 'Zoom out'})]) {
            const s = await target.boundingBox();
            check(s.width >= 44 && s.height >= 44, `a 44 px target (${s.width} x ${s.height})`);
        }
        await page.screenshot({path: path.join(out, 'embed-host-phone.png')});

        step('embed: one finger scrolls the page around the map, two move the map');
        const before = await middle(frame);
        await touchDrag(page, 180, top + 260, -200, 300);
        await page.waitForTimeout(400);
        check(await page.evaluate(() => window.scrollY) > 100, 'the page scrolled');
        check(String(await middle(frame)) === String(before), 'the map stayed');
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(300);
        const zoom = () => frame.evaluate(() => window.__map.getZoom());
        const far = await zoom();
        await pinch(page, 187, top + 200, 60, 200);
        check(await zoom() > far + 0.5, 'two fingers zoom the map');

        step('embed: a tapped slope shows its steepness, without a word about its sign');
        const entries = await page.evaluate(() => window.history.length);
        if (segTarget) {
            await frame.evaluate(c => window.__map.jumpTo({center: c, zoom: 15}), segTarget.c.slice(0, 2));
            await mapReady(frame);
            const spot = await segmentSpot(frame, segTarget);
            check(spot, 'the slope is on the screen');
            await page.touchscreen.tap(spot.x, spot.y + top);
            const card = frame.getByTestId('embed-card');
            await card.getByTestId('seg-scale').waitFor({timeout: 10000}).catch(async () => { throw new Error(`the card shows numbers (${await card.innerText()})`); });
            check(!/steeper|marked/i.test(await card.innerText()), `no comparison (${await card.innerText()})`);
            await page.waitForTimeout(500);
            await page.screenshot({path: path.join(out, 'embed-card-phone.png')});
            await frame.getByRole('button', {name: 'Close'}).click();
            await card.waitFor({state: 'detached', timeout: 5000});
        }
        check(await page.evaluate(() => window.history.length) === entries, 'the back button of the other site is left alone');

        step('embed: nothing is kept on the visitor\'s device');
        const kept = await frame.evaluate(async () => [...Object.keys(localStorage), ...Object.keys(sessionStorage), ...(await indexedDB.databases()).map(d => d.name), ...await caches.keys(), document.cookie].filter(k => k && k !== 'skimap.welcomed')); // that one is this test's own
        check(kept.length === 0, `nothing kept (${kept})`);

        step('embed: an area nobody recorded says that it is an estimate, in the language of the code');
        const other = await visit(code.replace('terep=kaprun', 'terep=terep-vogel').replace('lang=en', 'lang=hu'));
        check(/Vogel[\s\S]*Becslés/.test(await other.frame.getByTestId('embed-link').innerText()), 'it is called an estimate, in Hungarian');
        step('embed: an address that names no area still shows a map');
        const lost = await visit(code.replace('terep=kaprun', 'terep=nowhere'));
        check(await lost.frame.getByTestId('embed-link').getAttribute('href') === `${SITE}/`, 'its link goes to the site');

        step('embed: on a laptop the wheel scrolls the page, and with Ctrl it zooms the map');
        await page.setViewportSize({width: 1280, height: 800});
        const wide = await visit(code.replace('height="400"', 'height="600"'));
        const start = await wide.frame.evaluate(() => window.__map.getZoom());
        await page.mouse.move(640, wide.top + 300);
        await page.mouse.wheel(0, 200);
        await page.waitForTimeout(500);
        check(await page.evaluate(() => window.scrollY) > 100, 'the page scrolled');
        check(await wide.frame.evaluate(() => window.__map.getZoom()) === start, 'the map stayed');
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(1500); // the hint fades
        await page.screenshot({path: path.join(out, 'embed-host-desktop.png')});
    } finally {
        host.close();
        host.closeAllConnections();
    }
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
    console.log('OK embed');
}

/** The planner's switch for sunny slopes: from a link, by hand, remembered, and off without a word about the sun. */
async function sunnyScenario(browser) {
    const pair = routePair();
    check(pair, 'routes.json has a route pair');
    const context = await browser.newContext({viewport: {width: 375, height: 812}, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'en-US'});
    await context.route('https://api.open-meteo.com/**', route => route.fulfill({status: 200, contentType: 'application/json',
        headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify(forecastStub('Europe/Vienna', 10, -1))}));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    const query = `?from=${pair.from.join(',')}&to=${pair.to.join(',')}&mode=fastest`;
    const sheet = page.getByRole('dialog', {name: 'Plan a route'});
    const sw = sheet.getByRole('switch', {name: 'Prefer sunny slopes'});
    const line = sheet.getByTestId('route-sun');

    step('sunny: a shared link turns it on');
    await page.goto(`${SITE}/${query}&sun=1`);
    await planned(sheet, 30000);
    await pullUpRoute(page);
    check(await sw.getAttribute('aria-checked') === 'true', 'the switch is on for a link with sun=1');
    await line.filter({hasText: /≈\d+% in the sun.* · estimate$/}).waitFor({timeout: 15000});
    const box = await sw.boundingBox();
    check(box.height >= 44 && box.x + box.width <= 375, `the switch is a 44 px target inside the screen (${box.height})`);
    await page.screenshot({path: path.join(out, 'sunny-phone.png')});

    step('sunny: off says nothing about the sun');
    await sw.click();
    await line.waitFor({state: 'detached', timeout: 5000});
    check(await sheet.getByText(ROUTE_SUMMARY).count() === 1, 'the plain route shows');

    step('sunny: the choice stays, but a link shows the route as it was sent');
    await sw.click();
    await line.waitFor({timeout: 15000});
    check(await page.evaluate(() => localStorage.getItem('skimap.sunny')) === '1', 'the choice is kept on the phone');
    await page.goto('about:blank');
    await page.goto(`${SITE}/${query}`);
    await planned(sheet, 30000);
    await pullUpRoute(page);
    check(await sw.getAttribute('aria-checked') === 'false', 'a link without sun=1 shows the plain route');
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
    console.log('OK sunny');
}

/** Two places above Kaprun with several ways between them, a stop on another way than the first, and a slope of the first. */
const WAYS = {from: [47.19118, 12.67754], to: [47.20855, 12.68828], stop: [47.20613, 12.68094], avoid: [47.20553, 12.68291]};

const WAYS_VIEWS = [['phone', {width: 375, height: 812}, true], ['desktop', {width: 1280, height: 800}, false]];

/** Several ways to choose from, a stop, a place to avoid, their list, the slope card's buttons, a link, and following through a stop. */
async function waysScenario(browser, name, size, phone) {
    const metres = (a, b) => Math.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * 111195 * Math.cos(47.2 * Math.PI / 180));
    const context = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'en-US',
        geolocation: {latitude: WAYS.from[0], longitude: WAYS.from[1], accuracy: 10}, permissions: ['geolocation']});
    const page = await context.newPage();
    await page.clock.install();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    const sheet = page.getByRole('dialog', {name: 'Plan a route'});
    const query = `?from=${WAYS.from}&to=${WAYS.to}&mode=fastest`;
    const boxes = page.getByTestId('ways').getByRole('radio');
    const button = text => (phone ? page.getByTestId('route-card') : sheet).getByRole('button', {name: text, exact: true});
    /** What a source of the map holds: [lat, lon] points and properties. */
    const holds = id => page.evaluate(async id => {
        const src = window.__map.getSource(id), data = src ? await src.getData() : {features: []};
        return (data.features ?? [data]).map(f => ({...f.properties, pts: f.geometry.coordinates.flat(Infinity).reduce((all, v, i) => i % 2 ? [...all.slice(0, -1), [v, all.at(-1)]] : [...all, v], [])}));
    }, id);
    const far = async at => Math.min(...(await holds('route')).flatMap(f => f.pts).map(p => metres(p, at)));
    const settled = what => page.waitForFunction(() => document.querySelectorAll('[data-testid=ways] [role=radio]').length > 1, null, {timeout: 20000})
        .catch(() => check(false, `${what}: there is more than one way`));
    const tapAt = async at => {
        const p = await page.evaluate(([la, lo]) => {
            const m = window.__map;
            m.jumpTo({center: [lo, la], zoom: 15.5});
            if (window.innerWidth >= 640) m.panBy([-260, 200], {duration: 0}); // the middle lies under a laptop's legend
            const p = m.project([lo, la]);
            return {x: p.x, y: p.y};
        }, at);
        await idle(page);
        await tap(page, phone, p.x, p.y);
    };

    step(`ways ${name}: to choose from`);
    await page.goto(`${SITE}/${query}`);
    await planned(sheet, 30000);
    await settled('a plain route');
    await idle(page);
    const drawn = async () => JSON.stringify((await holds('route')).map(f => f.pts));
    const first = await drawn();
    for (const box of await boxes.all()) {
        const b = await box.boundingBox();
        check(b.height >= 44 && b.width >= 44 && b.x >= 0 && b.x + b.width <= size.width, `a way's box is a large target on the screen (${JSON.stringify(b)})`);
    }
    await page.screenshot({path: path.join(out, `ways-${name}.png`)});
    await boxes.nth(1).click();
    check(await boxes.nth(1).getAttribute('aria-checked') === 'true', 'a tap on a box chooses that way');
    const second = await drawn();
    check(second !== first, 'and draws it');
    await page.getByTestId('way-mark').first().click();
    check(await boxes.nth(0).getAttribute('aria-checked') === 'true' && await drawn() === first, 'a tap on the minutes on the map chooses that way');
    await idle(page);
    const grey = await page.evaluate(() => {
        const m = window.__map, {width, height} = m.getCanvas().getBoundingClientRect();
        for (let y = 60; y < height - 60; y += 6) for (let x = 20; x < width - 20; x += 6) {
            if (document.elementFromPoint(x, y) !== m.getCanvas()) continue;
            const hit = m.queryRenderedFeatures([x, y], {layers: ['route-other-hit']})[0];
            if (hit) return {x, y};
        }
        return null;
    });
    check(grey, 'a grey line is in the open part of the map');
    await tap(page, phone, grey.x, grey.y);
    await page.waitForFunction(() => document.querySelector('[data-testid=ways] [role=radio]').getAttribute('aria-checked') === 'false', null, {timeout: 5000})
        .catch(() => check(false, 'a tap on a grey line chooses that way'));

    step(`ways ${name}: a stop by a tap`);
    await button('Stop').click();
    await page.getByText('Stop: Tap the map').waitFor();
    check(await page.getByTestId('way-mark').count() === 0, 'the other ways are out of the way while a place is chosen');
    await tapAt(WAYS.stop);
    await planned(sheet);
    await page.waitForFunction(async () => (await window.__map.getSource('pins').getData()).features.some(f => f.properties.label === '1'), null, {timeout: 5000})
        .catch(() => check(false, 'the stop has its number on the map'));
    // The number is on the map before the way is planned again.
    for (let i = 0; i < 20 && await far(WAYS.stop) >= 30; i++) await page.waitForTimeout(100);
    check(await far(WAYS.stop) < 30, 'the way leads through the stop');

    step(`ways ${name}: a place to avoid`);
    await button('Avoid').click();
    await page.getByText('Tap a slope or a lift').waitFor();
    await tapAt([47.2, 12.75]);
    await page.getByText('No slope or lift here').first().waitFor({timeout: 5000});
    check(await page.getByText('Tap a slope or a lift').count() > 0, 'a tap on nothing says so and waits for another');
    await tapAt(WAYS.avoid);
    await sheet.waitFor();
    await page.waitForFunction(async () => (await window.__map.getSource('route-avoid').getData()).geometry.coordinates.length > 0, null, {timeout: 5000})
        .catch(() => check(false, 'the avoided slope is marked'));
    check(await far(WAYS.avoid) > 20 && await far(WAYS.stop) < 30, 'the way keeps off the avoided slope and still leads through the stop');
    await page.screenshot({path: path.join(out, `ways-${name}-places.png`)});

    step(`ways ${name}: the list`);
    const list = page.getByTestId('route-places');
    if (phone) await button('Avoided: 1').click();
    await list.waitFor();
    check(await list.getByRole('listitem').count() === 2, 'the list has the stop and the avoided place');
    if (phone) {
        await page.goBack();
        await list.waitFor({state: 'detached', timeout: 5000});
        await sheet.waitFor({timeout: 5000});
        await button('Avoided: 1').click();
    }
    await list.getByRole('button', {name: /^Remove/}).last().click();
    check(await list.getByRole('listitem').count() === 1, 'the avoided place is off the list');

    step(`ways ${name}: a break at the stop`);
    await list.getByRole('button', {name: /^Break at/}).click();
    const lengths = list.getByRole('group').getByRole('button');
    check(await lengths.count() === 6, 'there are five breaks and none to choose from');
    await page.waitForFunction(() => !document.querySelector('[data-folding]'));
    for (const b of await lengths.all()) {
        const box = await b.boundingBox();
        check(box.height >= 44 && box.width >= 44 && box.x >= 0 && box.x + box.width <= size.width, `a break is a large target on the screen (${JSON.stringify(box)})`);
    }
    await page.screenshot({path: path.join(out, `ways-${name}-break-choose.png`)});
    await lengths.filter({hasText: '45 min'}).click();
    const [there, on] = await list.getByText(/^\d\d:\d\d–\d\d:\d\d$/).innerText().then(x => x.split('–').map(t => t.split(':').reduce((h, m) => h * 60 + Number(m), 0)));
    check((on - there + 1440) % 1440 === 45, 'the list says from when to when');
    await page.screenshot({path: path.join(out, `ways-${name}-break-list.png`)});
    if (phone) await page.goBack();
    await sheet.waitFor({timeout: 5000});
    await sheet.getByText('45 min of it break').first().waitFor({timeout: 5000});
    await page.screenshot({path: path.join(out, `ways-${name}-break.png`)});

    if (segTarget) {
        step(`ways ${name}: from a slope card`);
        await putRouteAway(page);
        await page.getByTestId('route-bar-clear').waitFor({timeout: 5000});
        await page.evaluate(([lon, lat]) => window.__map.jumpTo({center: [lon, lat], zoom: 16}), segTarget.c);
        await idle(page);
        const spot = await segmentSpot(page, segTarget);
        await tap(page, phone, spot.x, spot.y);
        await page.getByRole('button', {name: 'Avoid this'}).click({timeout: 15000});
        await sheet.waitFor({timeout: 5000});
        await page.waitForFunction(async () => (await window.__map.getSource('pins').getData()).features.some(f => f.properties.kind === 'avoid'), null, {timeout: 5000})
            .catch(() => check(false, 'the slope of the card is avoided'));
    }

    step(`ways ${name}: a link carries them`);
    await page.goto('about:blank');
    // A break on the phone, none on the laptop: both are followed below.
    await page.goto(`${SITE}/${query}&via=${WAYS.stop}&avoid=${WAYS.avoid},s${phone ? '&break=45' : ''}`);
    await planned(sheet, 30000);
    await idle(page);
    check(await far(WAYS.stop) < 30 && await far(WAYS.avoid) > 20, 'the way of the link goes through the stop and keeps off the slope');
    if (phone) await sheet.getByText('45 min of it break').first().waitFor({timeout: 5000});

    step(`ways ${name}: following through the stop`);
    const labels = async () => (await holds('pins')).map(p => p.label).filter(l => /^\d$/.test(l ?? ''));
    await page.getByTestId('go').first().click();
    const bar = page.getByTestId('follow-bar');
    await bar.waitFor({timeout: 10000});
    await page.waitForTimeout(800);
    check((await labels()).join() === '1' && await far(WAYS.stop) < 30, 'the way from here still leads through the stop');
    const line = (await holds('route')).flatMap(f => f.pts), at = line.reduce((best, p, i) => metres(p, WAYS.stop) < metres(line[best], WAYS.stop) ? i : best, 0);
    const go = async ([latitude, longitude]) => { await context.setGeolocation({latitude, longitude, accuracy: 10}); await page.waitForTimeout(300); };
    for (let i = 0; i <= at + 1; i += Math.max(1, Math.floor(at / 8))) await go(line[i]);
    await go(line[at]);
    await go(line[Math.min(line.length - 1, at + 2)]);
    const beside = line[Math.min(line.length - 1, at + 3)];
    const off = [beside[0], beside[1] + 90 / (111195 * Math.cos(47.2 * Math.PI / 180))];
    for (let i = 0; i < 8; i++) { await go(off); await page.clock.runFor(3000); }
    await page.waitForFunction(async () => !(await window.__map.getSource('pins').getData()).features.some(f => f.properties.label === '1'), null, {timeout: 5000})
        .catch(() => check(false, 'a new way after the stop does not go back to it'));
    check(await far(WAYS.avoid) > 20, 'and still keeps off the avoided slope');
    if (phone) {
        const text = async () => (await bar.innerText()).replace(/\s+/g, ' ');
        check(/^Break 4\d min until \d\d:\d\d · then:/.test(await text()), `90 m beside the slope the break goes on (${await text()})`);
        await page.screenshot({path: path.join(out, `ways-${name}-break-follow.png`)});
        await bar.getByRole('button').first().click();
        await button('Stops: 1').click();
        await list.getByText(/^break until \d\d:\d\d$/).waitFor({timeout: 5000});
        await page.goBack();
        await list.waitFor({state: 'detached', timeout: 5000});
        await putRouteAway(page);
        await bar.waitFor({timeout: 5000});
        for (let i = 0; i < 8; i++) { await go([off[0] + 0.004, off[1]]); await page.clock.runFor(3000); }
        check(!/^Break/.test(await text()), `going on early ends the break (${await text()})`);
    }
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
    console.log(`OK ways ${name}`);
}

/** The map has drawn what it has (a repaint, then idle), so screenshots and feature queries are settled. */
const idle = page => page.evaluate(() => new Promise(r => {
    const m = window.__map;
    const t = setTimeout(() => r(false), 8000);
    m.once('idle', () => { clearTimeout(t); r(true); });
    m.triggerRepaint();
}));

/** A step's light as one of the four states: 0 sun, 1 dim, 2 flat, 3 shade. Runs in the page. */
const lightCode = 'window.__light = st => st?.lit >= 0.5 ? Math.round(st.tone) : 3';

/** The light states drawn now, as {state: count}. */
const sunStates = async page => {
    await page.waitForTimeout(300);
    await idle(page);
    await page.evaluate(lightCode);
    return page.evaluate(() => {
        const ids = new Set(window.__map.querySourceFeatures('sun-light').map(f => f.id)); // one can appear in several tiles
        const out = {};
        for (const id of ids) {
            const s = window.__light(window.__map.getFeatureState({source: 'sun-light', id}));
            out[s] = (out[s] ?? 0) + 1;
        }
        return out;
    });
};
const sunLabel = page => page.getByTestId('sun-panel').locator('label').innerText();

/** Moves the slider to 12:00: Home, then 24 steps of 10 minutes. */
async function sunNoon(page) {
    await page.getByTestId('sun-slider').focus();
    await page.keyboard.press('Home');
    for (let i = 0; i < 24; i++) await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('[data-testid="sun-panel"] label')?.textContent?.trim() === '12:00', null, {timeout: 5000});
}

/** Drags the slider with a finger, a pixel at a time: the time and the light must follow every one of them. */
async function dragSun(page) {
    const box = await page.getByTestId('sun-slider').boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: x === null ? [] : [{x, y: box.y + box.height / 2}]});
    const value = () => page.getByTestId('sun-slider').evaluate(el => Number(el.value));
    const from = box.x + box.width / 2;
    await touch('touchStart', from);
    const values = [await value()];
    for (let i = 1; i <= 12; i++) { await touch('touchMove', from + i); values.push(await value()); }
    await touch('touchEnd', null);
    const steps = values.slice(1).map((v, i) => v - values[i]);
    check(steps.every(d => d > 0 && d < 5), `the time follows the finger from its first pixel, without jumps (got ${JSON.stringify(values)})`);
}

/** Taps a run (one in light state `want`, if given; with `slope` in the middle of a slope section) in the free middle of the screen, clear of the panel and controls, and waits for its card. */
async function tapSunRun(page, phone, want, slope = false) {
    await page.evaluate(lightCode);
    const spot = await page.evaluate(({want, slope}) => {
        const m = window.__map;
        const {width, height} = m.getCanvas().getBoundingClientRect();
        const panel = document.querySelector('[data-testid="sun-panel"]')?.getBoundingClientRect();
        const sideways = height < 480; // the panel takes the right half, from top to bottom
        const limit = sideways ? height - 100 : Math.min(height * 0.6, panel ? panel.top - 20 : height);
        const right = sideways && panel ? panel.left - 20 : width - 40;
        for (const f of m.queryRenderedFeatures({layers: ['sun-pieces']})) {
            if (want !== undefined && window.__light(f.state) !== want) continue;
            for (const xy of f.geometry.coordinates) {
                const q = m.project(xy);
                if (q.x > 40 && q.x < right && q.y > (sideways ? 80 : 130) && q.y < limit
                    && m.queryRenderedFeatures([q.x, q.y], {layers: ['sun-hit']}).length
                    && (!slope || new Set(m.queryRenderedFeatures([[q.x - 12, q.y - 12], [q.x + 12, q.y + 12]], {layers: ['eu-covered-hit']}).map(f => f.properties.seg)).size === 1)) return {x: q.x, y: q.y};
            }
        }
        return null;
    }, {want, slope});
    check(spot, 'a sun run is on screen in the free part of the map');
    await tap(page, phone, spot.x, spot.y);
    await page.getByTestId('sun-card').waitFor({timeout: 10000});
    return spot;
}

/** The slider panel with the longest weather line (flat light) at one more phone width. */
async function sunPanelWidth(browser, size) {
    step(`sun panel at ${size.width} px`);
    const {context, page, errors} = await openSun(browser, size, true, 'overcast');
    await sunNoon(page);
    const clip = await page.getByTestId('sun-weather').locator('span').evaluate(el => ({sh: el.scrollHeight, ch: el.clientHeight}));
    check(clip.sh <= clip.ch + 1, `the weather line is not clipped at ${size.width} px (scrollHeight ${clip.sh}, clientHeight ${clip.ch})`);
    const h = Math.round((await page.getByTestId('sun-panel').boundingBox()).height);
    console.log(`  sun panel height ${h} px at ${size.width} px`);
    check(h <= 215, `the slider panel is at most 215 px high at ${size.width} px (got ${h})`);
    await page.screenshot({path: path.join(out, `sun-${size.width}-panel.png`)});
    check(errors.length === 0, `no console errors (${errors.join(' | ')})`);
    await context.close();
}

/** Phones without and with a home indicator, a narrow tablet window, where the panel stands above the layer switch, and phones held sideways, where the card stands beside the panel. */
const SUN_CARD_VIEWS = [[{width: 375, height: 812}, 0], [{width: 440, height: 956}, 34], [{width: 740, height: 900}, 21], [{width: 812, height: 375}, 21], [{width: 667, height: 375}, 0]];

/** The slope's card must not lie over the time panel, also where the phone keeps room for its home indicator (`inset` px). */
async function sunCardClear(browser, size, inset) {
    const where = `${size.width}x${size.height} with ${inset} px below`;
    step(`sun card clear of the panel at ${where}`);
    for (const [forecast, lines] of [['clear', 1], ['snowfall', 2]]) {
        const {context, page, errors} = await openSun(browser, size, true, forecast);
        await (await context.newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', {insets: {bottom: inset}});
        await sunNoon(page);
        await sunStates(page);
        await tapSunRun(page, true);
        await page.waitForTimeout(400); // the sheet's slide
        const got = await page.evaluate(() => {
            const box = el => el.getBoundingClientRect();
            const text = document.querySelector('[data-testid=sun-weather] span'), card = box(document.querySelector('[data-testid=sun-card]').closest('section'));
            return {lines: Math.round(box(text).height / parseFloat(getComputedStyle(text).lineHeight)), top: Math.round(card.top), bottom: card.bottom, left: card.left, right: card.right,
                panel: box(document.querySelector('[data-testid=sun-panel]')).toJSON()};
        });
        console.log(`  ${where}, ${forecast}: ${JSON.stringify(got)}`);
        await page.screenshot({path: path.join(out, `sun-card-${size.width}-${inset}-${forecast}.png`)});
        if (size.width < 640) check(got.lines === lines, `the weather takes ${lines} line(s) (got ${got.lines})`);
        check(got.bottom <= got.panel.top + 1 || got.right <= got.panel.left, `the card is clear of the panel at ${where} (${JSON.stringify(got)})`);
        check(got.top >= 62 && got.left >= 0 && got.bottom - got.top >= 180, `the card is on the screen, below the top bar, and shows its strip (${JSON.stringify(got)})`);
        check(errors.length === 0, `no console errors (${errors.join(' | ')})`);
        await context.close();
    }
}

/** In the evening the view opens on tomorrow at 10:00, "Now" is the current time, and a time chosen then stays. */
async function sunEvening(browser) {
    step('sun in the evening');
    const day = new Intl.DateTimeFormat('en-CA', {timeZone: sunResort.tz}).format(new Date());
    const utc = new Date(`${day}T21:44:00Z`);
    const there = Number(new Intl.DateTimeFormat('en-US', {timeZone: sunResort.tz, hour: 'numeric', hourCycle: 'h23'}).format(utc));
    const {context, page, errors} = await openSun(browser, {width: 375, height: 812}, true, 'clear', new Date(utc.getTime() + (21 - there) * 3600000));
    const picked = () => page.getByTestId('sun-days').locator('[aria-checked=true]').innerText();
    const shows = async (time, on, what) => check(await sunLabel(page) === time && await picked() === on, `${what}: ${on} ${time} (got ${await picked()} ${await sunLabel(page)})`);
    await shows('10:00', 'Tomorrow', 'the view opens on');
    await page.screenshot({path: path.join(out, 'sun-evening-open.png')});
    await page.getByTestId('sun-now').click();
    await shows('21:44', 'Today', 'Now gives');
    const dark = await sunStates(page);
    check(Object.keys(dark).join() === '3', `every run is in the shade at night (got ${JSON.stringify(dark)})`);
    check(await page.getByTestId('moon').count() === 1, 'the weather line has a moon at night');
    await page.screenshot({path: path.join(out, 'sun-evening-now.png')});
    for (const layer of ['Steepness', 'Sun and shade']) {
        const dialog = await openLayers(page);
        await dialog.getByRole('radio', {name: layer, exact: true}).click();
        if (layer !== 'Sun and shade') await page.keyboard.press('Escape');
        await dialog.waitFor({state: 'detached', timeout: 5000});
    }
    await page.getByTestId('sun-slider').waitFor({timeout: 10000});
    await shows('21:44', 'Today', 'the time chosen in the evening stays');
    await page.getByTestId('sun-days').getByRole('radio', {name: 'Tomorrow'}).click();
    await shows('10:00', 'Tomorrow', 'another day after Now is shown in the morning');
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
}

async function sunScenario(browser, name, size, phone) {
    const shot = (page, what) => page.screenshot({path: path.join(out, `${name}-sun-${what}.png`)});

    step(`sun ${name}: layer, hash and legend button`);
    let {context, page, errors} = await openSun(browser, size, phone, 'clear');
    const layers = await page.evaluate(() => ({
        sun: window.__map.getLayoutProperty('sun-pieces', 'visibility'),
        piste: window.__map.getLayoutProperty('pieces-piste', 'visibility'),
    }));
    check(layers.sun === 'visible', `sun-pieces is visible (got ${layers.sun})`);
    check(layers.piste === 'none', `pieces-piste is hidden in Sun mode (got ${layers.piste})`);
    check(page.url().endsWith('/sun'), `the address ends in /sun (got ${page.url()})`);
    const layersDialog = await openLayers(page);
    const button = layersDialog.getByRole('radio', {name: 'Sun and shade', exact: true});
    check(await button.count() > 0, 'the layers sheet has a Sun option');
    check(await button.first().getAttribute('aria-checked') === 'true', 'the Sun option is selected');
    if (phone) {
        await page.keyboard.press('Escape');
        await layersDialog.waitFor({state: 'detached', timeout: 5000});
    }

    step(`sun ${name}: light states`);
    await sunNoon(page);
    const noon = await sunStates(page);
    check(Object.keys(noon).length > 0, 'the sun source has features');
    check((noon[0] ?? 0) > 0, `with the clear forecast some run is in the sun at 12:00 (got ${JSON.stringify(noon)})`);
    check(!(2 in noon), `no flat light with a clear sky (got ${JSON.stringify(noon)})`);
    const weather = await page.getByTestId('sun-weather').innerText();
    check(/\d+% cloud/.test(weather) && !/Clear/.test(weather), `the weather line gives the cloud cover, not a sky word (got ${JSON.stringify(weather)})`);

    step(`sun ${name}: slider`);
    await page.getByTestId('sun-slider').focus();
    await page.keyboard.press('End');
    check(await sunLabel(page) === '17:00', `End gives 17:00 (got ${await sunLabel(page)})`);
    const evening = await sunStates(page);
    await page.keyboard.press('Home');
    check(await sunLabel(page) === '8:00', `Home gives 8:00 (got ${await sunLabel(page)})`);
    const morning = await sunStates(page);
    check(JSON.stringify(evening) !== JSON.stringify(noon) && JSON.stringify(morning) !== JSON.stringify(noon),
        `the light moves with the time (8:00 ${JSON.stringify(morning)}, 12:00 ${JSON.stringify(noon)}, 17:00 ${JSON.stringify(evening)})`);
    if (phone) await dragSun(page);
    await page.getByTestId('sun-now').click();
    const now = await sunLabel(page);
    const clock = new Intl.DateTimeFormat('en-US', {timeZone: sunResort.tz, hour: 'numeric', minute: '2-digit', hourCycle: 'h23'});
    const times = [0, 60000].map(ago => clock.format(new Date(Date.now() - ago)).replace(/^0(?=\d:)/, ''));
    check(times.includes(now), `Now gives the current time (want ${times[0]}, got ${now})`);

    step(`sun ${name}: the chosen time survives a layer switch`);
    await page.getByTestId('sun-slider').focus();
    await page.keyboard.press('Home');
    check(await sunLabel(page) === '8:00', `Home gives 8:00 before the layer switch (got ${await sunLabel(page)})`);
    for (const layer of ['Steepness', 'Sun and shade']) {
        const switchDialog = await openLayers(page);
        await switchDialog.getByRole('radio', {name: layer, exact: true}).click();
        if (phone) {
            // Choosing Sun closes the sheet by itself, so the slider shows at once; the other views keep their key open.
            if (layer !== 'Sun and shade') await page.keyboard.press('Escape');
            await switchDialog.waitFor({state: 'detached', timeout: 5000});
        }
    }
    await page.getByTestId('sun-slider').waitFor({timeout: 10000});
    await page.waitForFunction(() => location.hash.endsWith('/sun'), null, {timeout: 5000});
    check(await sunLabel(page) === '8:00', `Sun keeps 8:00 across Layers > Steepness > Sun (got ${await sunLabel(page)})`);
    const thirdDay = (w => w[0].toUpperCase() + w.slice(1))(new Intl.DateTimeFormat('en-US', {weekday: 'long', timeZone: sunResort.tz}).format(new Date(Date.now() + 2 * 86400000)));
    const dayLabels = await page.getByTestId('sun-days').locator('[role=radio]').allInnerTexts();
    check(dayLabels.length === 3 && dayLabels[0] === 'Today' && dayLabels[1] === 'Tomorrow' && dayLabels[2] === thirdDay,
        `the day control names the third day in full (want ${thirdDay}, got ${JSON.stringify(dayLabels)})`);

    step(`sun ${name}: tap targets`);
    const heights = await page.evaluate(() => {
        const h = el => Math.round(el.getBoundingClientRect().height * 10) / 10;
        return {slider: h(document.querySelector('[data-testid=sun-slider]')), now: h(document.querySelector('[data-testid=sun-now]')),
            days: [...document.querySelectorAll('[data-testid=sun-days] button')].map(h)};
    });
    check(heights.slider >= 44 && heights.now >= 44 && heights.days.length === 3 && heights.days.every(x => x >= 44),
        `sun controls are at least 44 px tall (got ${JSON.stringify(heights)})`);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no horizontal overflow');
    if (phone) {
        const boxes = await page.evaluate(() => {
            const r = el => { const b = el.getBoundingClientRect(); return {x: b.x, y: b.y, w: b.width, h: b.height}; };
            return {panel: r(document.querySelector('[data-testid=sun-panel]')),
                attribution: [...document.querySelectorAll('.maplibregl-ctrl-attrib-button, .maplibregl-ctrl-attrib-inner')]
                    .filter(el => el.getClientRects().length > 0).map(r)};
        });
        check(boxes.attribution.length > 0, 'the attribution is shown in Sun mode');
        const p = boxes.panel;
        const hits = boxes.attribution.filter(o => o.x < p.x + p.w && p.x < o.x + o.w && o.y < p.y + p.h && p.y < o.y + o.h);
        check(hits.length === 0, `the panel does not cover the attribution (${JSON.stringify(hits)} vs ${JSON.stringify(p)})`);
    }

    step(`sun ${name}: run card`);
    await sunNoon(page);
    await sunStates(page);
    await shot(page, 'map');
    await tapSunRun(page, phone, 0);
    const card = page.getByTestId('sun-card');
    const goldCells = await page.getByTestId('sun-strip').locator('> div')
        .evaluateAll(cells => cells.filter(c => getComputedStyle(c).backgroundColor === 'rgb(242, 169, 59)').length);
    check(goldCells >= 1, `positive control: a run in the sun at 12:00 has a gold strip cell (got ${goldCells})`);
    check(await page.getByTestId('sun-strip').locator('> div').count() === 54, 'the strip has 54 cells');
    check(await page.getByTestId('sun-marker').count() === 1, 'the strip has a time marker');
    check(await card.getByText('Estimate from terrain, trees and the forecast.').count() === 1, 'the card says the estimate includes trees');
    check(await card.getByText('Trees are not included.').count() === 0, 'the card does not repeat itself about trees');
    await page.waitForTimeout(400); // the sheet's slide
    check(await page.getByTestId('sun-panel').isVisible(), 'the slider panel stays visible while the card is open');
    const panelBox = await page.getByTestId('sun-panel').boundingBox();
    const cardBox = await card.boundingBox();
    check(cardBox.y + cardBox.height <= panelBox.y + 1, `the card lies above the panel (card bottom ${cardBox.y + cardBox.height}, panel top ${panelBox.y})`);
    check(await page.evaluate(() => window.__map.getFilter('sun-selected')?.[2] >= 0), 'the tapped run is highlighted');
    const settled = await idle(page);
    console.log(`  sun ${name}: map idle with the card open: ${settled}`);
    await shot(page, 'card');
    await page.goBack();
    await card.waitFor({state: 'detached', timeout: 5000});
    check(await page.getByTestId('sun-panel').isVisible(), 'the panel is still there after back closes the card');
    check(page.url().startsWith(SITE), `back stays on the site (got ${page.url()})`);

    step(`sun ${name}: credits`);
    await openFromMore(page, 'more-about');
    const info = page.getByRole('dialog', {name: 'About siterkep.hu'});
    await info.waitFor({timeout: 5000});
    const credits = await info.innerText();
    check(credits.includes('Open-Meteo'), 'the info sheet credits Open-Meteo');
    check(credits.includes('ETH'), 'the info sheet credits the ETH tree heights');
    await page.goBack();
    await info.waitFor({state: 'detached', timeout: 5000});
    check(errors.length === 0, `no console errors in Sun mode (${errors.join(' | ')})`);
    await context.close();

    step(`sun ${name}: flat light`);
    ({context, page, errors} = await openSun(browser, size, phone, 'overcast'));
    await sunNoon(page);
    const flat = await sunStates(page);
    check(Object.keys(flat).length > 0 && !(0 in flat), `no run is in the sun under 90 % cloud (got ${JSON.stringify(flat)})`);
    const flatWeather = await page.getByTestId('sun-weather').innerText();
    check(flatWeather.includes('flat light likely'), `the weather line says flat light is likely (got ${JSON.stringify(flatWeather)})`);
    const clip = await page.getByTestId('sun-weather').locator('span').evaluate(el => ({sh: el.scrollHeight, ch: el.clientHeight}));
    check(clip.sh <= clip.ch + 1, `the flat-light weather line is not clipped (scrollHeight ${clip.sh}, clientHeight ${clip.ch})`);
    const panelH = Math.round((await page.getByTestId('sun-panel').boundingBox()).height);
    console.log(`  sun ${name}: panel height ${panelH} px (viewport ${size.width} px)`);
    if (phone) check(panelH <= 215, `the slider panel is at most 215 px high on a phone (got ${panelH})`);
    await page.screenshot({path: path.join(out, `sun-${name}-${size.width}-panel.png`)});
    await tapSunRun(page, phone);
    const gold = await page.getByTestId('sun-strip').locator('> div')
        .evaluateAll(cells => cells.filter(c => getComputedStyle(c).backgroundColor === 'rgb(242, 169, 59)').length);
    check(gold === 0, `the strip has no gold cell under 90 % cloud (got ${gold})`);
    check(errors.length === 0, `no console errors under cloud (${errors.join(' | ')})`);
    await context.close();

    step(`sun ${name}: no forecast`);
    ({context, page, errors} = await openSun(browser, size, phone, 'none'));
    await sunNoon(page);
    await page.getByTestId('sun-weather').filter({hasText: 'No forecast: showing where the sun would be'}).waitFor({timeout: 15000});
    const bare = await sunStates(page);
    check((bare[0] ?? 0) + (bare[3] ?? 0) > 0, `the map still shows sun or shade without a forecast (got ${JSON.stringify(bare)})`);
    check(errors.length === 0, `no console errors without a forecast (${errors.join(' | ')})`);
    await context.close();

    step(`sun ${name}: the minimised route bar clears the panel`);
    {
        const pair = routePair();
        const [fla, flo] = pair.from.map(v => v.toFixed(5));
        const [tla, tlo] = pair.to.map(v => v.toFixed(5));
        ({context, page, errors} = await freshContext(browser, size, phone));
        await context.route('https://api.open-meteo.com/**', route => route.fulfill({status: 200, contentType: 'application/json',
            headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify(forecastStub(sunResort.tz, 10, -1))}));
        await page.goto(`${SITE}/?from=${fla},${flo}&to=${tla},${tlo}&mode=fastest${SUN_HASH}`);
        await mapReady(page);
        const routeSheet = page.getByRole('dialog', {name: 'Plan a route'});
        await planned(routeSheet);
        await putRouteAway(page);
        await routeSheet.waitFor({state: 'hidden'});
        const bar = page.getByTestId('route-bar');
        await bar.waitFor({timeout: 5000});
        await page.getByTestId('sun-slider').waitFor({timeout: 20000});
        await page.waitForTimeout(500);
        const b = await page.evaluate(() => {
            const r = el => { const x = el.getBoundingClientRect(); return {x: x.x, y: x.y, w: x.width, h: x.height}; };
            return {bar: r(document.querySelector('[data-testid=route-bar]')), panel: r(document.querySelector('[data-testid=sun-panel]')),
                days: r(document.querySelector('[data-testid=sun-days]')), vh: innerHeight};
        });
        console.log(`  sun ${name}: bar ${JSON.stringify(b.bar)} panel ${JSON.stringify(b.panel)}`);
        check(b.bar.y + b.bar.h <= b.panel.y + 1, `the route bar lies above the sun panel (bar bottom ${b.bar.y + b.bar.h}, panel top ${b.panel.y})`);
        check(await page.getByTestId('sun-now').isVisible() && b.days.y >= b.panel.y, 'the panel controls stay uncovered');
        if (phone) {
            const keys = await page.evaluate(() => [...document.querySelectorAll('.maplibregl-ctrl-attrib-button, [data-testid=legend]')]
                .filter(el => el.getClientRects().length > 0).map(el => { const x = el.getBoundingClientRect(); return {y: x.y, b: x.bottom}; }));
            const hit = keys.filter(k => k.b > b.panel.y + 1);
            check(hit.length === 0, `the key and credits stay above the panel (${JSON.stringify(hit)})`);
        }
        check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
        await context.close();
    }

    step(`sun ${name}: hidden without data`);
    context = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'en-US', serviceWorkers: 'block'});
    page = await context.newPage();
    errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await context.route('https://api.open-meteo.com/**', route => route.abort()); // never the real network
    await context.route(`${TILES}/latest.json`, async route => {
        const m = await (await route.fetch()).json();
        delete m.sun; delete m.suneu; // a site with Europe sun data still offers Sun
        await route.fulfill({status: 200, contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify(m)});
    });
    await page.goto(SITE + SUN_HASH);
    await page.reload();
    await mapReady(page);
    const noSunLayers = await openLayers(page); // the Map view sheet on phones, the key panel from 640 px
    check(await noSunLayers.getByRole('radio', {name: 'Steepness', exact: true}).count() > 0, 'the layer switch is open');
    check(await noSunLayers.getByRole('radio', {name: 'Sun and shade', exact: true}).count() === 0, 'no Sun option when the site has no sun data');
    if (phone) {
        await page.keyboard.press('Escape');
        await noSunLayers.waitFor({state: 'detached', timeout: 5000});
    }
    check(await page.evaluate(() => window.__map.getLayoutProperty('pieces-piste', 'visibility')) === 'visible', '#/sun falls back to the piste layer');
    check(await page.getByTestId('sun-panel').count() === 0, 'no slider panel when the site has no sun data');
    check(errors.length === 0, `no page errors without sun data (${errors.join(' | ')})`);
    await context.close();
    console.log(`OK sun ${name}`);
}

const GPX_ONE_RUN = path.join(REPO, 'tests', 'fixtures', 'day', 'one_run.gpx');
const FILE_DAY = '2026-02-01'; // the day its times say
const DAY_TOKEN = 'smoke-token-not-real';
const gpxFile = (name, text) => ({name, mimeType: 'application/gpx+xml', buffer: Buffer.from(text, 'utf8')});

/** The day server, answered from the browser. Records what was asked in `log` ({method, path, headers, body}). */
async function fakeDay(context, {hidden = [], segments, log = [], slow = {ms: 0}, build = {state: 'done', started: '2026-12-11T14:40:00Z', finished: '2026-12-11T14:47:00Z'}} = {}) {
    const uploads = []; // what GET /day/uploads lists
    const from = Date.UTC(2025, 1, 13, 8, 5) / 1000; // the ends of the track below, and its middle
    const stops = [{kind: 'lift', s: 420, at: from, p: [47.2, 12.68]}, {kind: 'wait', s: 130, at: from + 1500, p: [47.22, 12.7]},
        {kind: 'hut', s: 3360, at: from + 6000, p: [47.21, 12.69], name: 'Alpincenter'}, {kind: 'lift', s: 200, at: from + 12000, p: [47.2, 12.68]}];
    const names = [], named = []; // the suggested and the approved names of ski areas
    const seen = new Set(); // upload bodies already taken: the same day again is a duplicate
    let priority = ['0074cb1c4f19403be0ee5f830da0015c522e7509', 'x2']; // Högfjället (in the site's areas.json) and an id nothing knows // the owner's "Get these first" list
    await context.route(`${DAY_API}/**`, async route => {
        const req = route.request();
        // "*" does not cover Authorization in a preflight, so the headers are named.
        const cors = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS'};
        if (req.method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
        const p = new URL(req.url()).pathname;
        log.push({method: req.method(), path: p, query: new URL(req.url()).search, headers: req.headers(), body: req.postDataBuffer()});
        const json = (status, body) => route.fulfill({status, contentType: 'application/json', headers: cors, body: JSON.stringify(body)});
        if (p === '/day/hidden') return json(200, {files: hidden, segments});
        if (p === '/day/uploads' && req.method() === 'POST') {
            if (slow.ms) await new Promise(r => setTimeout(r, slow.ms));
            const key = req.postDataBuffer()?.toString('utf8') ?? '';
            if (seen.has(key)) return json(409, {error: 'duplicate'});
            seen.add(key);
            uploads.push({id: 'u1', added: '2026-12-24', date: new URL(req.url()).searchParams.get('date'), season: '2026-27', parts: 1, resort: 'Kaprun', km: 1.2, status: 'tonight', sketch: [[12.68, 47.2], [12.7, 47.22]]});
            return json(200, {id: 'u1', parts: 1, season: '2026-27', date: new URL(req.url()).searchParams.get('date')});
        }
        if (p === '/day/uploads') return json(200, {uploads});
        // An own day's card, and the owner's Show on a reports row, fetch the upload's cleaned parts.
        if (p === '/day/uploads/u1') return json(200, {id: 'u1', added: '2026-12-10', season: '2026-27', parts: [{points: [[47.22, 12.7, 2400, 0], [47.21, 12.69, 2100, 90], [47.2, 12.68, 1950, 200]]}]});
        if (p === '/day/uploads/u1/stops') {
            if (req.method() === 'POST') {
                const {at, kind} = JSON.parse(req.postData() ?? '{}'), stop = stops.find(s => s.at === at), was = stop.was ?? stop.kind;
                delete stop.was;
                Object.assign(stop, kind === null || kind === was ? {kind: was} : {kind, was});
            }
            return json(200, {stops});
        }
        if (p === '/day/me') return json(200, {id: 'SmokeOwnerId0123456789', owner: true, passkeys: 2, google: true, name: 'Anna'});
        if (p === '/day/passkeys') return json(200, {passkeys: [{id: 'k1', added: '2026-12-24'}, {id: 'k2', added: '2026-12-27'}]});
        if (p === '/day/speed') return json(200, {on: true, days: 1, needed: 2, waiting: false, factors: null, kmh: null});
        if (p === '/day/add-key') return json(200, {key: {made: '2026-12-26', used: null, days: 0}});
        if (p === '/day/limits') return json(200, {resets: (Math.floor(Date.now() / 86400_000) + 1) * 86400,
            account: [{what: 'days', used: 85, max: null}, {what: 'shortcut', used: 85, max: 100}, {what: 'reports', used: 20, max: 20}, {what: 'names', used: 0, max: null}],
            network: [{what: 'shortcut', used: 90, max: 150}]});
        if (p === '/day/admin/build' && req.method() === 'POST') { build = {state: 'running', started: '2026-12-11T15:02:00Z', finished: null}; return json(202, {}); }
        if (p === '/day/admin/build') return json(200, build);
        if (p === '/day/admin/backup') return json(200, {set_up: true, copies: [50, 26, 2].map(h => new Date(Date.now() - h * 3600_000).toISOString())});
        if (p === '/day/admin/uploads') return json(200, {count: 16200, max: 20000});
        if (p === '/day/admin/priority' && req.method() === 'POST') { priority = JSON.parse(req.postData() ?? '{}').areas ?? priority; return route.fulfill({status: 204, headers: cors}); }
        if (p === '/day/admin/priority') return json(200, {areas: priority});
        if (p === '/day/admin/snow') return json(200, {answers: 0, days: 0, right: {yes: 0, of: 0}, weeks: [], missed: {one: 0, more: 0, most: null}, resorts: [],
            learned: [['warm', 1], ['refrozen', -1], ['fog', 0]], version: {id: 0, made: null, answers: 0}, next: null});
        if (p === '/day/push/key') return json(503, {error: 'no_push'});
        if (p === '/day/reports') return route.fulfill({status: 204, headers: cors});
        if (p === '/day/names') { names.push({...JSON.parse(req.postData() ?? '{}'), id: names.length + 1, added: '2026-12-26'}); return route.fulfill({status: 204, headers: cors}); }
        if (p === '/day/admin/names') { const d = JSON.parse(req.postData() ?? '{}'); named.push({...names.splice(names.findIndex(n => n.id === d.id), 1)[0], name: d.name}); return route.fulfill({status: 204, headers: cors}); }
        if (p === '/day/admin') return json(200, {
            names, named,
            reported: [{kind: 'descent', target: 't1', reasons: {gps_error: 2, duplicate: 1}, hidden: true, official: false},
                {kind: 'segment', target: '4711', reasons: {wrong_steepness: 1}, hidden: false, official: false}],
            recent: [{id: 'u1', added: '2026-12-10', season: '2026-27', parts: 3}],
        });
        return json(404, {error: 'not_found'});
    });
}

/** The snow on a slope's card: the prediction, a No with how it really is, and an answer that waits for signal. */
async function snowScenario(browser) {
    if (!segTarget) { console.log('  no segment in this site: the snow scenario is skipped'); return; }
    const [lon, lat] = segTarget.c;
    const context = await browser.newContext({viewport: {width: 375, height: 812}, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-US', serviceWorkers: 'block',
        geolocation: {latitude: lat, longitude: lon, accuracy: 10}, permissions: ['geolocation']});
    await fakeDay(context);
    const cors = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'};
    let gone = false, card = {point: 1, people: null, last: null};
    const said = [], asked = [];
    // The sun view asks for all hours at once: hard until noon there, heavy after it.
    let hourly = 0;
    const hours = () => {
        const start = Math.floor(Date.now() / 3600000 - 24) * 3600;
        const hour = new Intl.DateTimeFormat('en-US', {timeZone: sunResort.tz, hour: 'numeric', hourCycle: 'h23'});
        return {start, points: Array.from({length: 96}, (_, i) => Number(hour.format(new Date((start + i * 3600) * 1000))) < 12 ? 1 : 3)};
    };
    const ahead = [];
    await context.route(url => url.pathname === '/day/snow/ahead', route => { ahead.push(new URL(route.request().url()).search); return route.fulfill({status: 204, headers: cors}); });
    await context.route(url => url.pathname === '/day/snow', async route => {
        const req = route.request();
        if (req.method() === 'GET') await new Promise(r => setTimeout(r, 700)); // on its way: its place is held
        if (req.method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
        if (gone) return route.abort();
        if (new URL(req.url()).searchParams.get('hours') === '1') { hourly++; return route.fulfill({status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(hours())}); }
        if (req.method() === 'GET') { const q = new URL(req.url()).searchParams; asked.push(['run', 'aspect', 'slope', 'lat', 'lon'].map(k => q.get(k)).join(' ')); }
        if (req.method() === 'POST') { said.push(req.postDataJSON()); card = {...card, last: {point: said.at(-1).point, at: Date.now() / 1000}}; }
        return route.fulfill({status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(card)});
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    const open = async () => {
        await page.goto('about:blank');
        await page.goto(`${DAY_SITE}/#16/${lat.toFixed(5)}/${lon.toFixed(5)}`);
        await mapReady(page);
        const cards = asked.length;
        for (let i = 0; i < 50 && !ahead.length; i++) await page.waitForTimeout(100);
        check(ahead.length === 1 && ahead[0] === `?lat=${lat.toFixed(1)}&lon=${lon.toFixed(1)}` && asked.length === cards, `the area on the map is named once, roughly, before the tap: ${ahead.join(' ')}`);
        ahead.length = 0;
        const spot = await segmentSpot(page, segTarget);
        await tap(page, true, spot.x, spot.y);
        await page.getByTestId('snow-wait').waitFor({timeout: 10000});
        const top = () => page.getByTestId('seg-scale').evaluate(e => e.offsetTop);
        const before = await top();
        await page.getByTestId('snow').waitFor({timeout: 10000});
        check(await top() === before, `the numbers stay where they are when the snow comes (${before}, ${await top()})`);
        check((await page.getByTestId('snow').boundingBox()).y < (await page.getByTestId('seg-scale').boundingBox()).y, 'the snow is on top');
    };
    const tile = page.getByTestId('snow');
    step('snow: the prediction, with the question at the slope');
    await open();
    await tile.getByText('Probably hard').waitFor();
    await page.waitForTimeout(600);
    await page.screenshot({path: path.join(out, 'snow-check.png')});
    await tile.getByTestId('own-weather').tap();
    await page.getByRole('status').getByText('From our own weather server').waitFor({timeout: 5000});
    check(await tile.getByRole('button', {name: 'No', exact: true}).count() === 0, 'the question is folded away');
    await tile.getByTestId('snow-open').tap();
    await tile.getByRole('button', {name: 'No', exact: true}).tap();
    // The check's finger-sized area is laid over it (components/OwnWeather.tsx).
    for (const b of await tile.locator('button:not([data-testid=own-weather])').all()) {
        const box = await b.boundingBox();
        check(box.height >= 44 && box.width >= 44, `a button of the snow tile is large enough (${box.width.toFixed(0)} x ${box.height.toFixed(0)})`);
    }
    step('snow: without signal the answer waits, and goes when the signal is back');
    gone = true;
    await tile.getByRole('button', {name: 'Icy'}).tap();
    await tile.getByText('It will be sent once you have signal.').waitFor();
    await page.waitForTimeout(600);
    await page.screenshot({path: path.join(out, 'snow.png')});
    gone = false;
    await open();
    await page.waitForFunction(() => !JSON.parse(localStorage.getItem('skimap.snow')).some(a => !a.sent), null, {timeout: 5000});
    check(said.length === 1 && said[0].point === 0 && said[0].shown === 1 && said[0].by === 'model', 'the server got the answer once');
    await tile.getByText('One skier says: icy').waitFor();
    if (sunResort) {
        step('snow: in the sun view it follows the slider, with one question');
        await context.route('https://api.open-meteo.com/**', route => route.fulfill({status: 200, contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'},
            body: JSON.stringify(forecastStub(sunResort.tz, 10, -1))}));
        await page.goto('about:blank');
        await page.goto(`${DAY_SITE}/${SUN_HASH}`);
        await mapReady(page);
        await page.getByTestId('sun-slider').waitFor({timeout: 20000});
        await sunNoon(page);
        await sunStates(page);
        await tapSunRun(page, true);
        const card = page.getByTestId('sun-card');
        await card.getByText('Probably heavy').waitFor({timeout: 5000});
        await page.waitForTimeout(600);
        await page.screenshot({path: path.join(out, 'snow-sun.png')});
        await page.getByTestId('sun-slider').focus();
        await page.keyboard.press('Home');
        await card.getByText('Probably hard').waitFor({timeout: 5000});
        check(hourly === 1, `the slider asks nothing more (asked ${hourly} times)`);
        check(await card.getByRole('button', {name: 'Yes', exact: true}).count() === 0, 'no question about a time to come');
        await page.screenshot({path: path.join(out, 'snow-sun-morning.png')});
        step('snow: at the present time the sun view and the slope say the same');
        asked.length = 0;
        // At the zoom of the whole area, where the tiles hold no sections yet.
        await page.goto('about:blank');
        await page.goto(`${DAY_SITE}/${SUN_HASH}`);
        await mapReady(page);
        await page.getByTestId('sun-slider').waitFor({timeout: 20000});
        await page.getByTestId('sun-now').click();
        await sunStates(page);
        await page.waitForFunction(() => window.__map.queryRenderedFeatures({layers: ['eu-covered-hit']}).length > 0, null, {timeout: 10000});
        const spot = await tapSunRun(page, true, undefined, true);
        const [spotLon, spotLat] = await page.evaluate(({x, y}) => window.__map.unproject([x, y]).toArray(), spot);
        await tile.getByText('Probably hard').waitFor({timeout: 5000});
        await page.waitForTimeout(1500);
        await page.screenshot({path: path.join(out, 'snow-sun-now.png')});
        await context.setGeolocation({latitude: spotLat, longitude: spotLon, accuracy: 10});
        await page.reload();
        await mapReady(page);
        await page.getByTestId('sun-slider').waitFor({timeout: 20000});
        await page.getByTestId('sun-now').click();
        await page.waitForFunction(() => window.__map.queryRenderedFeatures({layers: ['eu-covered-hit']}).length > 0, null, {timeout: 10000});
        await tap(page, true, spot.x, spot.y);
        const yes = tile.getByRole('button', {name: 'Yes', exact: true});
        await yes.waitFor({timeout: 10000});
        await page.waitForTimeout(800);
        const above = await page.evaluate(() => document.querySelector('[data-testid=sun-panel]').getBoundingClientRect().top - document.querySelector('[data-thumb=up]').getBoundingClientRect().bottom);
        check(above >= 0, `Yes and No are in sight above the time panel (${above.toFixed(0)} px)`);
        await page.screenshot({path: path.join(out, 'snow-sun-ask.png')});
        const here = asked.at(-1);
        await yes.tap();
        await tile.getByText('Your answer counts for 3 hours').waitFor({timeout: 5000});
        await page.waitForTimeout(1200);
        await page.screenshot({path: path.join(out, 'snow-sun-thanks.png')});
        check(said.at(-1).run === here.split(' ')[0], 'the answer is for the slope that the card asked about');
        // The same slope: its number, direction and steepness.
        const titled = await page.getByRole('dialog').getByRole('heading').first().innerText().catch(() => '');
        const slope = () => asked.at(-1)?.split(' ').slice(0, 3).join(' ');
        const inSun = slope();
        await page.goto('about:blank');
        await page.goto(`${DAY_SITE}/#16/${spotLat.toFixed(5)}/${spotLon.toFixed(5)}`);
        await mapReady(page);
        const middle = await page.evaluate(at => { const p = window.__map.project(at); return {x: p.x, y: p.y}; }, [spotLon, spotLat]);
        await tap(page, true, middle.x, middle.y);
        await tile.getByText('Probably hard').waitFor({timeout: 10000});
        await page.waitForTimeout(1500);
        await page.screenshot({path: path.join(out, 'snow-slope-now.png')});
        check(inSun && !inSun.includes('null') && inSun === slope(), `both cards ask about the same slope (sun view ${inSun}, slope ${slope()})`);
        console.log(`  snow: both cards ask about ${inSun} (${titled})`);
    }
    check(errors.length === 0, `no page errors: ${errors.join(' | ')}`);
    await context.close();
}

/** Route times at the person's own speed: from the second day, offline too, in Hungarian and English, and off again. */
async function paceScenario(browser) {
    const pair = routePair();
    check(pair, 'routes.json has a pair to route');
    const context = await browser.newContext({viewport: {width: 375, height: 812}, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-US', serviceWorkers: 'block',
        geolocation: {latitude: pair.from[0], longitude: pair.from[1], accuracy: 10}, permissions: ['geolocation']});
    const log = [];
    await fakeDay(context, {log});
    // A server that knows this person: one day at first, then a slow skier, twice everybody's time on every slope.
    const slow = {on: true, needed: 2, waiting: false, days: 5, factors: [2, 2, 2, 2], kmh: [14.2, 13.1, 9.8, null]};
    let speed = {...slow, days: 1, factors: null, kmh: null}, gone = false;
    const day = {id: 'u1', added: '2026-12-24', date: '2026-12-23', season: '2026-27', parts: 4, resort: 'Kaprun', km: 21.2, status: 'live', sketch: [[12.68, 47.2], [12.7, 47.22]], mine: true};
    const cors = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS'};
    const answer = (route, body) => gone ? route.abort() : route.request().method() === 'OPTIONS' ? route.fulfill({status: 204, headers: cors})
        : route.fulfill({status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body())});
    await context.route(`${DAY_URL}/speed`, route => answer(route, () => {
        if (route.request().method() === 'POST') speed = route.request().postDataJSON().on ? slow : {...speed, on: false, factors: null, kmh: null};
        return speed;
    }));
    await context.route(`${DAY_URL}/uploads`, route => answer(route, () => ({uploads: [day]})));
    await context.route(`${DAY_URL}/uploads/u1/mine`, route => answer(route, () => { day.mine = route.request().postDataJSON().mine; return {id: 'u1', mine: day.mine}; }));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    const shot = async name => { await page.waitForTimeout(600); await page.screenshot({path: path.join(out, `pace-${name}.png`)}); };
    const open = async () => {
        await page.goto('about:blank');
        await page.goto(`${DAY_SITE}/#14/${KAPRUN[0]}/${KAPRUN[1]}`);
        await mapReady(page);
    };
    const sheet = page.getByRole('dialog', {name: 'Plan a route'});
    const minutes = async () => +(/(\d+) min ·/.exec(await sheet.getByText(ROUTE_SUMMARY).innerText())?.[1] ?? NaN);
    const own = page.getByTestId('route-pace');
    const plan = async () => {
        await planRoute(page, true, pair);
        await planned(sheet);
        await pullUpRoute(page);
        return minutes();
    };

    step('pace: signed out, everybody\'s times');
    await open();
    const shared = await plan();
    check(await own.count() === 0 && !log.some(r => r.path === '/day/speed'), 'signed out nothing is asked and nothing is said');

    step('pace: one day is too few');
    await page.evaluate(t => localStorage.setItem('skimap.day.token', t), DAY_TOKEN);
    await open();
    check(await plan() === shared && await own.count() === 0, 'with one day the times stay everybody\'s');
    await page.keyboard.press('Escape');
    await openAccount(page, 'speed');
    const group = page.getByTestId('account-speed');
    await group.scrollIntoViewIfNeeded();
    check(/at least 2 ski days\. So far: 1\./.test(await group.innerText()), 'Account says how many days it takes');

    step('pace: their own speed');
    speed = slow;
    await open();
    const mine = await plan();
    await own.waitFor({timeout: 5000});
    check(mine > shared, `the route takes longer for a slow skier (${shared} and ${mine} min)`);
    await shot('route');

    step('pace: following, and today');
    const cut = await page.evaluate(async () => {
        const {features} = await window.__map.getSource('route').getData();
        const ski = features.find(f => f.geometry.type === 'LineString' && f.properties.kind === 'ski');
        return ski?.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
    });
    check(cut?.length > 2, 'the route has a slope');
    await context.setGeolocation({latitude: pair.from[0], longitude: pair.from[1], accuracy: 5}); // a position keeps the time it was set, and an old one does not count
    await sheet.getByTestId('go').click();
    await page.getByTestId('follow-bar').locator('span[title]').first().waitFor({timeout: 15000});
    let ahead = 0; // about 20 m a second down the slope
    for (let i = 0; i < 5; i++) {
        while (ahead + 1 < cut.length && metres(cut[ahead], cut[0]) < 20 * (i + 1)) ahead++;
        await context.setGeolocation({latitude: cut[ahead][0], longitude: cut[ahead][1], accuracy: 5});
        await page.waitForTimeout(1000);
    }
    const today = await page.evaluate(() => localStorage.getItem('skimap.pace.today'));
    check(today !== null, 'the phone compares today with their usual speed');
    check(!log.some(r => r.method === 'POST' && r.path.startsWith('/day/')), 'and sends nothing');

    step('pace: offline it stays');
    gone = true;
    await open();
    check(await plan() >= shared && await own.count() === 1, 'without the server the last speed is used');
    gone = false;

    step('pace: Account shows the speeds and turns them off');
    await open();
    await openAccount(page, 'speed');
    await group.getByText('14 km/h').waitFor({timeout: 5000});
    await group.scrollIntoViewIfNeeded();
    await shot('account');
    await page.evaluate(() => localStorage.setItem('skimap.lang', 'hu'));
    await open();
    await openAccount(page, 'speed');
    await group.getByText('14 km/h').waitFor({timeout: 5000});
    await group.scrollIntoViewIfNeeded();
    const wide = await group.evaluate(e => [...e.querySelectorAll('*')].filter(x => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).display !== 'inline').map(x => x.textContent));
    check(wide.length === 0, `no text is wider than its place in Hungarian (${wide.join(' | ')})`);
    await shot('account-hu');
    await page.evaluate(() => localStorage.setItem('skimap.lang', 'en'));
    await open();
    await openAccount(page, 'speed');
    await group.getByRole('switch').click();
    await group.getByText('deleted from the server', {exact: false}).waitFor({timeout: 5000});
    check(await page.evaluate(() => localStorage.getItem('skimap.pace') === null && localStorage.getItem('skimap.pace.today') === null), 'the phone forgets it too');
    await open();
    check(await plan() === shared && await own.count() === 0, 'and the times are everybody\'s again');

    step('pace: a day that was somebody else');
    await open();
    await openDay(page);
    const tile = page.getByTestId('day-tile').first();
    await tile.getByRole('button', {name: 'More', exact: false}).or(tile.locator('[aria-haspopup=menu]')).first().click();
    const item = page.getByTestId('day-not-mine');
    check((await item.boundingBox()).height >= 44, 'the menu item is a whole touch target');
    await item.click();
    await page.getByTestId('day-tile-not-mine').waitFor({timeout: 5000});
    await tile.locator('[aria-haspopup=menu]').click();
    check(await item.getAttribute('aria-checked') === 'true', 'the menu shows it ticked');
    await shot('day');
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
    console.log('OK pace');
}

/** The site's descent stats with every file renamed to a visitor's ("day-t<id>.gpx"), so any descent can be reported. */
async function dayNamedDescents(context) {
    await context.route('**/descents.json', async route => {
        const rows = await (await route.fetch()).json();
        for (const r of rows) r.file = `day-t${r.id}.gpx`;
        await route.fulfill({status: 200, contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify(rows)});
    });
}

/** descentPoint, tried again for a few seconds while the tiles of a fresh style are drawn. */
async function waitDescentPoint(page) {
    for (let i = 0; i < 20; i++) {
        const hit = await descentPoint(page);
        if (hit) return hit;
        await page.waitForTimeout(500);
    }
    return null;
}

const mapDescentIds = page => page.evaluate(() => {
    const m = window.__map;
    const layers = m.getStyle().layers.filter(l => l['source-layer'] === 'descents').map(l => l.id);
    return [...new Set(m.queryRenderedFeatures({layers}).map(f => f.properties.d))];
});

/** The whole add-your-day path at 390x844 in one colour scheme: pick, preview, sign-in, upload, report, reports. */
async function dayFlow(browser, scheme) {
    const size = {width: 390, height: 844};
    const context = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'en-US', colorScheme: scheme, serviceWorkers: 'block'});
    const log = [];
    const slow = {ms: 0};
    await fakeDay(context, {log, slow});
    await dayNamedDescents(context);
    // The manifest names a status file in which Högfjället has its sun done.
    await context.route('**/latest.json', async route => {
        const res = await route.fetch();
        await route.fulfill({response: res, json: {...await res.json(), eustatus: 'v/smoke/europe-status.json'}});
    });
    await context.route('**/v/smoke/europe-status.json', route => route.fulfill({status: 200, contentType: 'application/json',
        headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify({built: '2026-12-19T03:00:00Z', sun: {done: ['0074cb1c4f19403be0ee5f830da0015c522e7509'], failed: []}, shade: []})}));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    const shot = async name => { await page.waitForTimeout(600); await page.screenshot({path: path.join(DAY_SHOTS, `day-${name}-${scheme}.png`)}); }; // the sheet settles first
    const sheet = page.getByTestId('day-sheet');
    const posts = () => log.filter(r => r.method === 'POST' && r.path === '/day/uploads');
    const sendFile = file => page.getByTestId('day-file').setInputFiles(file);

    step(`day ${scheme}: the bottom bar offers Add day, the account button asks to sign in`);
    await page.goto(`${DAY_SITE}/#14/${KAPRUN[0]}/${KAPRUN[1]}`);
    await mapReady(page);
    const row = page.getByTestId('bottom-day');
    await row.waitFor({timeout: 5000});
    check((await row.innerText()).includes('Add day'), 'the bottom bar shows the Add day tab');
    await page.getByRole('button', {name: 'More', exact: true}).click();
    await page.getByTestId('more-offline').waitFor({timeout: 5000});
    check(await page.getByTestId('more-day').count() === 0 && await page.getByTestId('more-account').count() === 0 && await page.getByTestId('more-reports').count() === 0,
        'More no longer holds the day, account or reports rows');
    await page.keyboard.press('Escape');
    await page.getByTestId('more-offline').waitFor({state: 'detached', timeout: 5000});
    await openAccount(page);
    await page.getByRole('dialog', {name: 'Sign in', exact: true}).waitFor({timeout: 5000});
    check(true, 'signed out, the account button opens a plain Sign in sheet');
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', {name: 'Sign in', exact: true}).waitFor({state: 'detached', timeout: 5000});
    await openDay(page);
    await sheet.waitFor({timeout: 5000});
    await shot('pick');

    step(`day ${scheme}: a real GPX on the real DOMParser`);
    await sendFile(GPX_ONE_RUN);
    await sheet.getByText('Add to the map', {exact: true}).or(page.getByRole('button', {name: 'Add to the map', exact: true})).first().waitFor({timeout: 15000});
    const text = (await sheet.textContent()).replace(/\s+/g, ' ');
    check(/Descents\s*1(?!\d)/i.test(text), `the preview shows 1 descent (got ${JSON.stringify(text)})`);
    check(await page.evaluate(() => !!window.__map.getLayer('day-preview-line') && !!window.__map.getSource('day-preview')), 'the preview is drawn on the map (day-preview-line)');
    // The day is in the steepness colours, like the runs under it, so the map steps back while it is shown.
    const mapFades = () => page.evaluate(() => window.__map.getPaintProperty('pieces-piste', 'line-opacity'));
    check(await mapFades() === 0.3, `the map's own runs fade behind the preview (${await mapFades()})`);
    const dayColours = await page.evaluate(() => [...new Set(window.__map.querySourceFeatures('day-preview').map(f => f.properties.color))]);
    check(dayColours.length > 0 && dayColours.every(c => /^#[0-9a-f]{6}$/.test(c)), `the day is in steepness colours (${dayColours.join(' ')})`);
    check(posts().length === 0, 'nothing is sent before Add to the map');
    await page.waitForTimeout(600);
    await shot('preview');

    step(`day ${scheme}: the date of the ski day is shown, and can be corrected`);
    const date = page.getByLabel('Date of the ski day', {exact: true});
    const addBtn = page.getByRole('button', {name: 'Add to the map', exact: true});
    check(await date.inputValue() === FILE_DAY, `the field holds the date of the file (${await date.inputValue()})`);
    await sheet.getByText('Read from the times in the file. If it is wrong, change it here.').waitFor({timeout: 5000});
    await page.setViewportSize({width: 375, height: 812});
    await page.waitForTimeout(400);
    {
        const b = await date.boundingBox(), foot = await addBtn.boundingBox();
        check(b.height >= 44 && b.x >= 0 && b.x + b.width <= 375 && b.y + b.height <= foot.y, `at 375 px the field is a whole touch target, seen without scrolling (${JSON.stringify([b, foot])})`);
        check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'the date does not scroll the page sideways');
    }
    await shot('date-375');
    await date.fill('2025-02-13');
    await sheet.getByText('The file says 1 February 2026.').waitFor({timeout: 5000});
    await shot('date-changed-375');
    await date.fill('');
    await sheet.getByText('Choose a day between 2000 and today.').waitFor({timeout: 5000});
    check(await addBtn.isDisabled(), 'no date, no Add');
    await shot('date-bad-375');
    await sheet.getByRole('button', {name: "Use the file's date", exact: true}).click();
    check(await date.inputValue() === FILE_DAY && await addBtn.isEnabled(), "the file's date is one tap away");
    await page.setViewportSize(size);

    step(`day ${scheme}: Add without a token asks to sign in`);
    await page.getByRole('button', {name: 'Add to the map', exact: true}).click();
    await page.getByText('Sign in to add your ski day', {exact: true}).waitFor({timeout: 5000});
    check(posts().length === 0, 'no upload without a token');
    await shot('signin');
    await page.keyboard.press('Escape');
    await page.getByText('Sign in to add your ski day', {exact: true}).waitFor({state: 'detached', timeout: 5000});
    // Cancelling the sign-in detour returns to the same preview, still drawn on the map.
    await sheet.waitFor({timeout: 5000});
    await page.getByRole('button', {name: 'Add to the map', exact: true}).waitFor({timeout: 5000});
    check(await page.evaluate(() => !!window.__map.getLayer('day-preview-line')), 'cancelling sign-in returns to the same preview, the day-preview-line still on the map');

    step(`day ${scheme}: Esc on a preview asks before discarding`);
    await page.keyboard.press('Escape');
    await page.getByText('Discard this ski day?', {exact: true}).waitFor({timeout: 5000});
    check(await sheet.isVisible(), 'the sheet stays open while the question is asked');
    await page.getByRole('button', {name: 'Keep it', exact: true}).click();
    await page.getByRole('button', {name: 'Add to the map', exact: true}).waitFor({timeout: 5000});
    check(await page.getByText('Discard this ski day?').count() === 0, 'Keep returns to the preview');

    step(`day ${scheme}: hostile and unreadable files`);
    await sendFile(gpxFile('evil.gpx', '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;">]><gpx version="1.1"><trk><trkseg><trkpt lat="47.2" lon="12.7"><ele>2000</ele><time>2026-02-01T10:00:00Z</time></trkpt></trkseg></trk></gpx>'));
    await sheet.getByText('This file has parts we do not accept for safety.').waitFor({timeout: 5000});
    check(await page.evaluate(() => !window.__map.getLayer('day-preview-line')), 'a rejected file leaves no preview on the map');
    check(await mapFades() === 1, `and the map's own runs are back (${await mapFades()})`);
    await sendFile(gpxFile('junk.gpx', 'this is not xml <<<'));
    await sheet.getByText("We can't find a track with times in this file.").waitFor({timeout: 5000});
    await sendFile(gpxFile('other.gpx', '<?xml version="1.0"?><html><body/></html>'));
    await sheet.getByText("We can't find a track with times in this file.").waitFor({timeout: 5000});
    check(posts().length === 0, 'no hostile file was sent');

    step(`day ${scheme}: upload with a token`);
    await page.evaluate(t => localStorage.setItem('skimap.day.token', t), DAY_TOKEN);
    await page.reload();
    await mapReady(page);
    await openDay(page);
    await sheet.waitFor({timeout: 5000});
    await sendFile(GPX_ONE_RUN);
    await page.getByLabel('Date of the ski day', {exact: true}).fill('2025-02-13');
    await page.getByRole('button', {name: 'Add to the map', exact: true}).click();
    await sheet.getByText("Thanks, it's in").waitFor({timeout: 10000});
    check(posts()[0].query === '?date=2025-02-13', `the corrected date goes out with the file (${posts()[0].query})`);
    await page.getByTestId('day-tile').getByText('13 February 2025', {exact: true}).waitFor({timeout: 5000});
    check(true, 'the tile shows the day of skiing');
    await page.getByTestId('day-tile').scrollIntoViewIfNeeded();
    check(await sheet.evaluate(el => {
        while (el && !/auto|scroll/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
        el.scrollLeft = 999;
        const moved = el.scrollLeft;
        el.scrollLeft = 0;
        return moved === 0;
    }), 'the list of days does not slide sideways');
    await shot('tile');
    check(await sheet.getByTestId('day-added').innerText() === '1 descent added', 'the done text says 1 descent added');
    check(await page.getByRole('button', {name: 'Cancel', exact: true}).count() === 0, 'after success no button reads Cancel');
    check(await page.getByRole('button', {name: 'Done', exact: true}).first().isVisible() && await page.getByRole('button', {name: 'Add another ski day', exact: true}).isVisible(), 'the footer offers Done and Add another ski day');
    check(posts().length === 1, `exactly one upload POST (got ${posts().length})`);
    const up = posts()[0];
    check(up.headers['authorization'] === `Bearer ${DAY_TOKEN}` && up.headers['content-type'] === 'application/gpx+xml' && up.body && up.body.length > 200,
        `the upload carries the token and the file (${up.headers['content-type']}, ${up.body?.length} bytes)`);

    step(`day ${scheme}: all my ski areas on the map, and a picture of them`);
    {
        const open = page.getByTestId('my-areas-open');
        check((await open.boundingBox()).height >= 44, 'the way to my ski areas is a whole touch target');
        await open.click();
        const totals = page.getByTestId('my-areas-totals');
        await totals.waitFor({timeout: 5000});
        check(await totals.innerText() === '1 ski area · 1 ski day · 1 km', `the card has the totals (${await totals.innerText()})`);
        await page.getByTestId('area-dot').waitFor({timeout: 5000});
        await page.locator('.area-dot-name:visible').waitFor({timeout: 5000}); // once the map has flown to it
        check(await page.getByTestId('area-dot').innerText().then(s => s.replace(/\s+/g, ' ').trim()) === '1 Kaprun', 'a dot on the map has the days and the name');
        await page.waitForTimeout(2500);
        await shot('areas');
        const sent = log.length;
        const [file] = await Promise.all([page.waitForEvent('download', {timeout: 15000}), page.getByRole('button', {name: 'Share picture', exact: true}).click()]);
        check(file.suggestedFilename() === 'my-ski-areas.png' && fs.statSync(await file.path()).size > 20000, `where pictures cannot be shared the picture is saved (${file.suggestedFilename()})`);
        await file.saveAs(path.join(DAY_SHOTS, `${scheme}-areas-picture.png`));
        check(log.length === sent, 'nothing goes to the server for the picture');
        await page.keyboard.press('Escape');
        await totals.waitFor({state: 'detached', timeout: 5000});
        check(await page.getByTestId('area-dot').count() === 0, 'the dots leave with the card');
        await sheet.waitFor({timeout: 5000});
        check(true, 'closing the card goes back to my ski days');

        await open.click();
        await page.getByTestId('my-areas').getByRole('button', {name: /Kaprun/}).click();
        await page.waitForFunction(() => window.__map.getZoom() > 12 && !window.__map.isMoving(), null, {timeout: 10000});
        await page.waitForTimeout(400);
        const dotSeen = () => page.evaluate(() => getComputedStyle(document.querySelector('.area-dot-mark')).opacity);
        check(await dotSeen() === '0', 'zoomed in the dots are gone');
        check(await mapFades() === 1, `and the slopes have their full colours (${await mapFades()})`);
        await page.evaluate(() => window.__map.jumpTo({zoom: 9}));
        await page.waitForTimeout(400);
        check(await dotSeen() === '1' && await mapFades() < 1, 'zooming out brings the overview back');
        await page.evaluate(() => window.__map.jumpTo({zoom: 14}));
        await page.keyboard.press('Escape');
        await totals.waitFor({state: 'detached', timeout: 5000});
        await page.waitForTimeout(800);
        check(await page.evaluate(() => window.__map.getZoom()) > 12 && await sheet.count() === 0, 'after a row the map stays at that ski area');
        await openDay(page);
        await sheet.waitFor({timeout: 5000});
    }

    step(`day ${scheme}: the card of an added day, and its picture`);
    {
        await page.getByTestId('day-tile').getByText('13 February 2025', {exact: true}).click();
        const card = page.getByRole('dialog', {name: 'Kaprun', exact: true}), numbers = page.getByTestId('shown-day');
        await numbers.getByText('450').waitFor({timeout: 10000});
        const said = (await numbers.innerText()).replace(/\s+/g, ' ');
        check(said === 'Descent 1 Vertical skied 450m Distance skied 1.2km Steepest 200 m 22%', `the card has the day's numbers (${said})`);
        check((await card.innerText()).includes('13 February 2025'), 'and its date');
        check(await page.getByTestId('shown-day-chip').count() === 0, 'the line at the top does not say the day twice');
        check(await page.getByTestId('resort-chip').count() === 0, 'nor the name of the resort');
        await page.waitForFunction(() => window.__map.getLayer('day-preview-line') && window.__map.getPaintProperty('day-preview-line', 'line-opacity') === 1 && !window.__map.isMoving(), null, {timeout: 10000});
        const box = await card.boundingBox();
        const ends = [await spotOf(page, [47.22, 12.7]), await spotOf(page, [47.2, 12.68])];
        check(ends.every(e => e.y > 60 && e.y < box.y && e.x > 0 && e.x < box.x + box.width), `the whole track is seen above the card (${JSON.stringify(ends)}, card at ${box.y})`);
        const stops = page.getByTestId('day-stops'), line = stops.getByRole('button').first();
        await line.getByText('Lift queues 10 min · huts 56 min · waiting for others 2 min').waitFor({timeout: 5000});
        check((await line.boundingBox()).height >= 44, 'the line of stops is a whole touch target');
        await shot('shown-day');
        await line.click();
        await stops.getByText('Alpincenter').waitFor({timeout: 5000});
        await page.waitForTimeout(500);
        const listed = (await stops.getByRole('listitem').allInnerTexts()).map(s => s.replace(/\s+/g, ' ').trim());
        check(listed.join(' | ') === '9:05 Lift wait 7 min | 9:30 Waiting for others 2 min | 10:45 Alpincenter 56 min | 12:25 Lift wait 3 min', `it opens to each stop with its time (${listed.join(' | ')})`);
        await shot('shown-day-stops');
        const mark = page.getByTestId('stop-mark'), hut = stops.getByRole('button', {name: /^10:45/});
        check(await mark.count() === 0, 'no stop is marked before one is chosen');
        await hut.click();
        await mark.waitFor({timeout: 5000});
        await page.waitForTimeout(700);
        const at = await mark.boundingBox(), cardNow = await card.boundingBox(), spot = await spotOf(page, [47.21, 12.69]);
        check(at.y > 60 && (at.y + at.height < cardNow.y || at.x + at.width < cardNow.x) && Math.hypot(at.x + at.width / 2 - spot.x, at.y + at.height / 2 - spot.y) < 3, `the chosen stop is marked on the map, clear of the card (${JSON.stringify(at)}, card at ${cardNow.y})`);
        const kinds = stops.getByRole('group').getByRole('button');
        const small = (await Promise.all((await kinds.all()).map(k => k.boundingBox()))).filter(b => b.height < 44 || b.x < cardNow.x || b.x + b.width > cardNow.x + cardNow.width);
        check(await kinds.count() === 5 && small.length === 0, 'five choices, each a whole touch target inside the card');
        await hut.evaluate(e => e.scrollIntoView({block: 'start'}));
        await shot('shown-day-stop');
        await kinds.getByText('Lift wait', {exact: true}).click();
        await line.getByText('Lift queues 1 h 6 min · waiting for others 2 min').waitFor({timeout: 5000});
        await hut.getByText('Corrected').waitFor({timeout: 5000});
        await shot('shown-day-corrected');
        await stops.getByRole('button', {name: 'Back to the estimate', exact: true}).click();
        await line.getByText('Lift queues 10 min · huts 56 min · waiting for others 2 min').waitFor({timeout: 5000});
        check(await stops.getByText('Corrected').count() === 0, 'a correction can be taken back');
        await line.click();
        const sent = log.length;
        const [file] = await Promise.all([page.waitForEvent('download', {timeout: 15000}), card.getByRole('button', {name: 'Share picture', exact: true}).click()]);
        check(file.suggestedFilename() === 'siterkep-2025-02-13.png' && fs.statSync(await file.path()).size > 20000, `the picture of the day is saved (${file.suggestedFilename()})`);
        await file.saveAs(path.join(DAY_SHOTS, `${scheme}-day-picture.png`));
        check(log.length === sent, 'nothing goes to the server for it');
        await page.keyboard.press('Escape');
        await numbers.waitFor({state: 'detached', timeout: 5000});
        check(await page.evaluate(() => !!window.__map.getLayer('day-preview-line')), 'closing the card leaves the track');
        const back = page.getByTestId('shown-day-open');
        await back.waitFor({timeout: 10000}); // a message may stand there first
        check((await back.boundingBox()).height >= 44, 'the line at the top is a whole touch target');
        await back.click();
        await numbers.waitFor({timeout: 5000});
        await page.keyboard.press('Escape');
        await page.getByTestId('shown-day-back').click();
        await sheet.waitFor({timeout: 5000});
        check(await page.evaluate(() => !window.__map.getLayer('day-preview-line')), 'back in the list the track is gone');
    }
    await page.keyboard.press('Escape');
    await sheet.waitFor({state: 'detached', timeout: 5000});

    step(`day ${scheme}: several days at once`);
    {
        const one = fs.readFileSync(GPX_ONE_RUN, 'utf8');
        const before = posts().length;
        slow.ms = 1500; // slow enough to close the sheet while the batch runs
        await openDay(page);
        await sheet.waitFor({timeout: 5000});
        check(await page.getByTestId('day-file').getAttribute('multiple') !== null, 'the file input takes several files');
        await sendFile([gpxFile('d1.gpx', one.replace('</gpx>', '<!-- first --></gpx>')), gpxFile('d2.gpx', one.replace('</gpx>', '<!-- first --></gpx>')), gpxFile('d3.gpx', 'this is not xml <<<')]);
        const rows = page.getByTestId('batch-row');
        await rows.nth(2).waitFor({timeout: 15000});
        check(await rows.count() === 3, 'the batch shows one row per picked file');
        const addDays = page.getByRole('button', {name: 'Add 2 ski days', exact: true});
        await addDays.waitFor({timeout: 10000});
        check(posts().length === before, 'nothing is sent before Add 2 ski days');
        check(/2026/.test(await rows.first().innerText()) && /1 run/.test(await rows.first().innerText()), `a row shows the date and the runs (${JSON.stringify(await rows.first().innerText())})`);
        await page.getByLabel('Date of the ski day, d2.gpx', {exact: true}).fill('2025-02-12');
        await shot('batch-ready');
        await addDays.click();
        await page.getByRole('button', {name: /^Adding \d of 2$/}).waitFor({timeout: 5000});
        await shot('batch-running');
        await page.keyboard.press('Escape');
        await sheet.waitFor({state: 'detached', timeout: 5000});
        await openDay(page);
        await sheet.waitFor({timeout: 5000});
        check(await page.getByTestId('batch-row').count() === 3, 'closing the sheet did not stop or forget the batch: the rows are still there');
        await sheet.getByTestId('batch-summary').waitFor({timeout: 20000});
        const statuses = await page.getByTestId('batch-row').evaluateAll(els => els.map(e => e.getAttribute('data-status')));
        check(JSON.stringify(statuses) === JSON.stringify(['added', 'duplicate', 'left_out']), `the rows end Added, Already on the map, Left out (${statuses})`);
        const rowText = (await sheet.getByTestId('batch-list').innerText()).replace(/\s+/g, ' ');
        check(rowText.includes('Added') && rowText.includes('Already added') && rowText.includes('Left out'), `the rows say so (${rowText})`);
        check(await sheet.getByTestId('batch-summary').innerText() === '1 added, 1 already there, 1 left out', 'the summary line counts them');
        check(posts().length - before === 2, `two files were sent, the unreadable one was not (${posts().length - before})`);
        check(posts().at(-2).query === `?date=${FILE_DAY}` && posts().at(-1).query === '?date=2025-02-12', `each file goes with its own date (${posts().slice(-2).map(q => q.query)})`);
        check(await page.getByRole('button', {name: 'Add more ski days', exact: true}).isVisible(), 'the footer offers Add more');
        check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'the batch does not scroll the page sideways');
        await shot('batch-done');
        slow.ms = 0;
        await page.keyboard.press('Escape');
        await sheet.waitFor({state: 'detached', timeout: 5000});
    }

    step(`day ${scheme}: report a descent`);
    await page.goto(`${DAY_SITE}/#14/${KAPRUN[0]}/${KAPRUN[1]}`);
    await page.reload();
    await mapReady(page);
    const hit = await waitDescentPoint(page);
    check(hit, 'a descent is on screen at Kaprun');
    await tap(page, true, hit.x, hit.y);
    const card = page.getByTestId('descent-sheet');
    await card.getByText('Steepest').waitFor({timeout: 10000});
    await card.getByRole('button', {name: 'Report this ski day', exact: true}).click();
    await page.getByTestId('report-sheet').waitFor({timeout: 5000});
    await shot('report');
    await page.getByTestId('report-reason-gps_error').click();
    await page.getByRole('button', {name: 'Send report', exact: true}).click();
    await page.getByTestId('report-done').waitFor({timeout: 10000});
    const rep = log.find(r => r.path === '/day/reports');
    const sent = rep && JSON.parse(rep.body.toString('utf8'));
    check(sent && sent.kind === 'track' && sent.target === `day-t${hit.d}` && sent.reason === 'gps_error', `the report names the ski day and reason (${JSON.stringify(sent)})`);
    await page.getByRole('button', {name: 'Close', exact: true}).click();
    await page.getByTestId('report-done').waitFor({state: 'detached', timeout: 5000});

    step(`day ${scheme}: the owner's reports sheet`);
    await openAccount(page);
    await page.getByTestId('account-sheet').getByTestId('account-row-reports').click();
    await page.getByTestId('reports-sheet').getByTestId('reports-reported-row').first().waitFor({timeout: 10000});
    await shot('reports');
    check(await page.getByTestId('reports-reported-row').count() === 2 && await page.getByTestId('reports-recent-row').count() === 1, 'the reports sheet lists both reported items and the recent upload');
    // Show draws the track on the map's shared track view (it outlives the sheet; see the dock check in repro_reports),
    // and the pressed button reads "Stop showing", not "Hide".
    const drawnTrack = () => page.evaluate(() => !!window.__map.getLayer('day-preview-line') && window.__map.queryRenderedFeatures({layers: ['day-preview-line']}).length > 0);
    await page.getByTestId('reports-recent-row').first().getByRole('button', {name: 'Show on map', exact: true}).click();
    await page.waitForFunction(() => !!window.__map.getLayer('day-preview-line'), null, {timeout: 10000});
    check(await page.getByTestId('reports-recent-row').first().getByRole('button', {name: 'Stop showing', exact: true}).count() === 1, 'the shown report row reads Stop showing');
    check(await page.getByTestId('shown-day-chip').count() === 1, 'the status line shows the track chip');
    await page.getByTestId('reports-recent-row').first().getByRole('button', {name: 'Stop showing', exact: true}).click();
    await page.waitForFunction(() => !window.__map.getLayer('day-preview-line'), null, {timeout: 10000});
    check(!(await drawnTrack()), 'Stop showing takes the track off the map');
    await page.keyboard.press('Escape');
    await page.getByTestId('reports-sheet').waitFor({state: 'detached', timeout: 5000});

    step(`day ${scheme}: the owner reaches the reports from Account`);
    await openAccount(page);
    const acct = page.getByTestId('account-sheet');
    const acctBack = async () => { await page.getByRole('button', {name: 'Back', exact: true}).click(); await acct.getByTestId('account-row-days').waitFor({timeout: 5000}); };
    await acct.getByTestId('account-row-site').getByText('1 problem').waitFor({timeout: 10000}); // the upload limit is near
    check((await acct.getByTestId('account-row-limits').innerText()).includes('Reached'), 'the first page says that a limit is reached');
    check(await acct.evaluate(e => e.parentElement.scrollHeight <= e.parentElement.clientHeight), 'the first page fits on the screen');
    await shot('account');
    await acct.getByTestId('account-row-signIn').click();
    await acct.getByText('SmokeOwnerId0123456789').waitFor({timeout: 10000});
    check(await acct.getByTestId('account-copy').count() === 1, 'Account shows the whole id with Copy');
    await shot('account-sign-in');
    await page.goBack();
    await acct.getByTestId('account-row-limits').click();
    const limits = acct.getByTestId('account-limits');
    await limits.waitFor({timeout: 5000});
    check(/Resets at \d\d:\d\d/.test(await limits.innerText()) && await limits.getByText('No limit').count() === 2, 'Account shows the daily limits and when they start again');
    const bars = await limits.getByRole('progressbar').evaluateAll(b => b.map(x => [x.firstElementChild.nextElementSibling.dataset.state, Math.round(100 * x.firstElementChild.nextElementSibling.offsetWidth / x.offsetWidth)].join(' ')));
    check(bars.join() === 'near 85,full 100,fine 60', `the bars are as full as the limits, orange from 80% and red when reached (${bars.join()})`);
    await shot('account-limits');
    step(`day ${scheme}: the owner's map build in Account`);
    await acctBack();
    await acct.getByTestId('account-row-site').click();
    const ownerBuild = page.getByTestId('owner-build');
    await ownerBuild.waitFor({timeout: 10000});
    check(/Done \d\d:\d\d/.test(await ownerBuild.innerText()), `Account shows Map build "Done hh:mm" (${JSON.stringify(await ownerBuild.innerText())})`);
    await page.getByTestId('owner-rebuild').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="owner-rebuild"]')?.disabled === true, null, {timeout: 10000});
    check(log.some(r => r.method === 'POST' && r.path === '/day/admin/build'), 'Rebuild sent POST /day/admin/build');
    check(await page.getByTestId('owner-rebuild').isDisabled(), 'the button is disabled while the build runs');
    check(/Waiting to start|Running since/.test(await ownerBuild.innerText()), 'the row says the build is waiting or running');
    check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'the owner rows do not scroll the page sideways');
    const limit = page.getByTestId('owner-upload-limit');
    check((await limit.innerText()).includes('16,200 of 20,000'), `Account warns that the upload limit is near (${JSON.stringify(await limit.innerText())})`);
    const backup = page.getByTestId('owner-backup');
    check(/(Today|Yesterday) \d\d:\d\d/.test(await backup.innerText()), `Account shows when the last backup was saved (${JSON.stringify(await backup.innerText())})`);
    check(await backup.locator('[data-night="saved"]').count() === 3, 'three nights have a copy');
    step(`day ${scheme}: the owner's "Get these first" list`);
    await page.setViewportSize({width: 375, height: 812});
    const first = page.getByTestId('owner-first');
    await first.getByTestId('owner-first-row').first().waitFor({timeout: 10000});
    const firstRows = first.getByTestId('owner-first-row');
    const lastSaved = () => JSON.stringify(JSON.parse(log.filter(r => r.method === 'POST' && r.path === '/day/admin/priority').at(-1)?.body?.toString('utf8') ?? '{}').areas);
    check(await firstRows.count() === 2, 'the list shows its two rows');
    const row0 = await firstRows.nth(0).innerText(), row1 = await firstRows.nth(1).innerText();
    if (manifest.areas) check(row0.includes('Högfjället') && row0.includes('SE'), `the first row has the area's real name and country (${JSON.stringify(row0)})`);
    check(row0.includes('Sun: done · Terrain shading: waiting'), `the first row says Sun: done (${JSON.stringify(row0)})`);
    check(row1.includes('x2') && row1.includes('Sun: waiting · Terrain shading: waiting'), `an unknown id shows raw, with its status (${JSON.stringify(row1)})`);
    check(await first.getByRole('button', {name: 'Move up', exact: true}).count() === 1, 'Move up is on the second row only');
    check(await firstRows.first().evaluate(e => e.getBoundingClientRect().height >= 44), 'a row is at least 44 px high');
    await first.getByRole('button', {name: 'Move up', exact: true}).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="owner-first-row"]')?.textContent?.includes('x2'), null, {timeout: 10000});
    check(lastSaved() === '["x2","0074cb1c4f19403be0ee5f830da0015c522e7509"]', `Move up saved the new order (${lastSaved()})`);
    await first.getByRole('button', {name: 'Remove', exact: true}).first().click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="owner-first-row"]').length === 1, null, {timeout: 10000});
    check(lastSaved() === '["0074cb1c4f19403be0ee5f830da0015c522e7509"]', `Remove saved the shorter list (${lastSaved()})`);
    // The add-area menu needs the site's European areas list.
    if (manifest.areas) {
        // The add-area menu opens inside the window although the search is the last thing in the sheet.
        const addBox = first.getByRole('combobox');
        await addBox.scrollIntoViewIfNeeded();
        await addBox.click();
        await addBox.pressSequentially('hogfjall');
        const hogOpt = page.getByRole('option', {name: 'Högfjället'});
        await hogOpt.waitFor({timeout: 10000});
        const ob = await hogOpt.boundingBox();
        const vp = page.viewportSize();
        check(ob && ob.y >= 0 && ob.y + ob.height <= vp.height && ob.x >= 0 && ob.x + ob.width <= vp.width, `the add menu's option lies inside the 375x812 window (${JSON.stringify(ob)})`);
        await addBox.fill('');
        await addBox.pressSequentially('orskog');
        await page.getByRole('option', {name: /Ørskogfjell/}).click();
        await page.waitForFunction(() => document.querySelectorAll('[data-testid="owner-first-row"]').length === 2, null, {timeout: 10000});
        check(lastSaved() === '["0074cb1c4f19403be0ee5f830da0015c522e7509","fd170acb29a116aee6dcda2cab111802c95ebcd8"]', `picking an area saved it at the end (${lastSaved()})`);

    }
    check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'the list does not scroll the page sideways');
    await shot('owner-tools');
    await acctBack();
    await acct.getByTestId('account-row-reports').click();
    await page.getByTestId('reports-sheet').getByTestId('reports-reported-row').first().waitFor({timeout: 10000});
    check(true, 'Reports to review opens the owner\'s reports sheet');

    check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'the page does not scroll sideways');
    await context.close();
    step(`day ${scheme}: ?review=1 opens the reports for the owner`);
    {
        const ctx = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'en-US', colorScheme: scheme, serviceWorkers: 'block'});
        await fakeDay(ctx);
        await ctx.addInitScript(() => localStorage.setItem('skimap.day.token', 'smoke-token'));
        const p2 = await ctx.newPage();
        p2.on('pageerror', e => errors.push(String(e)));
        await p2.goto(`${DAY_SITE}/?review=1#14/${KAPRUN[0]}/${KAPRUN[1]}`);
        await p2.getByTestId('reports-sheet').getByTestId('reports-reported-row').first().waitFor({timeout: 15000});
        check(true, '?review=1 opened the reports sheet');
        const u = new URL(p2.url());
        check(u.search === '' && u.hash.startsWith('#14/'), `the query is gone and the hash kept (${u.search}${u.hash})`);
        await ctx.close();
    }
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
}

/** A hidden list that names a descent's file takes that descent off the map. */
async function dayHiddenScenario(browser) {
    const size = {width: 390, height: 844};
    const open = async hidden => {
        const context = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'en-US', serviceWorkers: 'block'});
        await fakeDay(context, {hidden});
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(String(e)));
        await page.goto(`${DAY_SITE}/#14/${KAPRUN[0]}/${KAPRUN[1]}`);
        await mapReady(page);
        return {context, page, errors};
    };
    step('day hidden: a descent is drawn');
    let {context, page} = await open([]);
    const hit = await waitDescentPoint(page);
    check(hit, 'a descent is on screen at Kaprun');
    const rows = JSON.parse(fs.readFileSync(path.join(site, manifest.descents), 'utf8'));
    const file = rows.find(r => r.id === hit.d)?.file;
    check(file && file.endsWith('.gpx'), `the descent has a file (${file})`);
    check((await mapDescentIds(page)).includes(hit.d), 'the descent is in the rendered features while nothing is hidden');
    await context.close();
    step('day hidden: the hidden list takes it off');
    let errors;
    ({context, page, errors} = await open([file.replace(/\.gpx$/, '')]));
    let ids = [];
    for (let i = 0; i < 40; i++) {
        ids = await mapDescentIds(page);
        if (!ids.includes(hit.d)) break;
        await page.waitForTimeout(250);
    }
    check(!ids.includes(hit.d), `descent ${hit.d} (${file}) is not in the rendered features once its file is hidden`);
    check(ids.length > 0, 'other descents are still drawn');
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
}

/** A slope section in the hidden list of this map version is off the map and cannot be tapped. */
async function daySectionHiddenScenario(browser) {
    if (!segTarget) { console.log('  no segment in this site: the hidden section scenario is skipped'); return; }
    const open = async segments => {
        const context = await browser.newContext({viewport: {width: 375, height: 812}, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'en-US', serviceWorkers: 'block'});
        await fakeDay(context, {segments});
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(String(e)));
        await page.goto(`${DAY_SITE}/#17/${segTarget.c[1]}/${segTarget.c[0]}`);
        await mapReady(page);
        return {context, page, errors};
    };
    const drawn = page => page.evaluate(() => window.__map.queryRenderedFeatures({layers: ['segments-hit']}).map(f => f.properties.id));
    step('day hidden: the slope section is drawn before it is hidden');
    let {context, page} = await open(undefined);
    check(await segmentSpot(page, segTarget), `segment ${segTarget.id} is on the map while nothing is hidden`);
    await context.close();
    step('day hidden: a hidden slope section is off the map');
    let errors;
    ({context, page, errors} = await open({[manifest.version]: [segTarget.id]}));
    await page.waitForFunction(id => JSON.stringify(window.__map.getFilter('segments-hit') ?? null).includes(id), segTarget.id);
    await page.waitForFunction(() => window.__map.areTilesLoaded());
    check(!(await drawn(page)).includes(segTarget.id), `segment ${segTarget.id} is not among the tappable sections once hidden`);
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
}

/** A track row of the segment card: Show puts that track's descents on the map like a selected one. */
async function dayTrackShowScenario(browser) {
    if (!segTarget) { console.log('  no segment in this site: the track Show scenario is skipped'); return; }
    step('day track show: a segment card row highlights its track');
    const context = await browser.newContext({viewport: {width: 375, height: 812}, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'en-US', serviceWorkers: 'block'});
    await fakeDay(context);
    // Visitor-named tracks, so a report hides them on the map as it does for a visitor's ski day.
    await context.route('**/descents.json', async route => {
        const rows = await (await route.fetch()).json();
        for (const r of rows) r.file = `day-t${r.id}.gpx`;
        await route.fulfill({status: 200, contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify(rows)});
    });
    await context.addInitScript(t => localStorage.setItem('skimap.day.token', t), DAY_TOKEN);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    const [slon, slat] = segTarget.c;
    await page.goto(`${DAY_SITE}/#16/${slat.toFixed(5)}/${slon.toFixed(5)}`);
    await mapReady(page);
    const spot = await segmentSpot(page, segTarget);
    check(spot, `segment ${segTarget.id} is tappable`);
    const seg = page.getByTestId('segment-sheet');
    const rows = seg.getByTestId('seg-tracks');
    const tapped = await placeAt(page, spot);
    const open = async () => { const p = await spotOf(page, tapped); await tap(page, true, p.x, p.y); await seg.getByTestId('seg-scale').waitFor({timeout: 10000}); await rows.waitFor({timeout: 10000}); };
    const daysRow = rows.getByRole('button', {name: /^\d+ ski days? here/});
    const unfolded = async () => await daysRow.getAttribute('aria-expanded') === 'true';
    const filter = () => page.evaluate(() => window.__map.getFilter('descent-selected'));
    const none = ['==', ['get', 'd'], -1];
    // With reported descents the filter is wrapped as ['all', test, notHidden]; the test itself must be the empty one.
    const isNone = f => JSON.stringify(f[0] === 'all' ? f[1] : f) === JSON.stringify(none);
    const hideBtn = rows.getByRole('button', {name: 'Hide', exact: true});
    const showBtn = rows.getByRole('button', {name: 'Show', exact: true});
    await open();
    check(JSON.stringify(await filter()) === JSON.stringify(none), 'nothing is highlighted before Show');
    check(!(await unfolded()) && await showBtn.count() === 0, 'the ski days start in one closed row');
    check((await daysRow.boundingBox()).height >= 44, 'the row is at least 44 px high');
    // The person moved the map: a card that then grows (the row opens) leaves it there.
    await page.waitForTimeout(700);
    await touchDrag(page, 187, 200, 90, 300);
    await page.waitForTimeout(600);
    const moved = await center(page);
    await daysRow.click();
    await showBtn.first().waitFor({timeout: 5000});
    await page.waitForTimeout(500);
    check(metres(moved, await center(page)) < 0.5, 'opening the row leaves a map the person moved where it is');
    check(await unfolded() && new RegExp(`^${await showBtn.count()} ski day`).test((await daysRow.innerText()).trim()), 'the row counts its ski days');
    const nRows = await showBtn.count();
    check(nRows >= 1, 'every track row has a Show button');
    check(await rows.getByRole('button', {name: 'Report a problem'}).count() === nRows, 'every track row still has Report');
    await showBtn.first().click();
    await hideBtn.first().waitFor({timeout: 5000});
    const f = await filter();
    check(f[0] === 'in' && f[2][0] === 'literal' && f[2][1].length >= 1, `Show highlights that track's descents (got ${JSON.stringify(f)})`);
    // The shown track is drawn again on top: above every other track and the slope section shading.
    // The filter is set at once, the tiles draw it a frame or two later.
    await page.waitForFunction(() => window.__map.queryRenderedFeatures({layers: ['highlight-piste']}).length > 0, null, {timeout: 5000}).catch(() => {});
    const top = await page.evaluate(() => {
        const ids = window.__map.getStyle().layers.map(l => l.id);
        const above = ['pieces-piste', 'segments-dim', 'segment-selected', 'surface-wash']
            .filter(id => ids.includes(id)).every(id => ids.indexOf('highlight-piste') > ids.indexOf(id));
        return {above, filter: window.__map.getFilter('highlight-piste'),
            drawn: window.__map.queryRenderedFeatures({layers: ['highlight-piste']}).length};
    });
    check(top.above, 'the shown track is drawn above the other tracks and the slope section shading');
    check(JSON.stringify(top.filter).includes(JSON.stringify(f[2])), `the top layer lights the same descents (got ${JSON.stringify(top.filter)})`);
    check(top.drawn > 0, 'the shown track is on screen in the top layer');
    check(await hideBtn.count() === 1 && await hideBtn.first().getAttribute('aria-pressed') === 'true', 'the shown row reads Hide (pressed), and only it');
    if (nRows > 1) {
        await showBtn.first().click();
        await hideBtn.first().waitFor({timeout: 5000});
        const g = await filter();
        check(g[0] === 'in' && JSON.stringify(g) !== JSON.stringify(f) && await hideBtn.count() === 1, 'tapping another row switches the highlight');
    }
    // Report opens over the card; the highlight stays while it is open and is gone with the card.
    await rows.getByRole('button', {name: 'Report a problem'}).first().click();
    await page.getByTestId('report-sheet').waitFor({timeout: 5000});
    check((await filter())[0] === 'in', 'the highlight stays while the report sheet is open');
    await page.keyboard.press('Escape');
    await page.getByTestId('report-sheet').waitFor({state: 'detached', timeout: 5000});
    await hideBtn.first().waitFor({timeout: 5000});
    check((await filter())[0] === 'in', 'back on the card the track is still shown');
    check(await unfolded(), 'back on the card the row is still open');
    await hideBtn.first().click();
    await showBtn.first().waitFor({timeout: 5000});
    check(JSON.stringify(await filter()) === JSON.stringify(none), 'Hide clears the highlight');
    await showBtn.first().click();
    await hideBtn.first().waitFor({timeout: 5000});
    // Reporting the shown track hides its descents: nothing is left to light, and the rest must not dim.
    const shownIds = (await filter())[2][1].slice(0, 1);
    const dimmed = () => page.evaluate(() => JSON.stringify(window.__map.getPaintProperty('pieces-piste', 'line-opacity')).includes('case'));
    check(await dimmed(), 'while a track is shown the other descents are dimmed');
    // The steepness wash fades far back while a track is shown, so its lines show through a dark wash.
    const washTop = () => page.evaluate(() => window.__map.getLayer('surface-wash')
        ? [window.__map.getPaintProperty('surface-wash', 'raster-opacity')].flat().at(-1) : null);
    const washed = await washTop();
    check(washed === null || washed === 0.15, `while a track is shown the steepness wash fades back (got ${washed})`);
    await rows.getByRole('button', {name: 'Report a problem'}).first().click();
    await page.getByTestId('report-sheet').waitFor({timeout: 5000});
    await page.getByTestId('report-reason-gps_error').click();
    await page.getByRole('button', {name: 'Send report', exact: true}).click();
    await page.getByTestId('report-done').waitFor({timeout: 10000});
    await page.keyboard.press('Escape');
    await page.getByTestId('report-sheet').waitFor({state: 'detached', timeout: 5000});
    await page.waitForFunction(() => !JSON.stringify(window.__map.getPaintProperty('pieces-piste', 'line-opacity')).includes('case'), null, {timeout: 5000});
    const after = await filter();
    check(JSON.stringify(after[1]) === JSON.stringify(none) && JSON.stringify(after[2]).includes(String(shownIds[0])),
        `descent-selected matches nothing, the reported ids are only in the hidden part (got ${JSON.stringify(after)})`);
    check(!(await dimmed()), 'the other descents are not dimmed once the shown track is reported');
    { const w = await washTop(); check(w === null || w === 1, `the wash is back once nothing is shown (got ${w})`); }
    check(await hideBtn.count() === 0 && await showBtn.count() === nRows - 1, 'the reported row is no longer shown, and offers no Show');
    await page.goBack();
    await seg.waitFor({state: 'detached', timeout: 5000});
    check(isNone(await filter()), 'closing the card after a report: no highlight');
    check(!(await dimmed()), 'closing the card after a report: nothing dimmed');
    await open();
    check(!(await unfolded()), 'a card opened anew starts with the row closed');
    await daysRow.click();
    check(await hideBtn.count() === 0, 'reopened, no row is shown');
    check(await rows.getByRole('button', {name: 'Report a problem'}).count() === nRows - 1, 'the reported row says so and offers no second report');
    check(await showBtn.count() === nRows - 1, 'the reported row (all descents hidden) has no Show button');
    check(!(await dimmed()), 'nothing is dimmed with the card reopened');
    if (nRows > 1) {
        await showBtn.first().click();
        await hideBtn.first().waitFor({timeout: 5000});
        await daysRow.click();
        check(isNone(await filter()) && !(await unfolded()), 'closing the row takes its track off the map');
        await daysRow.click();
        await showBtn.first().click();
        await hideBtn.first().waitFor({timeout: 5000});
        { const f2 = await filter(); check((f2[0] === 'all' ? f2[1] : f2)[0] === 'in', `another row still shows (got ${JSON.stringify(f2)})`); };
        await page.goBack();
        await seg.waitFor({state: 'detached', timeout: 5000});
        check(isNone(await filter()), 'closing the card clears the highlight');
        check(!(await dimmed()), 'closing the card leaves nothing dimmed');
    }
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
}

/** Without a day address the app has no day row, no Report button and never touches the day server. */
async function dayOffScenario(browser) {
    step('day off: no day feature, no request');
    const context = await browser.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'en-US', serviceWorkers: 'block'});
    const seen = [];
    // Both the day address and a relative /day/... call on the site's own origin count: the build has no day address, so a stray call would be the latter.
    context.on('request', r => { if (/day\.invalid/.test(r.url()) || new URL(r.url()).pathname.startsWith('/day/')) seen.push(r.url()); });
    await context.route(`${DAY_API}/**`, route => route.abort());
    await context.route('**/descents.json', async route => {
        const rows = await (await route.fetch()).json();
        for (const r of rows) r.file = `day-t${r.id}.gpx`;
        await route.fulfill({status: 200, contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify(rows)});
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`${DAY_OFF_SITE}/#14/${KAPRUN[0]}/${KAPRUN[1]}`);
    await page.evaluate(t => localStorage.setItem('skimap.day.token', t), DAY_TOKEN);
    await page.reload();
    await mapReady(page);
    await page.getByRole('button', {name: 'More', exact: true}).click();
    await page.getByTestId('more-link').waitFor({timeout: 5000});
    check(await page.getByTestId('more-day').count() === 0 && await page.getByTestId('more-reports').count() === 0, 'no day or reports row in More');
    check(await page.getByTestId('bottom-day').count() === 0 && await page.getByTestId('account-button').count() === 0, 'no Add day tab or account button without a day server');
    check(!(await page.locator('body').innerText()).includes('Add your ski day'), 'the words "Add your ski day" are not on the page');
    await page.keyboard.press('Escape');
    const hit = await waitDescentPoint(page);
    check(hit, 'a descent is on screen at Kaprun');
    await tap(page, true, hit.x, hit.y);
    const card = page.getByTestId('descent-sheet');
    await card.getByText('Steepest').waitFor({timeout: 10000});
    check(await card.getByRole('button', {name: 'Report this ski day', exact: true}).count() === 0, 'a visitor-named descent has no Report button');
    await page.waitForTimeout(500);
    check(seen.length === 0, `no request to the day server (${seen.join(', ')})`);
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
}

async function dayScenario(browser) {
    fs.mkdirSync(DAY_SHOTS, {recursive: true});
    await dayFlow(browser, 'light');
    await dayFlow(browser, 'dark');
    await dayHiddenScenario(browser);
    await daySectionHiddenScenario(browser);
    await dayTrackShowScenario(browser);
    await dayOffScenario(browser);
    console.log(`OK add your day (screenshots in ${DAY_SHOTS})`);
}


// ---- Layout at real sizes ----------------------------------------------------------------------------------------
// Every window of the main-map chrome at 390, 640, 1024 and 1440 px: the page never scrolls, the key controls stay on
// the screen and clear of each other, and Esc and Back close the top window. Screenshots go to --out as layout-*.png.
const LAYOUT_SIZES = [{width: 390, height: 844}, {width: 640, height: 800}, {width: 1024, height: 768}, {width: 1440, height: 900}];

/** What the page looks like to the layout checks: page overflow and the rectangles of the key controls on screen. */
const layoutProbe = page => page.evaluate(() => {
    const se = document.scrollingElement;
    const visible = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const box = el => { const b = el.getBoundingClientRect(); return {l: b.left, r: b.right, t: b.top, b: b.bottom}; };
    const KEY = [
        ['top-bar', '[data-testid=top-bar] > *'],
        ['toolbar', '[data-testid=toolbar]'],
        ['legend', '[data-testid=legend]'],
        ['bottom-bar', '[data-testid=bottom-bar]'],
        ['route-card', '[data-testid=route-card]'],
        ['route-bar', '[data-testid=route-bar]'],
        ['panel', 'aside[role=dialog]'],
        ['popover', 'div[role=dialog]:not([aria-modal])'],
        ['sheet', 'section[role=dialog]'],
        ['credits', '.maplibregl-ctrl-attrib'],
    ];
    const keys = [];
    for (const [name, sel] of KEY) {
        [...document.querySelectorAll(sel)].filter(visible).forEach((el, i) => {
            const b = box(el);
            // A sheet as tall as the window (account, ski days) covers everything on purpose, with a scrim.
            keys.push({name: name === 'sheet' && b.b - b.t >= innerHeight * 0.9 ? `full${i ? i : ''}` : `${name}${i ? i : ''}`, ...b});
        });
    }
    // A modal window or a bottom sheet covers the map with a scrim: only the window itself must fit.
    const modal = [...document.querySelectorAll('[role=dialog][aria-modal=true]')].filter(visible).map(box);
    return {scrollW: se.scrollWidth, scrollH: se.scrollHeight, w: innerWidth, h: innerHeight, keys, modal};
});

/** No page scroll, every key control inside the window, none on top of another. `ignore` names the pairs that overlap by design:
 * a bottom sheet or a popover floats above the map's key and credits, and a full-height sheet covers everything. */
// LAYOUT_SURVEY=1 collects every failure of a run instead of stopping at the first, to see them all at once.
const surveyFails = [];
function softCheck(cond, what) {
    if (cond) return;
    if (!process.env.LAYOUT_SURVEY) throw new Error(`FAILED: ${what}`);
    surveyFails.push(what);
    console.log(`  FAIL ${what}`);
}

async function layoutCheck(page, what, ignore = [['sheet', 'legend'], ['sheet', 'credits'], ['sheet', 'bottom-bar'], ['full', ''], ['popover', 'legend'], ['popover', 'credits']]) {
    const p = await layoutProbe(page);
    softCheck(p.scrollW <= p.w && p.scrollH <= p.h, `${what}: the page does not scroll (${p.scrollW}x${p.scrollH} in ${p.w}x${p.h})`);
    for (const k of [...p.keys, ...p.modal.map((m, i) => ({name: `modal${i}`, ...m}))]) {
        softCheck(k.l >= -1 && k.t >= -1 && k.r <= p.w + 1 && k.b <= p.h + 1, `${what}: ${k.name} lies inside the window (${JSON.stringify(k)} in ${p.w}x${p.h})`);
    }
    const hit = (a, b) => a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1;
    for (let i = 0; i < p.keys.length; i++) {
        for (let j = i + 1; j < p.keys.length; j++) {
            const a = p.keys[i], b = p.keys[j];
            if (ignore.some(([x, y]) => (a.name.startsWith(x) && b.name.startsWith(y)) || (a.name.startsWith(y) && b.name.startsWith(x)))) continue;
            softCheck(!hit(a, b), `${what}: ${a.name} and ${b.name} do not overlap (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);
        }
    }
}

async function layoutScenario(browser) {
    const notOnSite = page => !page.url().startsWith(SITE.slice(0, 16));
    for (const size of LAYOUT_SIZES) {
      try {
        const phone = size.width < 640;
        const tag = `${size.width}x${size.height}`;
        const mk = async (extra = {}) => {
            const context = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'en-US', serviceWorkers: 'block', ...extra});
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', e => errors.push(String(e)));
            return {context, page, errors};
        };
        const shot = (page, what) => page.screenshot({path: path.join(out, `layout-${tag}-${what}.png`)});
        const hash = `#14/${KAPRUN[0]}/${KAPRUN[1]}`;
        const FRIENDS = /^(Ski with friends|Sharing with \d+)$/; // the window's title says how many are sharing once you share
        const closed = (page, name) => page.getByRole('dialog', {name, exact: typeof name === 'string'}).waitFor({state: 'detached', timeout: 5000});
        /** Closes the top window with Esc, or with the browser's Back, and checks the map is still there. */
        const close = async (page, name, how) => {
            await page.getByRole('dialog', {name, exact: typeof name === 'string'}).waitFor({timeout: 5000}); // it is really there first
            if (how === 'back') await page.goBack(); else await page.keyboard.press('Escape');
            await closed(page, name);
            check(!notOnSite(page) && await page.locator('canvas.maplibregl-canvas').isVisible(), `${tag}: ${how} closes "${name}" and stays on the map (${page.url()})`);
        };

        // The map alone, and Route (a card and sheet on a phone, a left panel from 640 px).
        step(`layout ${tag}: map and route`);
        {
            const {context, page, errors} = await mk();
            await page.goto(`${SITE}/${hash}`);
            await mapReady(page);
            await shot(page, 'map');
            await layoutCheck(page, `${tag} map`);
            if (manifest.routes) {
                await openRoute(page);
                await page.getByRole('dialog', {name: 'Plan a route'}).waitFor({timeout: 5000});
                await page.waitForTimeout(500);
                await shot(page, 'route');
                await layoutCheck(page, `${tag} route`);
                await close(page, 'Plan a route', 'esc');
                await openRoute(page);
                await page.getByRole('dialog', {name: 'Plan a route'}).waitFor({timeout: 5000});
                await close(page, 'Plan a route', 'back');
            }
            check(errors.length === 0, `${tag}: no page errors (${errors.join(' | ')})`);
            await context.close();
        }

        // Account (signed out, then in) and Your ski days, on the build with the day server.
        step(`layout ${tag}: account and ski days`);
        {
            const {context, page, errors} = await mk();
            await fakeDay(context);
            await page.goto(`${DAY_SITE}/${hash}`);
            await mapReady(page);
            await layoutCheck(page, `${tag} signed out`);
            await openAccount(page);
            await page.getByRole('dialog', {name: 'Sign in', exact: true}).waitFor({timeout: 5000});
            await page.waitForTimeout(500);
            await shot(page, 'account-signed-out');
            await layoutCheck(page, `${tag} account signed out`);
            await close(page, 'Sign in', 'esc');
            await page.evaluate(t => localStorage.setItem('skimap.day.token', t), DAY_TOKEN);
            await page.reload();
            await mapReady(page);
            await openAccount(page);
            const account = page.getByTestId(phone ? 'account-sheet' : 'account-window');
            await account.waitFor({timeout: 10000});
            const part = id => phone ? account.getByTestId(`account-row-${id}`) : account.getByRole('tab').filter({hasText: {signIn: 'Sign-in and account', site: 'Map and backups', limits: 'Limits today'}[id]});
            await part('site').getByText('1 problem').waitFor({timeout: 10000});
            await page.waitForTimeout(600);
            await shot(page, 'account-signed-in');
            await layoutCheck(page, `${tag} account signed in`);
            for (const [id, there] of [['signIn', 'account-signin-page'], ['limits', 'account-limits'], ['site', 'owner-first']]) {
                await part(id).click();
                await account.getByTestId(there).waitFor({timeout: 10000});
                await shot(page, `account-${id}`);
                await layoutCheck(page, `${tag} account ${id}`);
                if (phone) await page.goBack();
            }
            await close(page, 'Account', 'back');
            await openDay(page);
            await page.getByTestId(phone ? 'day-sheet' : 'day-window').waitFor({timeout: 5000});
            await page.waitForTimeout(600);
            await shot(page, 'days');
            await layoutCheck(page, `${tag} ski days`);
            await close(page, /^(Add your ski day|Your ski days)$/, 'esc');
            check(errors.length === 0, `${tag}: no page errors (${errors.join(' | ')})`);
            await context.close();
        }

        // Friends: the popover (a sheet on a phone), the panel while sharing, and both with Route.
        step(`layout ${tag}: friends`);
        {
            const {context, page, errors} = await mk({geolocation: {latitude: KAPRUN[0], longitude: KAPRUN[1]}, permissions: ['geolocation']});
            await fakeLive(context, 'AAAAAAAAAAAAAAAAAAAAAA', null);
            await page.goto(`${FAKE_LIVE_SITE}/${hash}`);
            await mapReady(page);
            await openFriends(page);
            const friends = page.getByRole('dialog', {name: FRIENDS});
            await friends.waitFor({timeout: 5000});
            await page.waitForTimeout(500);
            await shot(page, phone ? 'friends-sheet' : 'friends-popover');
            await layoutCheck(page, `${tag} friends, not sharing`);
            await close(page, FRIENDS, 'esc');
            await openFriends(page);
            await friends.waitFor({timeout: 5000});
            await close(page, FRIENDS, 'back');
            await openFriends(page);
            await friends.waitFor({timeout: 5000});
            await friends.getByLabel('Your name').fill('Bela');
            await friends.getByRole('button', {name: 'Share my location'}).click();
            await page.getByTestId(phone ? 'bottom-sharing-dot' : 'toolbar-sharing-dot').waitFor({timeout: 15000});
            await page.waitForTimeout(600);
            await shot(page, phone ? 'friends-sheet-sharing' : 'friends-panel');
            await layoutCheck(page, `${tag} friends, sharing`);
            await close(page, FRIENDS, 'esc');
            if (manifest.routes) {
                await openRoute(page);
                await page.getByRole('dialog', {name: 'Plan a route'}).waitFor({timeout: 5000});
                // The phone's bottom bar is gone while Route is open: its status line's group chip opens Friends.
                if (phone) await page.getByTestId('group-chip').click(); else await openFriends(page);
                await friends.waitFor({timeout: 5000});
                await page.waitForTimeout(600);
                await shot(page, 'route-and-friends');
                await layoutCheck(page, `${tag} route and friends`);
                // Esc closes the top window only: the friends window first.
                await page.keyboard.press('Escape');
                await closed(page, FRIENDS);
                await page.keyboard.press('Escape');
                await page.waitForTimeout(300);
                check(await page.getByRole('dialog').count() === 0, `${tag}: a second Esc closes the route window too`);
            }
            check(errors.length === 0, `${tag}: no page errors (${errors.join(' | ')})`);
            await context.close();
        }
        console.log(`OK layout ${tag}`);
      } catch (e) { // leave a picture of whatever was on screen
        let i = 0;
        for (const c of browser.contexts()) for (const pg of c.pages()) await pg.screenshot({path: path.join(out, `layout-${size.width}x${size.height}-FAIL${i++}.png`)}).catch(() => {});
        throw e;
      }
    }
    check(surveyFails.length === 0, `${surveyFails.length} layout checks failed`);
}

/** A tap as an iPhone sends it: the finger rolls a pixel or two, every such move reaches the page, and a page that
 *  cancels one gets no click, so a field stays without focus. (Chromium keeps moves this small to itself.) */
async function iosTap(page, locator, roll = 2) {
    return locator.evaluate((el, roll) => {
        const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        const target = document.elementFromPoint(x, y);
        const send = (type, dy) => {
            const at = new Touch({identifier: 1, target, clientX: x, clientY: y + dy});
            const live = type === 'touchend' ? [] : [at];
            return target.dispatchEvent(new TouchEvent(type, {bubbles: true, cancelable: true, touches: live, targetTouches: live, changedTouches: [at]}));
        };
        let click = send('touchstart', 0);
        for (let d = 1; d <= roll; d++) click = send('touchmove', d) && click;
        click = send('touchend', roll) && click;
        if (click) { target.focus(); target.click(); }
        return {click, hit: el === target || el.contains(target)};
    }, roll);
}

/** A finger held on the map as an iPhone sends it: it drifts a few pixels, and every such move reaches the page. */
async function iosHold(page, x, y, drift = 6) {
    await page.evaluate(async ([x, y, drift]) => {
        const target = document.elementFromPoint(x, y);
        const send = (type, d) => {
            const at = new Touch({identifier: 1, target, clientX: x + d, clientY: y}), live = type === 'touchend' ? [] : [at];
            target.dispatchEvent(new TouchEvent(type, {bubbles: true, cancelable: true, touches: live, targetTouches: live, changedTouches: [at]}));
        };
        send('touchstart', 0);
        for (let d = 1; d <= drift; d++) { await new Promise(r => setTimeout(r, 60)); send('touchmove', d); }
        await new Promise(r => setTimeout(r, 400));
        send('touchend', drift);
    }, [x, y, drift]);
}

/** Naming the group's meeting point on a phone: the field takes the tap, and what is typed stays while the group updates. */
async function meetNameScenario(browser) {
    const GROUP = 'AAAAAAAAAAAAAAAAAAAAAA';
    step('meet name: a finger that rolls a little still taps the field');
    const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, locale: 'en-US', serviceWorkers: 'block',
        permissions: ['geolocation'], geolocation: {latitude: KAPRUN[0], longitude: KAPRUN[1], accuracy: 10}});
    await fakeLive(context, GROUP, null);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`${FAKE_LIVE_SITE}/?group=${GROUP}#14/${KAPRUN[0]}/${KAPRUN[1]}`);
    await mapReady(page);
    const join = page.getByRole('dialog').first();
    await join.getByRole('textbox').fill('Bela');
    await join.getByRole('button', {name: 'Join and share my location', exact: true}).click();
    await page.getByTestId('group-chip').click();
    await page.getByRole('button', {name: 'Here: Meet where I am', exact: true}).click();
    const card = page.getByRole('dialog', {name: 'Meet here'});
    await card.waitFor({timeout: 10000});
    await page.waitForTimeout(500); // the sheet has slid in
    const field = card.getByRole('textbox');
    const tapped = await iosTap(page, field);
    check(tapped.hit, 'nothing lies over the name field');
    check(tapped.click, 'the sheet leaves such a tap alone');
    check(await field.evaluate(el => el === document.activeElement), 'the field has the keyboard');
    await page.keyboard.type('Gipfel');
    await page.waitForResponse(r => r.url().endsWith(`/g/${GROUP}`), {timeout: 20000}); // the group answers meanwhile
    await page.waitForTimeout(300);
    await page.keyboard.type('bahn');
    check(await field.inputValue() === 'Gipfelbahn', `the whole name is there (${await field.inputValue()})`);
    await page.screenshot({path: path.join(out, 'meet-name.png')});
    // A tap beside the sheet, to put the keyboard away, can open another sheet over this one.
    step('meet name: another sheet over it, and back');
    await page.getByTestId('group-chip').click();
    await card.waitFor({state: 'detached', timeout: 5000});
    await page.getByRole('dialog').getByRole('button', {name: 'Close', exact: true}).click();
    await card.waitFor({timeout: 5000});
    await field.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' top');
    check(await field.inputValue() === 'Gipfelbahn top', `the name is kept and can be typed on (${JSON.stringify(await field.inputValue())})`);
    step('meet name: the sheet still closes when it is pulled down');
    await iosTap(page, card.getByRole('heading', {name: 'Meet here'}), 200);
    await card.waitFor({state: 'detached', timeout: 5000});
    step('meet name: Set sends the name');
    await page.getByTestId('group-chip').click();
    await page.getByRole('button', {name: 'Here: Meet where I am', exact: true}).click();
    await field.fill('Gipfelbahn');
    const sent = page.waitForRequest(r => r.url().endsWith('/meet') && r.method() !== 'OPTIONS', {timeout: 10000});
    await card.getByRole('button', {name: 'Set meeting point', exact: true}).click();
    const label = (await sent).postDataJSON().label;
    check(label === 'Gipfelbahn', `the group gets the name (${label})`);
    await card.waitFor({state: 'detached', timeout: 5000});
    step('meet name: a tap on the map chooses the place');
    const chip = page.getByTestId('group-chip'), hint = page.getByTestId('meet-pick');
    const onMap = page.getByRole('button', {name: 'On map: Choose a meeting point on the map', exact: true});
    await chip.click();
    await onMap.click();
    await hint.waitFor({timeout: 5000});
    await page.waitForTimeout(400);
    await page.screenshot({path: path.join(out, 'meet-pick.png')});
    await hint.getByRole('button', {name: 'Cancel', exact: true}).click();
    check(await hint.count() === 0, 'Cancel ends the wait');
    check(await page.getByTestId('bottom-bar').isVisible(), 'and the bottom bar is back');
    await chip.click();
    await onMap.click();
    await hint.waitFor({timeout: 5000});
    const slope = await page.evaluate(() => { // a tap here would open a slope's card
        const m = window.__map;
        for (let y = 200; y < 440; y += 6) for (let x = 60; x < 320; x += 6) if (m.queryRenderedFeatures([x, y], {layers: ['descents-hit']}).length) return {x, y, at: m.unproject([x, y]).toArray()};
        return null;
    });
    check(slope, 'a slope is on the screen');
    await page.touchscreen.tap(slope.x, slope.y);
    await card.waitFor({timeout: 5000});
    check(await hint.count() === 0, 'the hint leaves with the tap');
    check(await page.getByRole('dialog').count() === 1, 'the tap opens no slope card');
    await page.waitForFunction(() => window.__map.querySourceFeatures('marker').length > 0, null, {timeout: 5000}); // the place is marked
    await page.waitForTimeout(400);
    await page.screenshot({path: path.join(out, 'meet-picked.png')});
    const chosen = page.waitForRequest(r => r.url().endsWith('/meet') && r.method() !== 'OPTIONS', {timeout: 10000});
    await card.getByRole('button', {name: 'Set meeting point', exact: true}).click();
    const to = (await chosen).postDataJSON();
    check(Math.abs(to.lon - slope.at[0]) < 1e-4 && Math.abs(to.lat - slope.at[1]) < 1e-4, `the group gets the tapped place (${to.lat}, ${to.lon})`);
    await card.waitFor({state: 'detached', timeout: 5000});
    check(await page.evaluate(async () => (await window.__map.getSource('marker').getData()).features.length) === 0, 'the mark leaves with the card');
    step('meet name: a held finger that drifts a little still drops a pin');
    await iosHold(page, 190, 420);
    await page.getByRole('dialog', {name: 'Dropped pin'}).waitFor({timeout: 5000});
    step('meet name: set from that pin, the map is free again');
    await page.getByRole('button', {name: 'Meet here', exact: true}).click();
    await card.waitFor({timeout: 5000});
    await card.getByRole('button', {name: 'Set meeting point', exact: true}).click();
    await card.waitFor({state: 'detached', timeout: 5000});
    await page.waitForTimeout(400);
    check(await page.getByRole('dialog').count() === 0, "the pin's card does not come back over the flag");
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
    console.log('OK meet name');
}

/** The first screen without a link: the recorded Alpine resorts are in view, clear of the key where it starts open. */
async function startScenario(browser) {
    for (const size of [{width: 390, height: 844}, {width: 1280, height: 800}]) {
        const phone = size.width < 640, tag = `${size.width}x${size.height}`;
        step(`start ${tag}: opens on the recorded Alpine resorts`);
        const {context, page, errors} = await freshContext(browser, size, phone);
        await page.goto(`${SITE}/`);
        await mapReady(page);
        const at = await page.evaluate(() => {
            const m = window.__map, key = document.querySelector('[data-testid=legend]').getBoundingClientRect();
            return {key: key.right, w: innerWidth, h: innerHeight, zoom: m.getZoom(),
                spots: [[12.69, 47.2], [10.32, 46.98]].map(c => { const p = m.project(c); return [p.x, p.y]; })};
        });
        await page.screenshot({path: path.join(out, `start-${tag}.png`)});
        for (const [x, y] of at.spots) {
            check(x > (phone ? 0 : at.key) && x < at.w && y > 0 && y < at.h, `${tag}: Kaprun and Ischgl are in view${phone ? '' : ', right of the key'} (${JSON.stringify(at)})`);
        }
        step(`start ${tag}: one way to the route planner`);
        check(await page.getByTestId('search-route').count() === (phone ? 0 : 1), `${tag}: ${phone ? 'no route button in the search bar' : 'the route button is in the search bar'}`);
        if (phone) {
            await page.getByTestId('bottom-route').click();
            await page.getByRole('dialog', {name: 'Plan a route'}).waitFor({timeout: 5000});
            check(true, `${tag}: Route in the bottom bar opens the planner`);
            await page.screenshot({path: path.join(out, `start-route-${tag}.png`)});
        }
        step(`start ${tag}: a link with a zoom like 12.5`);
        await page.goto('about:blank'); // a fresh opening: in the open app the address goes back to whole zooms
        await page.goto(`${SITE}/#12.5/47.2/12.69`);
        await mapReady(page);
        const linked = await page.evaluate(() => { const m = window.__map, c = m.getCenter(); return [m.getZoom() + 1, c.lat, c.lng]; });
        check(Math.abs(linked[0] - 12.5) < 0.01 && metres([linked[1], linked[2]], [47.2, 12.69]) < 50, `${tag}: #12.5/47.2/12.69 opens there (got ${linked})`);
        check(errors.length === 0, `${tag}: no page errors (${errors.join(' | ')})`);
        await context.close();
    }
    console.log('OK start');
}

/** The address a post gives (/?add=1): it opens the add sheet, and inside Facebook's own browser a note leads out. */
async function addLinkScenario(browser) {
    const facebook = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 [FBAN/FBIOS;FBAV/450.0.0.38.108]';
    for (const size of [{width: 375, height: 812}, {width: 1280, height: 800}]) {
        const phone = size.width < 640, tag = `${size.width}x${size.height}`;
        for (const userAgent of [undefined, facebook]) {
            const where = `addlink ${tag}${userAgent ? ' in Facebook' : ''}`;
            step(where);
            const context = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'hu-HU', serviceWorkers: 'block', userAgent});
            await context.grantPermissions(['clipboard-read', 'clipboard-write'], {origin: DAY_SITE});
            await fakeDay(context, {log: [], slow: {ms: 0}});
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', e => errors.push(String(e)));
            await page.goto(`${DAY_SITE}/?add=1&fbclid=x`);
            const sheet = page.getByTestId('day-sheet');
            await sheet.waitFor({timeout: 15000});
            check(new URL(page.url()).search === '', `${where}: the address is cleaned (${page.url()})`);
            check(await page.getByTestId('tour').count() === 0, `${where}: no tour over it`);
            const note = sheet.getByTestId('in-app-note');
            check(await note.count() === (userAgent ? 1 : 0), `${where}: the note is there only inside Facebook`);
            if (userAgent) {
                // both measured in one go: the sheet is still sliding up
                check(await note.evaluate(n => n.getBoundingClientRect().top < n.closest('[role=dialog]').querySelector('[data-testid="day-drop"]').getBoundingClientRect().top), `${where}: the note is above the file button`);
                await note.getByRole('button', {name: 'Link másolása', exact: true}).click();
                await note.getByText('Link másolva', {exact: true}).waitFor({timeout: 5000});
                check(await page.evaluate(() => navigator.clipboard.readText()) === 'https://siterkep.hu/?add=1', `${where}: the address is copied`);
            }
            await sheet.getByRole('button', {name: 'Honnan lesz fájlom a síelésről?', exact: true}).click();
            await sheet.getByText('GPX- vagy FIT-fájl kell, amelyben az időpontok is benne vannak.').waitFor({timeout: 5000});
            await page.screenshot({path: path.join(out, `addlink-${tag}${userAgent ? '-facebook' : ''}.png`)});
            await sheet.getByRole('button', {name: 'Bejelentkezés', exact: true}).click();
            await page.getByRole('button', {name: /Folytatás hozzáférési kulccsal/}).waitFor({timeout: 5000});
            check(await page.getByTestId('in-app-note').filter({visible: true}).count() >= (userAgent ? 1 : 0), `${where}: the sign-in says it too`);
            await page.waitForTimeout(400);
            await page.screenshot({path: path.join(out, `addlink-signin-${tag}${userAgent ? '-facebook' : ''}.png`)});
            check(errors.length === 0, `${where}: no page errors (${errors.join(' | ')})`);
            await context.close();
        }
    }
    console.log('OK addlink');
}

/** Android's Share menu: the files arrive as a form at /share-day, the service worker keeps them on the phone, and the app opens on them. */
async function shareScenario(browser) {
    const android = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Mobile Safari/537.36';
    step('share: the manifest, and a share with the app closed');
    const context = await browser.newContext({viewport: {width: 375, height: 812}, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'hu-HU', userAgent: android});
    const log = [];
    await fakeDay(context, {log, slow: {ms: 0}});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`${DAY_SITE}/`);
    await page.evaluate(() => navigator.serviceWorker.ready);
    const {errors: wrong, data} = await (await context.newCDPSession(page)).send('Page.getAppManifest');
    check(wrong.length === 0 && !!JSON.parse(data).share_target, `the browser takes the manifest (${JSON.stringify(wrong)})`);

    /** What Android does with a share: a form with the files, sent from outside the app. */
    const share = async files => {
        await page.goto('about:blank');
        await page.setContent(`<form method="post" enctype="multipart/form-data" action="${DAY_SITE}/share-day"><input type="file" name="recordings" multiple></form>`);
        await page.locator('input').setInputFiles(files);
        await page.evaluate(() => document.querySelector('form').submit());
        await page.getByTestId('day-sheet').waitFor({timeout: 15000});
        check(page.url().startsWith(`${DAY_SITE}/`) && new URL(page.url()).search === '', `the app opens with a clean address (${page.url()})`);
        check(await page.getByTestId('tour').count() === 0, 'no tour over it');
    };
    const sheet = page.getByTestId('day-sheet');
    await share([GPX_ONE_RUN]);
    await sheet.getByTestId('day-found').waitFor({timeout: 15000});
    check((await sheet.getByTestId('day-found').innerText()).startsWith('1 '), 'the shared day is shown as a preview');
    await page.waitForFunction(() => !!window.__map?.getLayer('day-preview-line'), null, {timeout: 15000});
    await page.waitForTimeout(600);
    await page.screenshot({path: path.join(out, 'share-preview.png')});
    check(log.filter(r => r.method === 'POST' && r.path === '/day/uploads').length === 0, 'nothing is sent before the person adds it');

    step('share: opening the app again does not offer the files again');
    await page.goto(`${DAY_SITE}/?add=shared`);
    await sheet.waitFor({timeout: 15000});
    await page.getByRole('status').getByText('A megosztott fájl nem érkezett meg. Válaszd ki itt.', {exact: true}).waitFor({state: 'attached', timeout: 5000});
    await sheet.getByRole('button', {name: 'Honnan lesz fájlom a síelésről?', exact: true}).click();
    await sheet.getByText('Az Android megosztás menüjéből', {exact: true}).waitFor({timeout: 5000});
    await page.waitForTimeout(400);
    await page.screenshot({path: path.join(out, 'share-help.png')});

    step('share: several files at once');
    await share([gpxFile('run.gpx', fs.readFileSync(GPX_ONE_RUN)), gpxFile('junk.gpx', 'not a recording')]);
    await sheet.getByText('Ebben a fájlban nem találunk nyomvonalat időpontokkal.').waitFor({timeout: 15000});
    await page.screenshot({path: path.join(out, 'share-two.png')});
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await context.close();
    console.log('OK share');
}

/** The tour of a first opening: every step points at its thing, it is gone for good once it ends, never comes with a link, and the menu starts it again. */
async function tourScenario(browser) {
    const TEXT = {'hu-HU': {start: 'Mutasd meg', next: 'Tovább', skip: 'Kihagyom', done: 'Kész', more: 'Menü'}, 'en-US': {start: 'Show me', next: 'Next', skip: 'Skip', done: 'Done', more: 'More'}};
    for (const size of [{width: 375, height: 667}, {width: 390, height: 844}, {width: 844, height: 390}, {width: 1280, height: 800}]) {
        const phone = size.width < 640, tag = `${size.width}x${size.height}`;
        for (const locale of ['hu-HU', 'en-US']) {
            step(`tour ${tag} ${locale}`);
            const words = TEXT[locale];
            const context = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale, newcomer: true, serviceWorkers: 'block'});
            await fakeDay(context, {log: [], slow: {ms: 0}});
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', e => errors.push(String(e)));
            const card = page.getByTestId('tour-card');
            const press = name => card.getByRole('button', {name, exact: true}).click();
            await page.goto(`${DAY_SITE}/`);
            await card.waitFor({timeout: 30000});
            await page.screenshot({path: path.join(out, `tour-${tag}-${locale}-0.png`)});
            const first = await card.evaluate(c => { const a = c.getBoundingClientRect(); return {inside: a.top >= 0 && a.bottom <= innerHeight, cut: c.scrollHeight > c.clientHeight + 1, small: [...c.querySelectorAll('button')].filter(e => e.getBoundingClientRect().height < 44).length}; });
            check(first.inside && !first.cut && first.small === 0, `${tag} ${locale}: the first card is whole (${JSON.stringify(first)})`);
            const [here, there] = locale === 'hu-HU' ? ['Magyar', 'English'] : ['English', 'Magyar'];
            await press(there);
            await card.getByRole('button', {name: TEXT[locale === 'hu-HU' ? 'en-US' : 'hu-HU'].start, exact: true}).waitFor({timeout: 5000});
            await press(here);
            await press(words.start);
            const seen = [];
            for (;;) {
                const id = await card.getAttribute('data-step');
                seen.push(id);
                await page.waitForTimeout(300); // the bright spot slides over
                const at = await page.evaluate(() => {
                    const c = document.querySelector('[data-testid=tour-card]'), s = document.querySelector('[data-testid=tour-spot]');
                    const a = c.getBoundingClientRect(), b = s && s.getBoundingClientRect();
                    return {spot: !!b, apart: !!b && (a.left >= b.right || b.left >= a.right || a.top >= b.bottom || b.top >= a.bottom),
                        inside: a.left >= 0 && a.top >= 0 && a.right <= innerWidth && a.bottom <= innerHeight, cut: c.scrollHeight > c.clientHeight + 1,
                        small: [...c.querySelectorAll('button')].filter(e => e.getBoundingClientRect().height < 44).length};
                });
                await page.screenshot({path: path.join(out, `tour-${tag}-${locale}-${seen.length}.png`)});
                check(at.spot && at.apart && at.inside && !at.cut && at.small === 0, `${tag} ${locale} ${id}: the card is whole, on the screen and beside what it shows (${JSON.stringify(at)})`);
                if (!await card.getByRole('button', {name: words.next, exact: true}).count()) break;
                await press(words.next);
            }
            // This build has no live group, so no Friends button either.
            check(seen.filter(s => s !== 'route').join() === 'search,colours,offline,day', `${tag} ${locale}: the steps are ${seen}`);
            await press(words.done);
            await card.waitFor({state: 'detached', timeout: 5000});
            await page.reload();
            await mapReady(page);
            check(await card.count() === 0, `${tag} ${locale}: it stays away after a reload`);
            if (!phone && manifest.routes) await openRoute(page); // its panel hides the search: the tour puts it away
            await page.getByRole('button', {name: words.more, exact: true}).click();
            await page.getByTestId('more-tour').click();
            await card.waitFor({timeout: 5000});
            check(await card.getAttribute('data-step') === 'search', `${tag} ${locale}: the menu starts it at the first step`);
            await page.goBack();
            await card.waitFor({state: 'detached', timeout: 5000});
            check(await page.getByRole('dialog').count() === 0 && page.url().startsWith(DAY_SITE), `${tag} ${locale}: Back ends the tour and stays on the map`);
            check(errors.length === 0, `${tag} ${locale}: no page errors (${errors.join(' | ')})`);
            await context.close();
        }
        step(`tour ${tag}: a link, then the sign-in`);
        const context = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'en-US', newcomer: true, serviceWorkers: 'block'});
        await fakeDay(context, {log: [], slow: {ms: 0}});
        const page = await context.newPage();
        await page.goto(`${DAY_SITE}/#14/${KAPRUN[0]}/${KAPRUN[1]}`);
        await mapReady(page);
        check(await page.getByTestId('tour').count() === 0, `${tag}: a link opens without the tour`);
        await page.goto('about:blank');
        await page.goto(`${DAY_SITE}/`);
        await page.getByTestId('tour-sign-in').click({timeout: 30000});
        await page.getByRole('button', {name: /Continue with a passkey/}).waitFor({timeout: 5000});
        check(await page.getByTestId('tour').count() === 0, `${tag}: the sign-in takes the tour's place`);
        await page.goBack();
        await page.getByRole('button', {name: /Continue with a passkey/}).waitFor({state: 'detached', timeout: 5000});
        check(await page.evaluate(() => localStorage.getItem('skimap.welcomed')) === '1', `${tag}: and it does not come back`);
        await context.close();
    }
    console.log('OK tour');
}

/** Slope and lift names: drawn, still there on a turned map, and each kind has a switch that is remembered. */
/** The names of the ski areas on the zoomed-out map: with the circles, and smaller for the areas without one. */
async function resortNamesScenario(browser) {
    if (!manifest.areas || !manifest.resorts) { console.log('skipped resort names: the site has no list of ski areas'); return; }
    const {context, page, errors} = await freshContext(browser, {width: 375, height: 812}, true);
    const lists = [];
    page.on('request', r => { if (r.url().endsWith('/areas.json')) lists.push(r.url()); });
    const seen = layer => page.evaluate(id => [...new Set(window.__map.queryRenderedFeatures({layers: [id]}).map(f => f.properties.label))], layer);
    const written = (layer, name) => page.waitForFunction(([id, name]) => window.__map.queryRenderedFeatures({layers: [id]}).some(f => f.properties.label === name),
        [layer, name], {timeout: 15000}).catch(() => check(false, `${name} is written by ${layer}`));

    step('resort names: a recorded area has its name at its circle');
    await view(page, 8, 47.71, 14.92);
    await written('ski-areas-names', 'Hochkar');
    check(lists.length === 0, `the list of the other areas waits for zoom 10 (got ${lists.length})`);

    // A place where a finger is on a slope or a track, `from` to `to` px from Hochkar's circle and off every name.
    const HOCHKAR = await page.evaluate(() => window.__map.querySourceFeatures('ski-areas').find(f => f.properties.label === 'Hochkar').geometry.coordinates);
    const slopeSpot = (from, to) => page.evaluate(([c, from, to]) => {
        const m = window.__map, o = m.project(c), runs = ['segments-hit', 'descents-hit', 'eu-runs-hit', 'eu-covered-hit'].filter(id => m.getLayer(id));
        const on = (p, layers) => m.queryRenderedFeatures(p, {layers}).length > 0;
        for (let r = from; r <= to; r++) for (let a = 0; a < 360; a += 10) {
            const p = [o.x + r * Math.cos(a * Math.PI / 180), o.y + r * Math.sin(a * Math.PI / 180)];
            if (on(p, runs) && !on(p, ['ski-areas-clusters', 'ski-areas-points', 'ski-areas-names', 'resort-names'])) return {x: p[0], y: p[1]};
        }
        return null;
    }, [HOCHKAR, from, to]);
    const cards = page.locator('[data-testid=segment-sheet], [data-testid=descent-sheet], [data-testid=estimate-sheet], [data-testid=lift-sheet]');

    step('resort names: a tap beside a circle goes to the area and not to the track under the finger');
    await view(page, 11, HOCHKAR[1], HOCHKAR[0]);
    await written('ski-areas-names', 'Hochkar');
    const beside = await slopeSpot(13, 19);
    check(beside, 'a slope lies beside the circle');
    await page.touchscreen.tap(beside.x, beside.y);
    await page.waitForFunction(() => window.__map.getZoom() > 12.9, null, {timeout: 10000}).catch(() => check(false, 'the tap goes to the area'));
    await mapReady(page);
    check(await cards.count() === 0, 'and no track is chosen');

    step('resort names: no track is chosen while zoomed out');
    await moveTo(page, 12.5, [HOCHKAR[1], HOCHKAR[0]]);
    const far = await slopeSpot(40, 150);
    check(far, 'a slope lies away from the circle');
    await page.touchscreen.tap(far.x, far.y);
    await page.waitForTimeout(1000);
    check(await cards.count() === 0 && Math.abs(await page.evaluate(() => window.__map.getZoom()) - 11.5) < 0.01, 'a tap on a slope opens nothing');
    await moveTo(page, 13, [HOCHKAR[1], HOCHKAR[0]]);
    const close = await slopeSpot(0, 150);
    check(close, 'a slope lies in the middle');
    await page.touchscreen.tap(close.x, close.y);
    await cards.first().waitFor({timeout: 10000}).catch(() => check(false, 'from zoom 13 on a tap opens the slope'));

    step('resort names: nearer, the other areas have one too');
    await view(page, 10, 47.62, 14.92);
    await page.waitForFunction(() => window.__map.queryRenderedFeatures({layers: ['resort-names']}).length > 0, null, {timeout: 15000})
        .catch(() => check(false, 'areas without a circle are named'));
    check(!(await seen('resort-names')).includes('Hochkar'), 'a recorded area is not named twice');
    await page.screenshot({path: path.join(out, 'resort-names.png')});

    step('resort names: a tap on one goes there');
    const other = await page.evaluate(() => {
        const m = window.__map;
        const {width, height} = m.getCanvas().getBoundingClientRect();
        const areas = m.queryRenderedFeatures({layers: ['resort-names']}).map(f => ({c: f.geometry.coordinates, p: m.project(f.geometry.coordinates)}));
        const free = areas.find(({p}) => p.x > 30 && p.x < width - 80 && p.y > 130 && p.y < height - 160);
        return free && {c: free.c, x: free.p.x, y: free.p.y};
    });
    check(other, 'an area without a circle stands in the open part of the map');
    await page.touchscreen.tap(other.x, other.y);
    await page.waitForFunction(() => window.__map.getZoom() > 12.9, null, {timeout: 10000}).catch(() => {});
    await mapReady(page);
    const at = await center(page);
    check(Math.abs(at[0] - other.c[1]) < 1e-2 && Math.abs(at[1] - other.c[0]) < 1e-2, `a tap on a name flies there (got ${at})`);

    step('resort names: gone among the slopes');
    check((await seen('resort-names')).length + (await seen('ski-areas-names')).length === 0, 'no name is left where the slopes are read');
    check(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
    await context.close();
    console.log('OK resort names 375x812');
}

async function namesScenario(browser) {
    const {PMTiles} = createRequire(import.meta.url)('pmtiles');
    const meta = manifest.europe ? await new PMTiles(`${TILES}/${manifest.europe}`).getMetadata() : null;
    if (!meta?.vector_layers?.some(l => l.id === 'names')) {
        console.log('skipped names: the site\'s tiles have no names layer');
        return;
    }
    const RUNS = ['run-names'];
    const LIFTS = ['lift-names', 'lift-lines'];
    for (const [name, size, phone] of [['phone', {width: 390, height: 844}, true], ['desktop', {width: 1280, height: 800}, false]]) {
        step(`names ${name}: drawn`);
        const {context, page, errors} = await freshContext(browser, size, phone);
        // among the glacier slopes above Kaprun, where both kinds are close together
        await view(page, 15, 47.1945, 12.679);
        const drawn = ids => page.waitForFunction(ids => ids.every(id => window.__map.queryRenderedFeatures({layers: [id]}).length > 0),
            ids, {timeout: 15000}).catch(() => check(false, `${ids.join(' and ')} drawn`));
        const count = ids => page.evaluate(ids => window.__map.queryRenderedFeatures({layers: ids}).length, ids);
        await drawn([...RUNS, ...LIFTS]);

        step(`names ${name}: turned`);
        await page.evaluate(() => window.__map.setBearing(120));
        await idle(page);
        await drawn([...RUNS, ...LIFTS]);
        await page.screenshot({path: path.join(out, `names-${name}.png`)});

        /** Flips one switch: in the phone's Layers sheet (closed again after), or in the laptop's legend panel. */
        const flip = async (label, on) => {
            const where = await openLayers(page);
            const sw = where.getByRole('switch', {name: label, exact: true});
            await sw.click();
            check(await sw.getAttribute('aria-checked') === String(on), `the ${label} switch reads ${on ? 'on' : 'off'}`);
            if (phone) {
                await page.keyboard.press('Escape');
                await where.waitFor({state: 'detached', timeout: 5000});
            }
            await idle(page);
        };
        for (const [label, mine, other] of [['Slope names', RUNS, LIFTS], ['Lift names', LIFTS, RUNS]]) {
            step(`names ${name}: ${label} off`);
            await flip(label, false);
            check(await count(mine) === 0, `${label} off: ${mine.join(' and ')} gone`);
            await drawn(other);
            await page.reload();
            await mapReady(page);
            await drawn(other);
            await idle(page);
            check(await count(mine) === 0, `${label} stays off after a reload`);
            await flip(label, true);
            await drawn([...RUNS, ...LIFTS]);
        }
        check(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
        await context.close();
        console.log(`OK names ${name} ${size.width}x${size.height}`);
    }
}

/** What is open at a ski area: the card, its list, the snow on the map and its switch. The live server's answer and the
 *  build's list are made up here, around a lift and a slope that the map has. */
/** Home at the top of a lift and the person at its bottom: they have to take it. */
async function homeScenario(browser) {
    if (!manifest.routes) { console.log('skipped home: the site has no routes'); return; }
    const net = JSON.parse(fs.readFileSync(path.join(site, manifest.routes), 'utf8'));
    const far = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos(a[0] * Math.PI / 180)) * 111195;
    const lifts = net.edges.filter(e => e[2] === 0).map(e => ({from: net.nodes[e[0]], to: net.nodes[e[1]]}))
        .map(l => ({from: [l.from[1], l.from[0]], to: [l.to[1], l.to[0]]})) // [lat, lon]
        .filter(l => far(l.from, KAPRUN) < 6000 && far(l.from, l.to) > 1200 && far(l.from, l.to) < 2500);
    check(lifts.length > 0, 'the network has a lift near Kaprun');
    const {from, to} = lifts[0], middle = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    const day = new Date(Date.now() - 86400e3).toISOString().slice(0, 10); // yesterday: a fix is then never too old
    const minutes = text => { const m = /(\d\d):(\d\d)/.exec(text); return m ? m[1] * 60 + +m[2] : null; };
    for (const [name, size, phone] of [['phone', {width: 375, height: 812}, true], ['desktop', {width: 1280, height: 800}, false]]) {
        const context = await browser.newContext({viewport: size, deviceScaleFactor: name === 'phone' ? 2 : 1, isMobile: phone, hasTouch: phone, locale: 'en-US', timezoneId: 'Europe/Vienna', serviceWorkers: 'block',
            geolocation: {latitude: from[0], longitude: from[1], accuracy: 10}, permissions: ['geolocation']});
        await context.route('https://api.open-meteo.com/**', route => route.abort());
        const page = await context.newPage(), errors = [];
        page.on('pageerror', e => errors.push(String(e)));
        await page.clock.install({time: new Date(`${day}T13:00:00Z`)}); // 14:00 at Kaprun
        await page.goto(`${SITE}/#13.5/${middle[0]}/${middle[1]}`);
        await mapReady(page);
        const button = page.getByTestId('home-button'), sheet = page.getByTestId('home-sheet');
        const at = async time => {
            await page.clock.setSystemTime(new Date(`${day}T${time}:00Z`));
            await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        };

        step(`home ${name}: mark it on the map`);
        check(await button.count() === 0, 'no button before there is a home');
        await page.getByRole('button', {name: 'More', exact: true}).click();
        await page.getByRole('button', {name: 'When to leave for home'}).click();
        await sheet.waitFor();
        await page.getByRole('button', {name: 'Mark it on the map', exact: true}).click();
        await page.getByText('Tap the place where you are staying').waitFor();
        await rested(page);
        await idle(page);
        const spot = await spotOf(page, to);
        await tap(page, phone, spot.x, spot.y);
        await page.getByTestId('home-mark').waitFor({timeout: 5000});

        step(`home ${name}: the button says when to leave`);
        await button.filter({hasText: /\d\d:\d\d/}).waitFor({timeout: 20000});
        const first = await button.innerText();
        check(/^≈15:\d[05]$/.test(first.trim()), `an estimate before 15:30 (${first})`);
        const box = await button.boundingBox(), locate = await page.getByTestId('locate').boundingBox();
        check(box.height >= 44 && box.y >= locate.y + locate.height && box.x >= 0 && box.x + box.width <= size.width, `under the location button, on the screen (${JSON.stringify([box, locate])})`);
        await page.waitForTimeout(300);
        await page.screenshot({path: path.join(out, `home-${name}-map.png`)});

        step(`home ${name}: the way home, and the time from the board`);
        await button.click();
        await page.getByTestId('home-headline').waitFor();
        check((await page.getByTestId('home-headline').innerText()).includes(first.trim()), 'the sheet says the same time');
        check(await page.getByTestId('home-lifts').locator('li').count() >= 1, 'with each lift');
        check(await page.getByTestId('home-estimate').isVisible(), 'and that it is an estimate');
        await rested(page);
        await idle(page);
        await page.screenshot({path: path.join(out, `home-${name}-sheet.png`)});
        const drawn = await page.evaluate(() => window.__map.querySourceFeatures('route').length);
        check(drawn > 0, 'the way is on the map');
        await page.getByLabel('Last ride on the board').fill('16:30');
        await page.waitForFunction(() => !document.querySelector('[data-testid=home-headline]').textContent.includes('≈'));
        const typed = await page.getByTestId('home-headline').innerText();
        check(minutes(typed) === minutes(first) + 60, `an hour later, no longer an estimate (${typed})`);
        await page.getByRole('dialog').getByRole('button', {name: 'Close'}).click();
        await sheet.waitFor({state: 'detached', timeout: 5000}).catch(async () => check(!await sheet.isVisible(), 'the sheet closes'));
        check(await page.evaluate(() => window.__map.querySourceFeatures('route').length) === 0, 'the way is off the map');

        step(`home ${name}: the card of a place says when to leave from there`);
        await page.evaluate(([la, lo]) => window.__map.jumpTo({center: [lo, la], zoom: 14, padding: {top: 0, bottom: 0, left: 0, right: 0}}), middle);
        await idle(page);
        const place = await spotOf(page, middle), row = page.getByTestId('home-row');
        await tap(page, phone, place.x, place.y);
        await row.filter({hasText: 'From here: '}).waitFor({timeout: 10000});
        check((await row.boundingBox()).height >= 44, 'a line of its own');
        console.log(`  ${(await row.innerText()).replace(/\s+/g, ' ')}`);
        await page.waitForTimeout(700);
        await page.screenshot({path: path.join(out, `home-${name}-card.png`)});
        await page.getByRole('dialog').getByRole('button', {name: 'Close'}).click();

        step(`home ${name}: orange, red, too late`);
        const leaveAt = minutes(typed), utc = m => `${String(Math.floor((m - 60) / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
        for (const [m, state] of [[leaveAt - 40, 'calm'], [leaveAt - 20, 'soon'], [leaveAt + 6, 'bad'], [16 * 60 + 50, 'bad']]) {
            await at(utc(m));
            await page.waitForFunction(want => document.querySelector('[data-testid=home-button]')?.dataset.state === want, state, {timeout: 5000}).catch(() => { throw new Error(`the button is ${state} at ${m} minutes`); });
        }
        check(/Too late/.test(await button.innerText()), 'after the last ride it is too late');
        await button.click();
        await page.getByText('The last lift home has probably gone').first().waitFor();
        await page.getByRole('button', {name: 'Show the way with lifts'}).waitFor();
        await page.waitForTimeout(700);
        await page.screenshot({path: path.join(out, `home-${name}-late.png`)});
        await page.getByRole('dialog').getByRole('button', {name: 'Close'}).click();
        await at('13:00');

        step(`home ${name}: Start plans that way, and the home can go`);
        await button.filter({hasText: /\d\d:\d\d/}).waitFor();
        await button.click();
        await page.getByRole('button', {name: 'Start', exact: true}).click();
        await page.getByTestId('follow-bar').waitFor({timeout: 15000}); // the position is known, so it sets off at once
        await page.screenshot({path: path.join(out, `home-${name}-start.png`)});
        await page.getByRole('button', {name: 'End route', exact: true}).click();
        await page.reload();
        await mapReady(page);
        await button.filter({hasText: /\d\d:\d\d/}).waitFor({timeout: 20000});
        check(await page.evaluate(() => Object.keys(localStorage).some(k => k === 'skimap.home')), 'the home stays on the phone');
        await button.click();
        await page.getByRole('button', {name: 'I am not staying here any more'}).click();
        await button.waitFor({state: 'detached', timeout: 5000});
        check(await page.getByTestId('home-mark').count() === 0, 'its mark is gone too');
        check(errors.length === 0, `no page errors (${errors})`);
        await context.close();
    }
}

/** At Piancavallo the map has the lower half of slope 10 where the resort has 11: with 10, 12 and 13 closed nothing leads down from Tremol 1, though it runs. */
async function homeClosedScenario(browser) {
    const area = manifest.areas && JSON.parse(fs.readFileSync(path.join(site, manifest.areas), 'utf8')).areas.find(a => a.slug === 'piancavallo');
    const ties = area?.status && JSON.parse(fs.readFileSync(path.join(site, `status/${area.status}.json`), 'utf8')).resorts.find(r => r.key === 'it/piancavallo');
    if (!ties || !Object.keys(ties.lifts).some(n => n.includes('Tremol 1'))) { console.log('skipped home over closed slopes: the site has no Piancavallo'); return; }
    const TOP = {latitude: 46.10955, longitude: 12.49824, accuracy: 8}, day = new Date(Date.now() - 86400e3).toISOString().slice(0, 10);
    const context = await browser.newContext({viewport: {width: 375, height: 740}, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-US', timezoneId: 'Europe/Rome', serviceWorkers: 'block', geolocation: TOP, permissions: ['geolocation']});
    await context.route('https://api.open-meteo.com/**', route => route.abort());
    let shutLifts = /Tremol 2|Sauc/;
    await context.route(`${LIVE_ADDRESS}/status?**`, route => route.fulfill({contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'},
        body: JSON.stringify({open: 'open', at: `${day}T10:30:00+01:00`, lifts: [9, 14], slopes: [8, 26], credit: [],
            l: Object.keys(ties.lifts).map(n => [n, 'chairlift', shutLifts.test(n) ? 'c' : 'o']), r: Object.keys(ties.slopes).map(n => [n, 'easy', /^(6|11) /.test(n) ? 'o' : 'c'])})}));
    await context.addInitScript(() => localStorage.setItem('skimap.home', JSON.stringify({at: [46.109, 12.5178], label: null})));
    const page = await context.newPage(), errors = [], button = page.getByTestId('home-button'), closed = page.getByTestId('home-closed');
    page.on('pageerror', e => errors.push(String(e)));
    await page.clock.install({time: new Date(`${day}T12:00:00Z`)});
    await page.goto(`${FAKE_LIVE_SITE}/#14.5/46.107/12.505`);
    await mapReady(page);

    step('home over closed slopes: a lift that runs must have a way down');
    await button.filter({hasText: /≈\d\d:\d\d/}).waitFor({timeout: 20000});
    await button.click();
    await closed.waitFor();
    const says = await closed.innerText();
    check(/10/.test(says) && /13/.test(says) && !/12/.test(says) && /Tremol 1 is running/.test(says), `it names the closed slopes and the lift (${says})`);
    await page.waitForTimeout(800);
    await page.screenshot({path: path.join(out, 'home-closed-sheet.png')});
    await page.getByRole('button', {name: 'Start', exact: true}).click();
    await page.getByTestId('follow-bar').waitFor({timeout: 15000});
    await page.waitForTimeout(800);
    await page.screenshot({path: path.join(out, 'home-closed-start.png')});
    await page.getByRole('button', {name: 'End route', exact: true}).click();

    step('home over closed slopes: not while that lift is closed too');
    shutLifts = /Tremol|Sauc/;
    await page.clock.setSystemTime(new Date(`${day}T12:15:00Z`)); // an answer is kept for ten minutes
    await page.reload();
    await mapReady(page);
    await button.filter({hasText: '?'}).waitFor({timeout: 20000});
    check(errors.length === 0, `no page errors (${errors})`);
    await context.close();
}

async function statusScenario(browser) {
    /** A lift of the map with a place about the middle of its line that is on the screen, clear of the windows, with no slope under a finger. */
    const bareLift = (page, id = null) => page.evaluate(want => {
        const map = window.__map, {clientWidth: w, clientHeight: h} = map.getContainer();
        const slopes = ['segments-hit', 'eu-pieces', 'lift-names'].filter(l => map.getLayer(l));
        for (const f of map.queryRenderedFeatures({layers: ['lift-lines']}).filter(f => want === null || f.properties.id === want)) {
            for (const line of f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates) for (let i = 1; i < line.length; i++) for (let k = 6; k <= 14; k++) {
                const {x, y} = map.project([0, 1].map(j => line[i - 1][j] + (line[i][j] - line[i - 1][j]) * k / 20));
                if (x < 40 || x > w - (w < 640 ? 80 : 460) || y < 220 || y > (w < 640 ? h / 2 + 60 : h - 150)) continue;
                if (!map.queryRenderedFeatures([[x - 5, y - 5], [x + 5, y + 5]], {layers: slopes}).length) return {id: f.properties.id, name: f.properties.name, x, y};
            }
        }
        return null;
    }, id);
    const rows = manifest.areas ? JSON.parse(fs.readFileSync(path.join(site, manifest.areas), 'utf8')) : null;
    const area = rows?.areas.find(a => /Kitzsteinhorn/.test(a.name ?? ''));
    if (!area || !manifest.europe) {
        console.log('skipped status: the site has no list of areas, or no official runs');
        return;
    }
    const hasRoutesHere = !!manifest.routes, liftEnds = new Map();
    if (hasRoutesHere) {
        const net = JSON.parse(fs.readFileSync(path.join(site, manifest.routes), 'utf8'));
        for (const e of net.edges) if (e[2] === 0) liftEnds.set(net.runs[e[6]][0], [...liftEnds.get(net.runs[e[6]][0]) ?? [], net.nodes[e[0]]]);
    }
    const VEIL = ['closed-runs', 'closed-covered', 'closed-lifts'];
    const open = async (page, lines) => {
        await page.goto('about:blank');
        await page.goto(`${FAKE_LIVE_SITE}/${lines ? `#14.5/${lines.at[1]}/${lines.at[0]}` : `?terep=${area.slug}`}`);
        await mapReady(page);
    };
    // the report is of midday at the resort, whatever time it is here
    const shift = 12 - new Date().getUTCHours();
    const at = days => `${new Date(Date.now() + shift * 3600e3 - days * 86400e3).toISOString().slice(0, 19)}${shift < 0 ? '-' : '+'}${String(Math.abs(shift)).padStart(2, '0')}:00`;
    let lines = null;
    for (const [name, size, phone] of [['phone', {width: 375, height: 812}, true], ['desktop', {width: 1280, height: 800}, false]]) {
        const context = await browser.newContext({viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'en-US', serviceWorkers: 'block'});
        const reply = (glob, json) => context.route(glob, route => route.fulfill({contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify(json())}));
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(String(e)));
        await context.route('https://api.open-meteo.com/**', route => route.abort());
        if (!lines) {
            step('status: a lift and a slope of the map');
            await page.goto(`${SITE}/#14.5/47.1945/12.679`);
            await mapReady(page);
            await idle(page);
            lines = await page.evaluate(() => {
                const all = window.__map.querySourceFeatures('europe', {sourceLayer: 'names'}).filter(f => f.properties.id);
                const run = window.__map.querySourceFeatures('europe', {sourceLayer: 'eu_covered'}).concat(window.__map.querySourceFeatures('europe', {sourceLayer: 'eu_runs'})).find(f => f.properties.id);
                return run ? {run: run.properties.id, at: [12.679, 47.1945]} : null;
            });
            const lift = await bareLift(page);
            lines = lines && lift && {...lines, lift: lift.id, name: lift.name};
            check(lines, 'the map has a lift and a slope at Kaprun');
        }
        let days = 0, down = false;
        await reply('**/areas.json', () => ({...rows, areas: rows.areas.map(a => a.id === area.id ? {...a, status: 'smoke'} : {...a, status: undefined})}));
        await reply('**/status/smoke.json', () => ({format: 1, resorts: [{key: 'at/smoke', name: 'Smoke', site: 'https://example.com/',
            lifts: {Gipfelbahn: [lines.lift.slice(0, 10)]}, slopes: {'Piste 1': [lines.run.slice(0, 10)]}, spots: {Gipfelbahn: lines.at}, hours: {}}]}));
        await context.route(`${LIVE_ADDRESS}/status?**`, route => down ? route.fulfill({status: 503, body: ''}) : route.fulfill({
            contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'},
            body: JSON.stringify({open: 'open', at: at(days), lifts: [1, 2], slopes: [0, 1], credit: ['https://example.com/'],
                l: [['Gipfelbahn', 'gondola', 'c'], ['Talbahn', 'chairlift', 'o']], r: [['Piste 1', 'easy', 'c']]})}));

        step(`status ${name}: the card says what is open`);
        await open(page);
        const tile = page.getByTestId('board-lifts'), button = tile.getByRole('button').first(), signs = tile.getByTestId('sign');
        await tile.waitFor({timeout: 20000});
        const says = (await button.innerText()).replace(/\s+/g, ' ');
        check(/^Lifts 1 of 2 open Closed: Gipfelbahn$/.test(says), `how much is open (${says})`);
        check(/0 of 1 open/.test(await page.getByTestId('board-slopes').innerText()), 'of the slopes too');
        check(/^Reported today at 1[23]:\d\d\. Source: LiftRadar, example\.com/.test(await page.getByTestId('resort-source').innerText()), 'when that was reported, and by whom');
        check((await button.boundingBox()).height >= 44 && await signs.count() === 0, 'a closed tile, easy to hit');
        await button.click();
        check(await signs.first().getAttribute('aria-label') === 'Gipfelbahn, Closed', 'a sign says its state');
        await tile.getByRole('radio', {name: 'Chair'}).click();
        check(await signs.first().getAttribute('aria-label') === 'Talbahn, Open', 'one kind at a time');
        await tile.getByRole('radio', {name: 'Cabin'}).click();
        await signs.first().click();
        check(await page.getByTestId('resort-sheet').evaluate(e => e.scrollWidth <= e.clientWidth), 'the signs fit their width');
        await page.screenshot({path: path.join(out, `status-${name}-card.png`)});
        await tile.getByRole('button', {name: 'Show on the map'}).click();
        await page.getByTestId('lift-sheet').getByText(/^Closed, as/).waitFor({timeout: 5000});
        await page.goBack();
        await tile.getByTestId('sign-about').waitFor({timeout: 5000});

        step(`status ${name}: snow over what is closed, and its switch`);
        await open(page, lines);
        const veiled = () => page.evaluate(ids => ids.map(id => window.__map.getLayer(id)?.visibility === 'none' ? 0 : window.__map.queryRenderedFeatures({layers: [id]}).length), VEIL);
        let got = [0, 0, 0];
        for (let i = 0; i < 40 && !(got[0] + got[1] > 0 && got[2] > 0); i++) { await page.waitForTimeout(250); got = await veiled(); }
        check(got[0] + got[1] > 0 && got[2] > 0, `the closed slope and lift are faint (got ${got})`);
        await page.screenshot({path: path.join(out, `status-${name}-map.png`)});
        const where = await openLayers(page);
        const sw = where.getByRole('switch', {name: 'Fade what is closed', exact: true});
        check((await sw.boundingBox()).height >= 44 && await sw.getAttribute('aria-checked') === 'true', 'the switch is on, and easy to hit');
        check(await where.getByTestId('key-closed').isVisible(), 'the key says what faint means');
        await sw.click();
        await idle(page);
        got = await veiled();
        check(got.every(n => n === 0), `switched off, nothing is faint (got ${got})`);
        await sw.click();

        step(`status ${name}: the card of a faint lift says why, and takes "It is open"`);
        await open(page, lines);
        for (let i = 0; i < 40 && !(await veiled())[2]; i++) await page.waitForTimeout(250);
        await idle(page);
        const spot = await bareLift(page, lines.lift);
        check(spot, 'the lift has a bare place on the screen');
        const place = await placeAt(page, spot);
        await tap(page, phone, spot.x, spot.y);
        const card = page.getByRole('dialog', {name: lines.name, exact: true});
        await card.waitFor({timeout: 5000});
        const words = (await card.getByTestId('lift-sheet').innerText()).replace(/\s+/g, ' ');
        check(/^Gondola Closed, as of 1[23]:\d\d It is open That is why it is faint on the map\.( I am staying here)?$/.test(words), `the card says why (${words})`);
        const opens = card.getByRole('button', {name: 'It is open'});
        check((await opens.boundingBox()).height >= 36, 'the button is easy to hit');
        await rested(page);
        await idle(page);
        check((await veiled())[2] === 0, 'the lift shows in full while its card is open');
        const now = await spotOf(page, place), top = (await card.boundingBox()).y;
        check(!phone || now.y < top, `the tapped place stays above the card (${JSON.stringify(now)}, ${top})`);
        await page.screenshot({path: path.join(out, `status-${name}-lift.png`)});
        await opens.click();
        await card.getByText('You marked it open for today').waitFor({timeout: 5000});
        check(await card.getByText('That is why it is faint on the map.').count() === 0, 'it is not faint any more');
        await card.getByRole('button', {name: 'Undo'}).click();
        await card.getByText('That is why it is faint on the map.').waitFor({timeout: 5000});
        await opens.click();
        await card.getByRole('button', {name: 'Close'}).click();
        await card.waitFor({state: 'detached', timeout: 5000});
        await idle(page);
        check((await veiled())[2] === 0, 'closing the card does not make it faint again');
        const label = await page.evaluate(() => {
            const map = window.__map, {clientWidth: w, clientHeight: h} = map.getContainer();
            for (const on of [true, false]) for (let y = 220; y < h - 200; y += 4) for (let x = 20; x < w - (w < 640 ? 80 : 460); x += 4) {
                const f = map.queryRenderedFeatures([x, y], {layers: ['lift-names']})[0];
                if (f && (!on || map.queryRenderedFeatures([x, y], {layers: ['segments-hit']}).length)) return {x, y, on, name: f.properties.name};
            }
            return null;
        });
        check(label, 'the name of a lift is on the screen');
        console.log(`  the name of a lift${label.on ? ', on a slope' : ''}: ${label.name}`);
        await tap(page, phone, label.x, label.y);
        await page.getByRole('dialog', {name: label.name, exact: true}).getByTestId('lift-sheet').waitFor({timeout: 5000});

        step(`status ${name}: a report of yesterday says so and marks nothing; without the server the last one stays`);
        for (const [what, set] of [['yesterday', () => { days = 1; }], ['no server', () => { down = true; }]]) {
            set();
            // the kept answer is good for ten minutes: make it older, or drop it
            await page.evaluate(old => {
                for (const k of Object.keys(localStorage).filter(k => k.startsWith('skimap.status:'))) {
                    localStorage.setItem(k, localStorage.getItem(k).replace(/^\{"t":\d+/, `{"t":${old}`));
                }
            }, Date.now() - 3600e3);
            await open(page);
            await tile.waitFor({timeout: 20000});
            const line = await button.innerText();
            check(/^Lifts, yesterday at 1[23]:\d\d/.test(line), `${what}: the tile names the day (${line})`);
        }
        await open(page, lines);
        await page.waitForTimeout(2000);
        got = await veiled();
        check(got.every(n => n === 0), `yesterday's report marks nothing (got ${got})`);
        const old = await bareLift(page, lines.lift);
        await tap(page, phone, old.x, old.y);
        await card.waitFor({timeout: 5000});
        const said = (await card.getByTestId('lift-sheet').innerText()).replace(/\s+/g, ' ');
        check(/^Gondola Yesterday at 1[23]:\d\d: closed( I am staying here)?$/.test(said), `the card gives the day, and does not call it faint (${said})`);
        if (hasRoutesHere) {
            await card.getByRole('button', {name: 'Route here'}).click();
            await page.getByRole('button', {name: lines.name}).first().waitFor({timeout: 30000});
            const goal = await page.waitForFunction(() => window.__map.getSource('pins')?._data?.geojson?.features ?? window.__map.getSource('pins')?._data?.features, null, {timeout: 5000}).then(h => h.jsonValue());
            const [x, y] = goal.at(-1).geometry.coordinates;
            const ends = liftEnds.get(lines.name) ?? [];
            check(ends.some(([lon, lat]) => Math.hypot(lon - x, lat - y) < 1e-4), `the way leads to the bottom station (${[x, y]}, ${JSON.stringify(ends)})`);
        }
        check(errors.length === 0, `no page errors (${errors.join('; ')})`);
        await context.close();
        console.log(`OK status ${name} ${size.width}x${size.height}`);
        if (manifest.routes) await statusRouteScenario(browser, area, rows, name, size, phone);
    }
}

/** A route keeps off the lift that is reported closed, until the person says that it is open. The route file gets the names of
 *  its lines here: the site can be from before they were in it. */
async function statusRouteScenario(browser, area, rows, name, size, phone) {
    const routes = JSON.parse(fs.readFileSync(path.join(site, manifest.routes), 'utf8'));
    const line = run => `r${String(run).padStart(9, '0')}`;
    routes.lines = routes.runs.map((_, i) => line(i));
    routes.edges = routes.edges.map(e => e[2] === 2 ? e : [...e.slice(0, 8), [e[6]]]);
    const context = await browser.newContext({viewport: size, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone, locale: 'en-US', serviceWorkers: 'block'});
    const reply = (glob, json) => context.route(glob, route => route.fulfill({contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify(json())}));
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    const noon = new Date(); noon.setHours(12, 0, 0, 0);
    await page.clock.setFixedTime(noon);
    await context.route('https://api.open-meteo.com/**', route => route.abort());
    let closed = [];
    await reply('**/routes.json', () => routes);
    await reply('**/areas.json', () => ({...rows, areas: rows.areas.map(a => ({...a, status: a.id === area.id ? 'smoke' : undefined}))}));
    await reply('**/status/smoke.json', () => ({format: 1, resorts: [{key: 'at/smoke', name: 'Smoke', site: '', lifts: Object.fromEntries(closed.map(c => [c, [line(c)]])), slopes: {}, hours: {}}]}));
    const at = `${noon.toISOString().slice(0, 10)}T11:40:00+00:00`;
    await context.route(`${LIVE_ADDRESS}/status?**`, route => route.fulfill({contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'},
        body: JSON.stringify({open: 'open', at, lifts: [1, 2], slopes: null, credit: [], l: closed.map(c => [String(c), 'gondola', 'c']), r: []})}));
    const sheet = page.getByRole('dialog', {name: 'Plan a route'}), box = page.getByTestId('route-reports');
    const steps = async () => (await sheet.locator('ol li').allInnerTexts()).map(t => t.replace(/\s+/g, ' '));
    const go = async () => {
        await page.evaluate(() => localStorage.clear()).catch(() => {});
        await page.goto('about:blank');
        await page.goto(`${FAKE_LIVE_SITE}/?from=${WAYS.to}&to=${WAYS.from}&mode=fastest`); // back up to the glacier
        await planned(sheet, 30000);
        if (phone && closed.length === 1) {
            await sheet.getByText(/^Closed, so left out: /).waitFor({timeout: 20000});
            await idle(page);
            await page.screenshot({path: path.join(out, `status-route-${name}-small.png`)});
        }
        if (phone) await sheet.locator('button[aria-expanded=false]').first().click();
        await sheet.locator('ol li').first().waitFor();
    };

    step(`status route ${name}: without reports there is nothing about them`);
    await go();
    await idle(page);
    const plain = await steps(), first = plain.find(t => / board \d\d:\d\d/.test(t));
    check(first, `the way takes a lift (${plain})`);
    check(await box.count() === 0 && await sheet.getByRole('switch', {name: 'Use live status'}).count() === 0, 'no box and no switch');
    const lift = first.split(' board ')[0].replace(/, down$/, '');
    const near = routes.edges.filter(e => e[2] === 0 && routes.runs[e[6]][0] === lift).map(e => e[6]);
    check(near.length > 0, `the lift is in the route file (${lift})`);

    step(`status route ${name}: left out, and taken after "It is open"`);
    closed = [...new Set(near)];
    await go();
    await box.waitFor({timeout: 20000});
    check((await box.innerText()).includes('Left out, reported closed') && (await box.innerText()).includes(lift), `the box names the lift (${await box.innerText()})`);
    check(!(await steps()).some(t => t.startsWith(`${lift} board`)), 'the way does not take it');
    await box.scrollIntoViewIfNeeded();
    await idle(page);
    await page.screenshot({path: path.join(out, `status-route-${name}-out.png`)});
    const open = box.getByRole('button', {name: `${lift}: It is open`}), b = await open.boundingBox();
    check(b.height >= 44 && b.x + b.width <= size.width, `the button is a large target on the screen (${JSON.stringify(b)})`);
    await open.click();
    await box.getByText('You marked it open for today').waitFor({timeout: 5000});
    check((await steps()).some(t => t.startsWith(`${lift} board`)), 'the way takes it again');
    await page.screenshot({path: path.join(out, `status-route-${name}-open.png`)});
    await box.getByRole('button', {name: `${lift}: Undo`}).click();
    await box.getByText('Left out, reported closed').waitFor({timeout: 5000});

    step(`status route ${name}: the switch, and no other way`);
    const sw = sheet.getByRole('switch', {name: 'Use live status'});
    await sw.click();
    await box.waitFor({state: 'detached', timeout: 5000});
    check((await steps()).some(t => t.startsWith(`${lift} board`)), 'switched off, the reports change nothing');
    await sw.scrollIntoViewIfNeeded();
    await page.screenshot({path: path.join(out, `status-route-${name}-switch.png`)});
    closed = [...new Set(routes.edges.filter(e => e[2] === 0).map(e => e[6]))];
    await go();
    await box.getByRole('alert').waitFor({timeout: 20000});
    check((await box.getByRole('alert').innerText()).startsWith('There is no other way'), 'with every lift closed the way shows, with a warning');
    await box.scrollIntoViewIfNeeded();
    await page.screenshot({path: path.join(out, `status-route-${name}-only.png`)});
    check(errors.length === 0, `no page errors (${errors.join('; ')})`);
    await context.close();
    console.log(`OK status route ${name}`);
}

/** The switch that leaves only the official runs: the recordings go, the dashes close up, and a tap finds them. */
async function recordedScenario(browser) {
    if (!manifest.segments || !manifest.europe) {
        console.log('skipped recorded: the site has no sections or no official runs');
        return;
    }
    const LINES = ['segments-hit', 'pieces-piste', 'eu-covered'];
    for (const [name, size, phone] of [['phone', {width: 375, height: 812}, true], ['desktop', {width: 1280, height: 800}, false]]) {
        step(`recorded ${name}: on at first`);
        const {context, page, errors} = await freshContext(browser, size, phone);
        await view(page, 15, 47.1945, 12.679);
        const count = ids => page.evaluate(ids => ids.map(id => window.__map.queryRenderedFeatures({layers: [id]}).length), ids);
        const [sections, tracks, covered] = await count(LINES);
        check(sections > 0 && tracks > 0 && covered === 0, `sections and tracks are drawn, no dashes on them (got ${[sections, tracks, covered]})`);
        const flip = async on => {
            const where = await openLayers(page);
            const sw = where.getByRole('switch', {name: 'Recorded slopes', exact: true});
            const box = await sw.boundingBox();
            check(box.height >= 44, `the switch is easy to hit (${box.height} px)`);
            await sw.click();
            check(await sw.getAttribute('aria-checked') === String(on), `the switch reads ${on ? 'on' : 'off'}`);
            await page.screenshot({path: path.join(out, `recorded-${name}-${on ? 'on' : 'off'}-switch.png`)});
            if (phone) {
                await page.keyboard.press('Escape');
                await where.waitFor({state: 'detached', timeout: 5000});
            }
            await idle(page);
        };
        const off = async when => {
            const got = await count(LINES);
            check(got[0] === 0 && got[1] === 0 && got[2] > 0, `${when}: no sections or tracks, dashes in their place (got ${got})`);
        };
        step(`recorded ${name}: off`);
        await flip(false);
        await off('off');
        await page.screenshot({path: path.join(out, `recorded-${name}-off.png`)});

        step(`recorded ${name}: a tap where a section was`);
        const spot = await page.evaluate(() => {
            const m = window.__map, {clientWidth: w, clientHeight: h} = m.getContainer();
            for (let y = h * 0.3; y < h * 0.6; y += 6) for (let x = w * 0.4; x < w * 0.75; x += 6) {
                const [top] = m.queryRenderedFeatures([x, y], {layers: ['eu-runs-hit', 'eu-covered-hit']});
                if (top?.properties.seg) return {x, y};
            }
            return null;
        });
        check(spot, 'a covered stretch is in the middle of the screen');
        if (phone) await page.touchscreen.tap(spot.x, spot.y); else await page.mouse.click(spot.x, spot.y);
        const card = page.getByTestId('estimate-sheet');
        await card.waitFor({timeout: 5000});
        check((await card.innerText()).includes('switch on “Recorded slopes”'), 'the card says where the measured numbers are');
        await idle(page);
        check((await count(['eu-covered-selected']))[0] > 0, 'the tapped run is marked');
        await page.screenshot({path: path.join(out, `recorded-${name}-card.png`)});

        step(`recorded ${name}: kept, and back on`);
        await page.reload();
        await mapReady(page);
        await idle(page);
        await off('after a reload');
        await flip(true);
        const back = await count(LINES);
        check(back[0] > 0 && back[1] > 0 && back[2] === 0, `on again as at first (got ${back})`);
        check(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
        await context.close();
        console.log(`OK recorded ${name} ${size.width}x${size.height}`);
    }
}

/** The huts, bars and toilets beside the slopes: drawn, tapped, routed to, found by name and switched off. */
async function hutsScenario(browser) {
    if (!manifest.huts) {
        console.log('skipped huts: the site has no list of them');
        return;
    }
    const HUT = 'Alpincenter'; // on the Kitzsteinhorn
    for (const [name, size, phone] of [['phone', {width: 375, height: 740}, true], ['desktop', {width: 1280, height: 800}, false]]) {
        step(`huts ${name}: drawn, with a name`);
        const {context, page, errors} = await freshContext(browser, size, phone);
        await view(page, 16, 47.21, 12.691);
        const spot = () => page.evaluate(hut => {
            const f = window.__map.queryRenderedFeatures({layers: ['huts']}).find(f => f.properties.name === hut);
            return f ? window.__map.project(f.geometry.coordinates) : null;
        }, HUT);
        await page.waitForFunction(() => window.__map.queryRenderedFeatures({layers: ['huts']}).length > 0, null, {timeout: 15000});
        const at = await spot();
        check(at, `${HUT} is drawn`);
        await page.screenshot({path: path.join(out, `huts-${name}.png`)});

        step(`huts ${name}: a tap opens its card`);
        if (phone) await page.touchscreen.tap(at.x, at.y); else await page.mouse.click(at.x, at.y);
        const card = page.getByTestId('hut-sheet');
        await card.waitFor({timeout: 5000});
        check(await page.getByRole('heading', {name: HUT}).count() === 1, 'the card has the name');
        await page.screenshot({path: path.join(out, `huts-${name}-card.png`)});

        if (manifest.routes) {
            step(`huts ${name}: a route to it, and another found by name`);
            await page.getByRole('button', {name: 'Route here', exact: true}).click();
            await page.getByRole('button', {name: `To: ${HUT}`}).waitFor({timeout: 15000});
            await page.getByRole('button', {name: /^From: /}).click();
            await page.getByRole('searchbox', {name: 'Name of a run, lift or hut'}).fill('Krefelder');
            await page.getByRole('button', {name: /Krefelder Hütte/}).click();
            await page.getByRole('button', {name: 'From: Krefelder Hütte'}).waitFor({timeout: 5000});
            await page.screenshot({path: path.join(out, `huts-${name}-route.png`)});
        }

        step(`huts ${name}: switched off, also after a reload`);
        await view(page, 16, 47.21, 12.691);
        const where = await openLayers(page);
        const sw = where.getByRole('switch', {name: 'Huts and toilets', exact: true});
        check((await sw.boundingBox()).height >= 44, 'the switch is easy to hit');
        await sw.click();
        const hidden = () => page.evaluate(() => window.__map.queryRenderedFeatures({layers: ['huts', 'pois-huts'].filter(id => window.__map.getLayer(id))}).length);
        await idle(page);
        check(await hidden() === 0, 'nothing of them is drawn');
        await page.reload();
        await mapReady(page);
        await idle(page);
        check(await hidden() === 0, 'and nothing after a reload');
        check(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
        await context.close();
        console.log(`OK huts ${name} ${size.width}x${size.height}`);
    }
}

/** The first script of an app that knows /t/<name>, but not the English links. */
const NO_ENGLISH = `<script>(function (at) { if (at) history.replaceState(null, '', at[1] + '?terep=' + at[2]) })(/^(.*\\/)t\\/([a-z0-9-]+)\\/?$/i.exec(location.pathname))</script>`;

/** A link to a ski area, opened where the browser still holds an app from before that kind of address: that app answers
 *  with a page that cannot start, and the new service worker has to take over by itself. `script`: what its page had in
 *  place of the first script. */
async function oldLinkScenario(browser, link, script) {
    const PORT = 4177, root = fs.mkdtempSync(path.join(os.tmpdir(), 'skimap-old-'));
    const put = (file, from, to) => {
        const before = fs.readFileSync(path.join(root, file), 'utf8'), after = before.replace(from, to);
        check(after !== before, `${file} could be made old`);
        fs.writeFileSync(path.join(root, file), after);
    };
    fs.cpSync(dist, root, {recursive: true});
    put('index.html', /<!-- An area's own address[^]*?<\/script>/, () => script);
    put('sw.js', /,\s*"link-sw\.js"/, '');
    put('sw.js', /(url:"index\.html",revision:")[0-9a-f]+/, '$1old'); // its page is not the new one's
    const server = await serve(root, PORT, true);
    const context = await browser.newContext({viewport: {width: 375, height: 812}, locale: 'en-US'});
    try {
        step('old link: a visit before the update');
        const first = await context.newPage();
        await first.goto(`http://localhost:${PORT}/`);
        await first.evaluate(() => navigator.serviceWorker.ready);
        await first.reload();
        check(await first.evaluate(() => !!navigator.serviceWorker.controller), 'the old app is kept in the browser');
        await first.close();

        step('old link: the link opens without another visit first');
        fs.cpSync(dist, root, {recursive: true});
        const page = await context.newPage();
        await page.goto(`http://localhost:${PORT}${link}`);
        await page.waitForURL(url => url.pathname === '/', {timeout: 20000});
        await page.waitForFunction(() => window.__map, null, {timeout: 20000});
        console.log(`OK old link ${link}`);
    } finally {
        await context.close();
        server.close();
        fs.rmSync(root, {recursive: true});
    }
}

async function oldLinks(browser) {
    await oldLinkScenario(browser, '/t/hochkar', '');
    await oldLinkScenario(browser, '/t/hochkar/en', NO_ENGLISH);
    await oldLinkScenario(browser, '/en/', NO_ENGLISH);
}

const browser = await chromium.launch();
// The tour of a first opening would cover what a scenario presses: only a context that asks for it (`newcomer`) gets it.
const plainContext = browser.newContext.bind(browser);
browser.newContext = async ({newcomer = false, ...options} = {}) => {
    const context = await plainContext(options);
    if (!newcomer) await context.addInitScript(() => { try { localStorage.setItem('skimap.welcomed', '1'); } catch { /* about:blank has no storage */ } });
    return context;
};
let liveServer = null;
let code = 0;
try {
  if (LIVE) {
    liveServer = spawn('python3', ['-m', 'live.server'], {cwd: REPO, stdio: 'inherit',
        env: {...process.env, LIVE_PORT: String(LIVE_PORT), LIVE_ORIGINS: SITE}});
    await new Promise(r => setTimeout(r, 1500));
    if (ONLY !== 'split') await liveScenario(browser);
    if (manifest.routes) await splitScenario(browser); else console.log('skipped split: the site has no routes');
  } else {
    if (ONLY === 'viewport') { await viewport(browser, 'phone', {width: 375, height: 812}, true); await viewport(browser, 'desktop', {width: 1280, height: 800}, false); }
    else if (ONLY === 'rotate') { await rotateScenario(browser, 'phone', {width: 390, height: 844}, true); await rotateScenario(browser, 'desktop', {width: 1280, height: 800}, false); }
    else if (ONLY === 'top') { await topAreaScenario(browser); }
    else if (ONLY === 'polish') { await polishScenario(browser, 'phone', {width: 390, height: 844}, true); await polishScenario(browser, 'desktop', {width: 1280, height: 800}, false); }
    else if (ONLY === 'offline') { await offlineScenario(browser, 'phone', {width: 375, height: 812}, true); await offlineScenario(browser, 'desktop', {width: 1280, height: 800}, false); }
    else if (ONLY === 'routing') { await routingScenario(browser, 'phone', {width: 375, height: 812}, true); await routingScenario(browser, 'desktop', {width: 1280, height: 800}, false); }
    else if (ONLY === 'follow') { await followScenario(browser, 'phone', {width: 390, height: 844}, true, path.join(out, 'follow-phone.png')); await followScenario(browser, 'desktop', {width: 1280, height: 800}, false); }
    else if (ONLY === 'sun') { await sunScenario(browser, 'phone', {width: 375, height: 812}, true); await sunPanelWidth(browser, {width: 390, height: 844}); for (const v of SUN_CARD_VIEWS) await sunCardClear(browser, ...v); await sunEvening(browser); await sunScenario(browser, 'desktop', {width: 1280, height: 800}, false); }
    else if (ONLY === 'ways') { for (const v of WAYS_VIEWS) await waysScenario(browser, ...v); }
    else if (ONLY === 'sunny') { await sunnyScenario(browser); }
    else if (ONLY === 'resort') { await resortScenario(browser); }
    else if (ONLY === 'embed') { await embedScenario(browser); }
    else if (ONLY === 'suggest') { await suggestScenario(browser); }
    else if (ONLY === 'names') { await namesScenario(browser); }
    else if (ONLY === 'recorded') { await recordedScenario(browser); }
    else if (ONLY === 'resortnames') { await resortNamesScenario(browser); }
    else if (ONLY === 'start') { await startScenario(browser); }
    else if (ONLY === 'oldlink') { await oldLinks(browser); }
    else if (ONLY === 'status') { await statusScenario(browser); }
    else if (ONLY === 'home') { await homeScenario(browser); await homeClosedScenario(browser); }
    else if (ONLY === 'homeclosed') { await homeClosedScenario(browser); }
    else if (ONLY === 'huts') { await hutsScenario(browser); }
    else if (ONLY === 'meetname') { await meetNameScenario(browser); }
    else if (ONLY === 'addlink') { await addLinkScenario(browser); }
    else if (ONLY === 'share') { await shareScenario(browser); }
    else if (ONLY === 'tour') { await tourScenario(browser); }
    else if (ONLY === 'basemap-retry') { await basemapRetryScenario(browser); }
    else if (ONLY === 'calm') { await calmScenario(browser); }
    else if (ONLY === 'cards') { await cardsScenario(browser); }
    else if (ONLY === 'day') { await dayScenario(browser); }
    else if (ONLY === 'snow') { await snowScenario(browser); }
    else if (ONLY === 'pace') { await paceScenario(browser); }
    else if (ONLY === 'dayshow') { fs.mkdirSync(DAY_SHOTS, {recursive: true}); await dayTrackShowScenario(browser); }
    else if (ONLY === 'inview') { await allInView(browser); }
    else if (ONLY === 'layout') { await layoutScenario(browser); }
    else if (ONLY === 'route') { await routeViewScenario(browser); }
    else if (ONLY === 'sequences') { await sequencesScenario(browser); }
    else if (ONLY === 'look') { await lookScenario(browser); if (manifest.sun) await sunDayHungarianScenario(browser); }
    else if (ONLY === 'chips') { await liveChipsScenario(browser); console.log(`screenshots: ${out}`); process.exitCode = 0; }
    else {
    await viewport(browser, 'phone', {width: 375, height: 812}, true);
    await viewport(browser, 'desktop', {width: 1280, height: 800}, false);
    await polishScenario(browser, 'phone', {width: 390, height: 844}, true);
    await polishScenario(browser, 'desktop', {width: 1280, height: 800}, false);
    await rotateScenario(browser, 'phone', {width: 390, height: 844}, true);
    await rotateScenario(browser, 'desktop', {width: 1280, height: 800}, false);
    await namesScenario(browser);
    await recordedScenario(browser);
    await statusScenario(browser);
    await homeScenario(browser);
    await homeClosedScenario(browser);
    await hutsScenario(browser);
    await oldLinks(browser);
    await resortNamesScenario(browser);
    await topAreaScenario(browser);
    await liveChipsScenario(browser);
    await dayScenario(browser);
    if (manifest.sun) await sunDayHungarianScenario(browser);
    if (manifest.routes) for (const v of WAYS_VIEWS) await waysScenario(browser, ...v);
    if (manifest.sun && manifest.routes) await sunnyScenario(browser);
    if (manifest.segstats) await resortScenario(browser);
    if (manifest.segstats) await embedScenario(browser);
    if (manifest.segstats) await suggestScenario(browser);
    await lookScenario(browser);
    if (manifest.offline) {
        await offlineScenario(browser, 'phone', {width: 375, height: 812}, true);
        await offlineScenario(browser, 'desktop', {width: 1280, height: 800}, false);
    } else {
        console.log('skipped offline: the site has no offline index');
    }
    if (manifest.routes) {
        await routingScenario(browser, 'phone', {width: 375, height: 812}, true);
        await routingScenario(browser, 'desktop', {width: 1280, height: 800}, false);
        await routeViewScenario(browser);
        await paceScenario(browser);
        await snowScenario(browser);
    } else {
        console.log('skipped routing: the site has no routes');
    }
    await startScenario(browser);
    await tourScenario(browser);
    await addLinkScenario(browser);
    await shareScenario(browser);
    await meetNameScenario(browser);
    await sequencesScenario(browser);
    await allInView(browser);
    await layoutScenario(browser);
    if (manifest.routes) {
        await followScenario(browser, 'phone', {width: 390, height: 844}, true, path.join(out, 'follow-phone.png'));
        await followScenario(browser, 'desktop', {width: 1280, height: 800}, false);
    } else {
        console.log('skipped follow: the site has no routes');
    }
    if (manifest.sun) {
        await sunScenario(browser, 'phone', {width: 375, height: 812}, true);
        await sunPanelWidth(browser, {width: 390, height: 844});
        await sunEvening(browser);
        await sunScenario(browser, 'desktop', {width: 1280, height: 800}, false);
    } else {
        console.log('skipped sun: the site has no sun data');
    }
    await calmScenario(browser);
    await cardsScenario(browser);
    await basemapRetryScenario(browser);
    if (manifest.basemap) await basemapStep(browser);
    else console.log('skipped: no basemap');
    }
  }
    console.log(`screenshots: ${out}`);
} catch (e) {
    console.error(`[${current}]`, e.message ?? e);
    // what was on the screen when it stopped
    const pages = browser.contexts().flatMap(c => c.pages());
    for (const [i, p] of pages.entries()) await p.screenshot({path: path.join(out, `FAILED-${i}.png`), timeout: 5000}).catch(() => {});
    code = 1;
} finally {
    liveServer?.kill();
    await browser.close();
    servers.forEach(s => s.close());
}
process.exit(code);
