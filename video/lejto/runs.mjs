// The recorded runs of the ski area in area.jpg, as lines in that picture's own pixels: assets/made/runs.js, for "4 789 lesiklás".
//   node video/lejto/runs.mjs        prepare.mjs calls it; needs the frontend's node_modules
// They are read from the live map, which anybody can see, and stay out of the repository like everything in assets/.
import fs from 'node:fs'
import {createRequire} from 'node:module'
import {fileURLToPath, pathToFileURL} from 'node:url'

const from = createRequire(new URL('../../frontend/package.json', import.meta.url)), load = async n => { const m = await import(pathToFileURL(from.resolve(n))); return m.default && !m.VectorTile && !m.PMTiles ? m.default : m }
const {PMTiles} = await load('pmtiles'), {VectorTile} = await load('@mapbox/vector-tile'), pbf = await load('pbf'), Pbf = pbf.PbfReader ?? pbf
const BASE = 'https://tiles.siterkep.hu/', LIFT = 8 // pieces of this class were ridden on a lift (frontend/src/map/style.ts)
const VIEW = {lat: 47.2005, lon: 12.68, zoom: 13.55 - 1, phone: 360, w: 1080, h: 1920}, Z = 14 // the first view of the take `dive` (../shots.mjs, ../film.mjs); the address counts zoom one higher than the map (HASH_ZOOM_OFFSET)

const px = VIEW.w / VIEW.phone, world = 512 * 2 ** VIEW.zoom * px // the whole earth's width, in the picture's pixels
const wx = lon => (lon + 180) / 360, wy = lat => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 }
const x0 = wx(VIEW.lon) - VIEW.w / 2 / world, y0 = wy(VIEW.lat) - VIEW.h / 2 / world, n = 2 ** Z
const tiles = new PMTiles(BASE + (await (await fetch(BASE + 'latest.json')).json()).tracks), runs = new Map(), jobs = []
for (let x = Math.floor(x0 * n); x <= (x0 + VIEW.w / world) * n; x++) for (let y = Math.floor(y0 * n); y <= (y0 + VIEW.h / world) * n; y++) jobs.push([x, y])
for (const [[x, y], t] of (await Promise.all(jobs.map(async j => [j, await tiles.getZxy(Z, ...j)])))) {
  const layer = t && new VectorTile(new Pbf(new Uint8Array(t.data))).layers.pieces
  for (let i = 0; layer && i < layer.length; i++) {
    const f = layer.feature(i)
    if (f.properties.c === LIFT) continue
    for (const line of f.loadGeometry()) {
      const flat = []
      for (const q of line) { const a = Math.round(((x + q.x / layer.extent) / n - x0) * world), b = Math.round(((y + q.y / layer.extent) / n - y0) * world); if (a !== flat.at(-2) || b !== flat.at(-1)) flat.push(a, b) }
      if (flat.length > 2) runs.set(f.properties.d, [...(runs.get(f.properties.d) ?? []), flat])
    }
  }
}
fs.writeFileSync(fileURLToPath(new URL('assets/made/runs.js', import.meta.url)), `window.RUNS = ${JSON.stringify([...runs.values()])}\n`)
console.log(`${runs.size} runs`)
