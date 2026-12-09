// End-to-end smoke check of the vector map on a phone and a desktop viewport.
//
//   node e2e/smoke.mjs [--site DIR] [--out DIR] [--live]
// With --live the site is built against a live-group server (python -m live.server, started here on
// port 8799) and only the two-phone group scenario runs.
// A site with an offline index (python -m tools.offline_index) also gets the offline scenario.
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
const KAPRUN = [47.205, 12.69];

const arg = name => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : undefined;
};
const LIVE = process.argv.includes('--live');
const LIVE_PORT = 8799;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'skimap-e2e-'));
const out = arg('--out') ?? path.join(work, 'shots');
fs.mkdirSync(out, {recursive: true});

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
const dist = path.join(work, 'dist');
run('npx', ['vite', 'build', '--outDir', dist, '--logLevel', 'error'], {cwd: FRONTEND, env: {...process.env, VITE_TILES_BASE: TILES, ...(LIVE ? {VITE_LIVE_URL: `http://127.0.0.1:${LIVE_PORT}`} : {})}});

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

const servers = [await serve(site, TILE_PORT, false), await serve(dist, SITE_PORT, true)];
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

/** A screen point on a descent, inside the free middle of the screen (no controls or legend). */
const descentPoint = page => page.evaluate(() => {
    const m = window.__map;
    const {width, height} = m.getCanvas().getBoundingClientRect();
    const inside = q => q.x > 40 && q.x < width - 40 && q.y > 90 && q.y < height * 0.55;
    for (const f of m.queryRenderedFeatures({layers: ['descents-hit']})) {
        const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
        for (const line of lines) {
            for (const xy of line) {
                const q = m.project(xy);
                if (inside(q)) {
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
        for (let x = 30; x < width - 30; x += 17) {
            const box = [[x - 12, y - 12], [x + 12, y + 12]];
            if (!m.queryRenderedFeatures(box, {layers: ['descents-hit', 'ski-areas-clusters', 'ski-areas-points']}).length) {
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

/** A saved ski area and automatically kept tiles show with no network (needs the site's offline index). */
async function offlineScenario(browser, name, size, phone) {
    const km = ([la, lo]) => Math.hypot((la - KAPRUN[0]) * 111, (lo - KAPRUN[1]) * 75);
    // resorts that have tracks in the e2e site: the offline index lists them
    const index = JSON.parse(fs.readFileSync(path.join(site, manifest.offline), 'utf8')).areas;
    const far = Object.entries(index).filter(([, a]) => km(a.point) > 50 && a.archives.tracks.bytes > 0);
    const second = far.sort((a, b) => b[1].archives.tracks.bytes - a[1].archives.tracks.bytes)[0];
    check(second, 'the offline index has a resort with tracks away from Kaprun');
    const [secondName, secondArea] = second;
    const [slat, slon] = secondArea.point;

    step('offline save');
    let {context, page, errors} = await freshContext(browser, size, phone);
    await view(page, 14, KAPRUN[0], KAPRUN[1]);
    await page.evaluate(() => navigator.serviceWorker.ready); // the app shell is kept before the network goes
    await page.getByRole('button', {name: 'Offline maps'}).click();
    const sheet = page.getByRole('dialog', {name: 'Offline maps'});
    await sheet.getByRole('button', {name: /^Save offline · /}).click();
    await sheet.getByText('Saved ✓', {exact: true}).waitFor({timeout: 120000});
    await page.screenshot({path: path.join(out, `${name}-offline-saved.png`)});
    await page.goBack(); // the sheet's back entry
    await sheet.waitFor({state: 'detached', timeout: 5000});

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

    if (manifest.routes) {
        step('offline route');
        const pair = routePair();
        check(pair, 'routes.json has a pair to plan');
        await view(page, 14, KAPRUN[0], KAPRUN[1]);
        const sheet = await planRoute(page, phone, pair);
        await sheet.getByText(ROUTE_SUMMARY).waitFor({timeout: 15000});
        await page.screenshot({path: path.join(out, `${name}-offline-route.png`)});
        await page.goBack(); // the sheet's back entry
        await sheet.waitFor({state: 'detached', timeout: 5000});
    }

    check(segTarget || !(manifest.segments && manifest.segstats), 'the site has segments, so one near Kaprun must be found for the offline card check');
    if (segTarget) {
        step('offline segment');
        await view(page, 16, segTarget.c[1], segTarget.c[0]);
        const spot = await segmentSpot(page, segTarget);
        check(spot, 'the saved segment is tappable with no network');
        await tap(page, phone, spot.x, spot.y);
        await page.getByTestId('segment-sheet').getByText('Average').waitFor({timeout: 10000});
        await page.goBack();
        await page.getByTestId('segment-sheet').waitFor({state: 'detached', timeout: 5000});
    }

    step('offline dropdown');
    await dropdownOnTop(page);
    step('offline far');
    await view(page, 14, slat, slon);
    check(await trackCount(page) === 0, `no tracks render at ${secondName} (not saved)`);
    check(await page.getByTestId('offline-chip').isVisible(), 'the chip stays visible away from the saved area');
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
    check(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
    await context.close();
    console.log(`OK offline ${name}`);
}

/** A start and a destination for the router, read from routes.json: the top of a lift, and the bottom of a lift
 * down in the valley that skiing leads to from there, preferring about 600 m between them so two taps are easy to
 * tell apart. The first ski edge off the top belongs to a labelled run, so the sheet can show a run name. */
function routePair() {
    const g = JSON.parse(fs.readFileSync(path.join(site, manifest.routes), 'utf8'));
    const km = (a, b) => Math.hypot((a[1] - b[1]) * 111, (a[0] - b[0]) * 75) * 1000;
    const ski = new Map();
    for (const e of g.edges) if (e[2] === 1) (ski.get(e[0]) ?? ski.set(e[0], []).get(e[0])).push(e);
    const bottoms = new Set(g.edges.filter(e => e[2] === 0).map(e => e[0]));
    const labelled = e => g.format === 2 ? e[6] >= 0 && !!g.runs[e[6]]?.[0] : true;
    const found = [];
    const tops = new Set(g.edges.filter(e => e[2] === 0).map(e => e[1]));
    for (const top of tops) {
        const from = g.nodes[top];
        // near Kaprun
        if (Math.abs(from[1] - KAPRUN[0]) >= 0.05 || Math.abs(from[0] - KAPRUN[1]) >= 0.07) continue;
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
const ROUTE_SUMMARY = /\d+ min · \d+ lifts? · arrive \d\d:\d\d/;

/** Screen points of two [lat, lon] spots with both in view, clear of the top bar and the bottom bar. */
async function screenPair(page, a, b) {
    await page.evaluate(([a, b]) => {
        const m = window.__map;
        m.fitBounds([[Math.min(a[1], b[1]), Math.min(a[0], b[0])], [Math.max(a[1], b[1]), Math.max(a[0], b[0])]],
            {padding: {top: 160, bottom: 160, left: 50, right: 50}, maxZoom: 15, duration: 0});
    }, [a, b]);
    await mapReady(page);
    return page.evaluate(([a, b]) => {
        const m = window.__map;
        const pt = ([la, lo]) => { const p = m.project([lo, la]); return {x: p.x, y: p.y}; };
        return [pt(a), pt(b)];
    }, [a, b]);
}

/** Opens the route sheet, taps From and To on the map, and returns the summary text. */
async function planRoute(page, phone, pair) {
    await page.getByRole('button', {name: 'Route', exact: true}).click();
    const sheet = page.getByRole('dialog', {name: 'Route'});
    await sheet.waitFor();
    for (const [which, spot] of [['From', pair.from], ['To', pair.to]]) {
        // the sheet hides while picking, so the points are projected on the visible map each time
        await sheet.getByText(which, {exact: true}).locator('xpath=following-sibling::button[1]').click();
        await page.getByText(`${which}: Tap the map`).waitFor();
        const [a, b] = await screenPair(page, pair.from, pair.to);
        const at = which === 'From' ? a : b;
        await tap(page, phone, at.x, at.y);
        await sheet.waitFor();
        check(await page.getByTestId('descent-sheet').count() === 0 && await page.getByTestId('segment-sheet').count() === 0,
            `tapping the map while picking ${which} opens no descent or segment card`);
    }
    return sheet;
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
    await sheet.getByText(ROUTE_SUMMARY).waitFor({timeout: 15000});
    const features = await page.evaluate(async () => {
        const s = window.__map.getSource('route');
        return s ? (await s.getData()).features.length : -1;
    });
    check(features > 0, `the route source has features (got ${features})`);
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
        const dialogs = () => page.locator('section[role=dialog]').count();
        const routeDialog = page.getByRole('dialog', {name: 'Route'});
        const routeFeatures = () => page.evaluate(async () => {
            const src = window.__map.getSource('route');
            return src ? (await src.getData()).features.length : -1;
        });
        const endpoints = async () => [
            await sheet.getByText('From', {exact: true}).locator('xpath=following-sibling::button[1]').first().innerText(),
            await sheet.getByText('To', {exact: true}).locator('xpath=following-sibling::button[1]').innerText(),
        ];
        const before = await endpoints();
        check(await dialogs() === 1, `one sheet shows while the route is planned (got ${await dialogs()})`);
        // bring the segment into the part of the map the route sheet leaves free
        await page.evaluate(({c}) => {
            const m = window.__map;
            const phone = window.innerWidth < 640;
            m.jumpTo({center: [c[0], c[1]], zoom: 15, padding: phone ? {top: 0, bottom: Math.round(window.innerHeight * 0.6), left: 0, right: 0} : {top: 0, bottom: 0, left: 0, right: 420}});
        }, {c: segTarget.c});
        await mapReady(page);
        const spot = await segmentSpot(page, segTarget);
        check(spot, `segment ${segTarget.id} is tappable beside the route sheet`);
        await tap(page, phone, spot.x, spot.y);
        await page.getByTestId('segment-sheet').waitFor();
        check(await routeDialog.count() === 0, 'the route sheet is gone while the segment sheet shows');
        check(await dialogs() === 1, `one sheet shows over the route (got ${await dialogs()})`);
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
        check(page.url().startsWith(SITE), `the second back stays on the site (got ${page.url()})`);
    }
    {
        step('info over a route');
        // The info sheet takes part in the back button: back closes it and the route sheet returns, the page stays.
        const routeDialog = page.getByRole('dialog', {name: 'Route'});
        if (await routeDialog.count() === 0) await page.getByRole('button', {name: 'Route'}).first().click();
        await routeDialog.waitFor({timeout: 5000});
        await page.getByRole('button', {name: 'About Skimap'}).click();
        const infoDialog = page.getByRole('dialog', {name: 'About Skimap'});
        await infoDialog.waitFor({timeout: 5000});
        await page.goBack();
        await infoDialog.waitFor({state: 'detached', timeout: 5000});
        await routeDialog.waitFor({timeout: 5000});
        check(page.url().startsWith(SITE), `back from the info sheet stays on the site (got ${page.url()})`);
        check(await page.locator('canvas.maplibregl-canvas').isVisible(), 'the map is still there after back from the info sheet');
    }
    check(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
    await context.close();

    step('shared pin');
    const [la, lo] = pair.to;
    ({context, page, errors} = await open(`${SITE}/?pin=${la},${lo}&label=Meet%20%3Cb%3Ehere%3C%2Fb%3E&at=14:30#15/${la}/${lo}`));
    const card = page.getByRole('dialog', {name: 'Pin'});
    await card.waitFor();
    check(await card.getByText('Meet <b>here</b>', {exact: true}).count() === 1, 'the label shows as plain text');
    check(await card.locator('b').count() === 0, 'the label made no <b> element');
    await card.getByText('14:30', {exact: true}).waitFor();
    check(await page.evaluate(() => location.search) === '', 'the address no longer has the query');
    await page.screenshot({path: path.join(out, `${name}-pin.png`)});
    await card.getByRole('button', {name: 'Route from me'}).click();
    sheet = page.getByRole('dialog', {name: 'Route'});
    await sheet.getByText(ROUTE_SUMMARY).waitFor({timeout: 15000});
    await page.screenshot({path: path.join(out, `${name}-pin-route.png`)});
    check(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
    await context.close();

    step('link sheet');
    {
        const [pla, plo] = pair.to;
        ({context, page, errors} = await open(`${SITE}/#13/${slat}/${slon}`));
        await page.getByTestId('links').click();
        const links = page.getByRole('dialog', {name: 'Links'});
        await links.waitFor();
        await inputsReadable(page, 'link sheet');
        await links.getByPlaceholder('Paste a link someone sent you').fill('hello');
        await links.getByRole('button', {name: 'Open', exact: true}).click();
        await links.getByText('This is not a siterkep.hu link').waitFor();
        await links.getByPlaceholder('Paste a link someone sent you').fill(`siterkep.hu/?pin=${pla},${plo}&label=Kaprun%20spot`);
        await links.getByRole('button', {name: 'Open', exact: true}).click();
        const pasted = page.getByRole('dialog', {name: 'Pin'});
        await pasted.waitFor();
        check(await pasted.getByText('Kaprun spot', {exact: true}).count() === 1, 'the pasted pin link opens its card');
        check(await page.getByRole('dialog', {name: 'Links'}).count() === 0, 'the link sheet closed after opening');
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
        const linkSheet = pg.getByRole('dialog', {name: 'Route'});
        await linkSheet.getByText(ROUTE_SUMMARY).waitFor({timeout: 15000});
        check(await pg.evaluate(() => location.search) === '', 'the address has no query while the shared route is open');
        await linkSheet.getByRole('button', {name: 'Close'}).click();
        await linkSheet.waitFor({state: 'hidden'});
        check(await pg.evaluate(() => location.search) === '', 'closing the shared route sheet does not bring the query back');
        check(errs.length === 0, `no page errors (got ${JSON.stringify(errs)})`);
        await ctx.close();
    }

    step('bad link');
    ({context, page, errors} = await open(`${SITE}/?pin=999,abc#14/47.2/12.69`));
    check(await page.getByRole('dialog', {name: 'Pin'}).count() === 0, 'a bad pin link opens no pin card');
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
    await sheet.getByText(ROUTE_SUMMARY).waitFor({timeout: 15000});
    await sheet.getByTestId('go').click();
    await bar.waitFor({timeout: 10000});
    await barName().waitFor({timeout: 15000}); // the first fix plans from the skier; then the bar names the step
    check(await page.getByRole('dialog', {name: 'Route'}).count() === 0, 'Go closes the route sheet to the bar');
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
    await page.getByRole('button', {name: 'About Skimap'}).click();
    const info = page.getByRole('dialog', {name: 'About Skimap'});
    await info.waitFor();
    check(await bar.count() === 0, 'the bar is hidden while the info sheet shows');
    await page.goBack();
    await info.waitFor({state: 'detached', timeout: 5000});
    await bar.waitFor({timeout: 5000});
    check(await page.getByRole('dialog', {name: 'Route'}).count() === 0, 'the first back closes info and leaves the bar, not the route sheet');
    await page.goBack();
    await bar.waitFor({state: 'detached', timeout: 5000});
    await page.getByRole('dialog', {name: 'Route'}).waitFor({timeout: 5000});
    check(page.url().startsWith(SITE), `back stays on the site (got ${page.url()})`);

    step(`follow ${name}: arrival`);
    await page.getByRole('dialog', {name: 'Route'}).getByTestId('go').click();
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

async function viewport(browser, name, size, phone) {
    const context = await browser.newContext({
        viewport: size, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: 'en-US',
        geolocation: {latitude: KAPRUN[0], longitude: KAPRUN[1]},
        permissions: ['geolocation', 'accelerometer', 'gyroscope', 'magnetometer'],
    });
    const page = await context.newPage();
    const errors = [];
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
        await tap(page, phone, hit.x, hit.y);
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
        await page.getByRole('button', {name: 'About Skimap'}).click();
        const info = page.getByRole('dialog', {name: 'About Skimap'});
        await info.waitFor({timeout: 5000});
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
    }

    if (phone) {
        step('legend back');
        // The phone legend sheet closes with the back button too.
        await page.getByRole('button', {name: 'Legend'}).click();
        const legend = page.getByRole('dialog', {name: 'Legend'});
        await legend.waitFor({timeout: 5000});
        await page.goBack();
        await legend.waitFor({state: 'detached', timeout: 5000});
        check(page.url().startsWith(SITE) && await page.locator('canvas.maplibregl-canvas').isVisible(), `back closes the legend and stays on the map (got ${page.url()})`);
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
        await tap(page, phone, spot.x, spot.y);
        await seg.getByText('Average').waitFor({timeout: 10000});
        const segText = await seg.innerText();
        check(/Steepest/.test(segText) && /\d+%/.test(segText) && /phone passes/.test(segText),
            `the segment sheet shows numbers (got ${JSON.stringify(segText)})`);
        if (segTarget.run) check(segText.includes(segTarget.run), 'the sheet names the run');
        if (segTarget.tilt !== null) {
            check(await seg.getByTestId('tilt-glyph').isVisible(), 'the tilt glyph shows');
            check(/Tilts \d+% to the (left|right)/.test(segText), `the tilt sentence shows (got ${JSON.stringify(segText)})`);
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
        check(await page.evaluate(() => location.hash) === hashBefore, 'back keeps the address');
        check(await filterIs(''), 'back clears the outline');
        await mapReady(page); // still the map page, not the one before it

        step('segment close');
        await tap(page, phone, spot.x, spot.y);
        await seg.getByText('Average').waitFor({timeout: 10000});
        if (phone) {
            const b = await seg.boundingBox();
            await touchDrag(page, b.x + b.width / 2, b.y + 30, 260, 300);
        } else {
            await page.getByRole('button', {name: 'Close'}).click();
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
            await seg.getByText('Average').waitFor({timeout: 10000});
            const target = [slat + 0.004, slon + 0.004];
            await page.evaluate(([la, lo]) => window.__map.jumpTo({center: [lo, la]}), target);
            await mapReady(page);
            await page.waitForTimeout(200);
            if (how === 'back') await page.goBack(); else await page.getByRole('button', {name: 'Close'}).click();
            await seg.waitFor({state: 'detached', timeout: 5000});
            await page.waitForTimeout(500);
            const there = await center(page);
            check(Math.abs(there[0] - target[0]) < 1e-4 && Math.abs(there[1] - target[1]) < 1e-4,
                `${how} after a pan keeps the map where it was panned (got ${there}, wanted ${target})`);
            const h = await page.evaluate(() => location.hash);
            const m = /^#16\/(-?[\d.]+)\/(-?[\d.]+)/.exec(h);
            check(m && Math.abs(+m[1] - target[0]) < 1e-4 && Math.abs(+m[2] - target[1]) < 1e-4, `${how} after a pan leaves the new position in the address (got ${h})`);
        }

        if (roughTarget) {
            step('rough segment');
            // A rough segment shows approximate numbers, says so right under them, and gives no verdict.
            await page.goto(`${SITE}/#16/${roughTarget.c[1].toFixed(5)}/${roughTarget.c[0].toFixed(5)}`);
            await mapReady(page);
            const rspot = await segmentSpot(page, roughTarget);
            check(rspot, `rough segment ${roughTarget.id} is tappable`);
            await tap(page, phone, rspot.x, rspot.y);
            await seg.getByText('Average').waitFor({timeout: 10000});
            const rt = await seg.innerText();
            check(/≈\d+%/.test(rt), `a rough segment's numbers carry ≈ (got ${JSON.stringify(rt)})`);
            check(/Rough: few passes/.test(rt), 'a rough segment says so');
            check(!/Steeper than signed|Within its grade|Not on a marked piste|No grade signed/.test(rt), `a rough segment has no verdict (got ${JSON.stringify(rt)})`);
            check(rt.indexOf('Rough: few passes') < rt.indexOf('phone passes') || !/phone passes/.test(rt), 'the rough label sits above the passes line');
            await shot('segment-rough');
            await page.goBack();
            await seg.waitFor({state: 'detached', timeout: 5000});
        }

        step('descent back');
        // The descent sheet closes with the back button too.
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
    const there = await center(page);
    const [lat, lon] = skiAreas[kaprunName];
    check(Math.abs(there[0] - lat) < 1e-3 && Math.abs(there[1] - lon) < 1e-3, `search flies to ${kaprunName} (got ${there})`);
    await shot('search');
    await inputsReadable(page, `${name} search`);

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
    await rp.getByRole('alert').getByText(/position/i).waitFor({timeout: 5000});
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
        return {c, page, errors};
    };
    const listed = (page, name) => page.getByRole('dialog', {name: 'Group'}).getByText(name, {exact: true});
    // a point on a tile edge is returned once per tile: count names
    const dots = page => page.evaluate(() => new Set(window.__map.querySourceFeatures('live').map(f => f.properties.name)).size);
    const open = async page => {
        await page.getByTestId('group').click();
        await page.getByRole('dialog', {name: 'Group'}).waitFor();
    };
    const A = await phone(spots.anna), B = await phone(spots.bence);
    try {
        step('live: Anna starts');
        await A.page.goto(`${SITE}/#15/47.20500/12.69000`);
        await mapReady(A.page);
        await open(A.page);
        await A.page.getByLabel('Your name').fill('Anna');
        await inputsReadable(A.page, 'live name');
        await A.page.getByRole('button', {name: 'Start a group'}).click();
        await A.page.getByRole('button', {name: 'Invite friends'}).click();
        await A.page.waitForFunction(() => window.__shared.length > 0, null, {timeout: 20000});
        const invite = await A.page.evaluate(() => window.__shared[0]);
        check(/\?group=[A-Za-z0-9_-]{22}/.test(invite), `an invite link was shared, got ${invite}`);

        step('live: Bence joins');
        await B.page.goto(`${SITE}/#15/47.20800/12.69400`);
        await mapReady(B.page);
        const card = B.page.getByRole('dialog', {name: 'Join the group?'});
        const links = B.page.getByRole('dialog', {name: 'Links'});
        const paste = async () => {
            await B.page.getByTestId('links').click();
            await links.getByPlaceholder('Paste a link someone sent you').fill(invite.replace(/^https?:\/\/[^/]+/, SITE));
            await links.getByRole('button', {name: 'Open', exact: true}).click();
        };
        await paste();
        await card.waitFor();
        check(await links.count() === 0, 'the link sheet closed once the invite opened the join card');
        // the same invite pasted again, with the card showing under the link sheet, shows the card again
        await paste();
        await card.waitFor();
        // a sheet opened over the card does not cancel the invite: the card comes back when it closes
        await B.page.getByTestId('group').click();
        await B.page.getByRole('dialog', {name: 'Group'}).waitFor();
        check(await card.count() === 0, 'the group sheet covers the join card');
        await B.page.keyboard.press('Escape');
        await card.waitFor();
        await card.getByLabel('Your name').fill('Bence');
        await card.getByRole('button', {name: 'Join', exact: true}).click();
        await B.page.getByTestId('group-chip').waitFor();

        step('live: Anna sees Bence');
        await A.page.keyboard.press('Escape');
        await open(A.page).catch(() => {});
        const row = listed(A.page, 'Bence');
        await row.waitFor({timeout: 20000});
        const rowOf = page => page.getByRole('dialog', {name: 'Group'}).getByRole('listitem').filter({hasText: 'Bence'});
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
            await A.page.getByRole('dialog', {name: 'Pin'}).waitFor({timeout: 20000});
            const meetHere = A.page.getByRole('button', {name: 'Meet here'});
            await meetHere.waitFor({timeout: 20000});
            await meetHere.click();
            const setCard = A.page.getByRole('dialog', {name: 'Meet here'});
            await setCard.waitFor();
            check(await setCard.getByRole('textbox').inputValue() === 'Gipfelbahn top', 'the meet label starts as the pin label');
            await inputsReadable(A.page, 'meet label');
            await setCard.getByRole('button', {name: 'Set', exact: true}).click();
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
            const sheetText = await A.page.getByRole('dialog', {name: 'Group'}).innerText();
            check(/Everyone there in ~\d+ min/.test(sheetText), `the sheet sums up the ETAs, got ${sheetText}`);
            const chipText = await A.page.getByTestId('group-chip').innerText();
            check(/Meet · \d+ min/.test(chipText), `the chip shows the ETA, got ${chipText}`);
            await A.page.screenshot({path: path.join(out, 'live-meet-anna.png')});

            step('live meet: the flag opens the group sheet');
            await A.page.keyboard.press('Escape');
            await A.page.getByRole('dialog', {name: 'Group'}).waitFor({state: 'detached', timeout: 5000});
            await A.page.evaluate(([la, lo]) => window.__map.jumpTo({center: [lo, la], zoom: 15}), [la, lo]);
            await mapReady(A.page);
            const spot = await A.page.evaluate(([la, lo]) => { const p = window.__map.project([lo, la]); return {x: p.x, y: p.y}; }, [la, lo]);
            await A.page.touchscreen.tap(spot.x + 14, spot.y - 24);
            await A.page.getByRole('dialog', {name: 'Group'}).waitFor({timeout: 10000});

            step('live meet: Bence arrives');
            await B.c.setGeolocation({latitude: pair.to[0], longitude: pair.to[1], accuracy: 10});
            await A.page.waitForFunction(() => /there ✓/.test([...document.querySelectorAll('[role=dialog] li')]
                .find(li => li.textContent.includes('Bence'))?.textContent ?? ''), null, {timeout: 60000});

            step('live meet: Anna clears it');
            const groupDlg = A.page.getByRole('dialog', {name: 'Group'});
            await groupDlg.getByRole('button', {name: 'Clear', exact: true}).click();
            await groupDlg.getByRole('button', {name: 'Clear for everyone?'}).waitFor({timeout: 3000});
            check(await meetCount(A.page) > 0, 'the first tap on Clear only asks, the point stays');
            await groupDlg.getByRole('button', {name: 'Clear for everyone?'}).click();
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
        await B.page.waitForTimeout(500);
        await open(B.page).catch(() => {});
        await B.page.getByRole('dialog', {name: 'Group'}).getByText('Anna', {exact: true}).waitFor({state: 'detached', timeout: 20000});
        check(await dots(B.page) === 0, 'no dots left on the map for Bence');
        await B.page.screenshot({path: path.join(out, 'live-bence-after.png')});
        check(A.errors.length === 0 && B.errors.length === 0, `no page errors: ${[...A.errors, ...B.errors]}`);
    } finally {
        await A.c.close();
        await B.c.close();
    }
    console.log('OK live');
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
    for (const part of ['initial-scale=1', 'maximum-scale=1', 'user-scalable=no', 'viewport-fit=cover']) {
        check(meta.split(/,\s*/).includes(part), `the viewport meta has ${part} (got ${meta})`);
    }
    check(await page.evaluate(() => getComputedStyle(document.body).touchAction) === 'pan-x pan-y', 'the page allows only panning gestures');

    step(`polish ${name}: credits collapsed`);
    const attrib = page.locator('.maplibregl-ctrl-attrib');
    await attrib.waitFor();
    await page.waitForTimeout(500);
    check(await attrib.evaluate(el => el.classList.contains('maplibregl-compact') && !el.classList.contains('maplibregl-compact-show')),
        'the credits start collapsed to the info button');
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

    if (manifest.routes) {
        step(`polish ${name}: route planner alignment`);
        await page.getByRole('button', {name: 'Route', exact: true}).click();
        const sheet = page.getByRole('dialog', {name: 'Route'});
        await sheet.waitFor();
        await page.waitForTimeout(400);
        const boxes = await page.evaluate(() => {
            const r = el => { const b = el.getBoundingClientRect(); return {cx: b.x + b.width / 2, cy: b.y + b.height / 2, w: b.width, h: b.height, right: b.right}; };
            const sheetEl = document.querySelector('[role=dialog]');
            const close = sheetEl.querySelector('button[aria-label="Close"]');
            const locate = sheetEl.querySelector('button[aria-label="My location"]');
            const fields = [...sheetEl.querySelectorAll('button.truncate')].map(r);
            return {close: r(close), locate: r(locate), fields};
        });
        check(Math.abs(boxes.close.cx - boxes.locate.cx) <= 1, `the close and locate buttons share a centre line (${boxes.close.cx} vs ${boxes.locate.cx})`);
        check(Math.abs(boxes.close.w - boxes.locate.w) <= 0.5 && Math.abs(boxes.close.h - boxes.locate.h) <= 0.5,
            `the close and locate buttons are the same size (${boxes.close.w}x${boxes.close.h} vs ${boxes.locate.w}x${boxes.locate.h})`);
        check(boxes.fields.length === 2 && Math.abs(boxes.fields[0].right - boxes.fields[1].right) <= 1,
            `From and To end at the same edge (${JSON.stringify(boxes.fields.map(f => f.right))})`);
        await shot('route');
    }
    await context.close();
}

const browser = await chromium.launch();
let liveServer = null;
let code = 0;
try {
  if (LIVE) {
    liveServer = spawn('python3', ['-m', 'live.server'], {cwd: REPO, stdio: 'inherit',
        env: {...process.env, LIVE_PORT: String(LIVE_PORT), LIVE_ORIGINS: SITE}});
    await new Promise(r => setTimeout(r, 1500));
    await liveScenario(browser);
  } else {
    await viewport(browser, 'phone', {width: 375, height: 812}, true);
    await viewport(browser, 'desktop', {width: 1280, height: 800}, false);
    await polishScenario(browser, 'phone', {width: 390, height: 844}, true);
    await polishScenario(browser, 'desktop', {width: 1280, height: 800}, false);
    if (manifest.offline) {
        await offlineScenario(browser, 'phone', {width: 375, height: 812}, true);
        await offlineScenario(browser, 'desktop', {width: 1280, height: 800}, false);
    } else {
        console.log('skipped offline: the site has no offline index');
    }
    if (manifest.routes) {
        await routingScenario(browser, 'phone', {width: 375, height: 812}, true);
        await routingScenario(browser, 'desktop', {width: 1280, height: 800}, false);
    } else {
        console.log('skipped routing: the site has no routes');
    }
    if (manifest.routes) {
        await followScenario(browser, 'phone', {width: 390, height: 844}, true, path.join(out, 'follow-phone.png'));
        await followScenario(browser, 'desktop', {width: 1280, height: 800}, false);
    } else {
        console.log('skipped follow: the site has no routes');
    }
    if (manifest.basemap) await basemapStep(browser);
    else console.log('skipped: no basemap');
  }
    console.log(`screenshots: ${out}`);
} catch (e) {
    console.error(`[${current}]`, e.message ?? e);
    code = 1;
} finally {
    liveServer?.kill();
    await browser.close();
    servers.forEach(s => s.close());
}
process.exit(code);
