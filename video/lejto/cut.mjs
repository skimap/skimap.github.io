// Makes the page of a shorter film from the long one: ../renders/<name>/, ready for HyperFrames, never committed.
//   node video/lejto/cut.mjs uploads|features       after prepare.mjs
// The scenes and their times are in <name>.js, the new words and windows in <name>.html, the player in cut.js.
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import {fileURLToPath} from 'node:url'

const name = process.argv[2], here = fileURLToPath(new URL('.', import.meta.url)), video = path.resolve(here, '..'), out = path.join(video, 'renders', name)
const read = f => fs.readFileSync(path.join(here, f), 'utf8'), bar = (k, beat = 0) => 0.45 + 2.7 * k + 0.675 * beat, LONG = 62
const sandbox = {window: {}, Math}
vm.runInNewContext(read('world.js') + ';' + read(`${name}.js`), sandbox)
const cut = sandbox.window.CUT, parts = cut.parts.map((p, i) => ({...p, to: cut.parts[i + 1]?.at ?? cut.length})), seconds = +(2.7 * cut.length).toFixed(3)

/** Where a clip of the long film stands here: with the part that shows most of it; null when none does. */
const place = (from, sec) => {
  const best = parts.filter(p => !p.scene).map(p => { const a = bar(p.long), b = bar(p.long + p.to - p.at); return {p, shown: Math.min(from + sec, b) - Math.max(from, a)} }).sort((a, b) => b.shown - a.shown)[0]
  return best.shown > 0.5 ? from + bar(best.p.at) - bar(best.p.long) : null
}
let html = read('index.html').replace(/data-duration="167\.4"/g, `data-duration="${seconds}"`)
html = html.replace(/<video [^>]*data-start="([\d.]+)" data-duration="([\d.]+)"[^>]*><\/video>/g, (tag, from, sec) => {
  const at = place(+from, +sec); return at === null ? '' : tag.replace(/data-start="[\d.]+"/, `data-start="${+at.toFixed(3)}"`).replace(/data-duration="[\d.]+"/, `data-duration="${cut.longer?.[/id="(\w+)-clip"/.exec(tag)[1]] ?? sec}"`)
})
let track = 10
const own = read(`${name}.html`).replace(/data-own="(\w+)"/g, (_, id) => `data-start="${+cut.clips[id][0].toFixed(3)}" data-duration="${cut.clips[id][1]}"`)
const style = /<style>[\s\S]*?<\/style>/.exec(own)?.[0] ?? '', body = own.replace(style, ''), windows = body.match(/^<div class="app".*$/gm) ?? []
html = html.replace('</head>', `${style}\n</head>`).replace('<canvas id="front"', `${windows.join('\n')}\n<canvas id="front"`).replace('<audio', `${windows.reduce((b, w) => b.replace(w, ''), body)}\n<audio`)
for (const [id, text] of Object.entries(cut.text ?? {})) html = html.replace(new RegExp(`(<div id="${id}">)[\\s\\S]*?(</div>)`), `$1${text}$2`)
html = html.replace(/(<video [^>]*?data-track-index=)"\d+"/g, (_, tag) => `${tag}"${track++}"`) // two of them may be on the screen at once
html = html.replace('<script src="kit.js">', `<script src="${name}.js"></script><script src="kit.js">`).replace('<script src="film2.js"></script>', '<script src="film2.js"></script><script src="own.js"></script><script src="cut.js"></script>')
fs.mkdirSync(out, {recursive: true})
fs.writeFileSync(path.join(out, 'index.html'), html)
for (const f of ['world.js', 'kit.js', 'film.js', 'film2.js', 'cut.js', `${name}.js`, 'hyperframes.json']) fs.copyFileSync(path.join(here, f), path.join(out, f))
fs.rmSync(path.join(out, 'assets'), {recursive: true, force: true})
execFileSync('cp', ['-rl', path.join(here, 'assets'), path.join(out, 'assets')]) // the same files, not copies
const spots = shot => { const j = JSON.parse(fs.readFileSync(path.join(video, 'footage', `${shot}.json`), 'utf8')); return j.taps.map(t => [Math.round(t.x * 1080 / j.size[0]), Math.round(t.y * 1080 / j.size[0])]) }
fs.writeFileSync(path.join(out, 'own.js'), `window.CUT_TOUCHES = ${JSON.stringify((cut.touches ?? []).map(([id, when, i]) => [id, +when.toFixed(3), ...spots(id)[i]]))}\n`)

// The music: the bars of the tune in this film's order, and everything that is tied to a bar of the long film moved along with it.
const long = JSON.parse(execFileSync('python3', [path.join(here, 'score.py'), '--plan'], {encoding: 'utf8'}))
const order = [], here_ = k => { const p = parts.find(q => !q.scene && k >= q.long && k < q.long + q.to - q.at); return p ? +(k - p.long + p.at).toFixed(3) : null }
for (const p of parts) for (let k = Math.ceil(p.at); k < p.to; k++) order.push(p.scene ? cut.tune[p.scene][k - p.at] : long.order[Math.floor(p.long + k - p.at)])
const plan = {length: seconds, order, wait: Object.fromEntries(Object.entries(long.wait).map(([k, v]) => [here_(+k), v]).filter(([k]) => k !== null)), taps: [...long.taps.map(([k, b]) => [here_(k), b]).filter(([k]) => k !== null), ...cut.taps], seventeen: here_(15), filled: here_(56)}
if (order.length !== cut.length || long.order.length !== LONG) throw new Error(`${order.length} bars of music for ${cut.length}`)
fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify(plan))
fs.rmSync(path.join(out, 'assets/made/sound.wav'), {force: true}) // the link to the long film's own
execFileSync('python3', [path.join(here, 'score.py'), path.join(video, 'footage/vsco'), path.join(out, 'assets/made/sound.wav'), path.join(out, 'plan.json')])
console.log(`${out}: ${seconds} s, ${cut.length} bars`)
