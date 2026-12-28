// Every number the film may show, read from the live map. Run it on the day of the render and again on the day of posting:
//   node video/facts.mjs            prints the table
//   node video/facts.mjs --write    also writes video/FACTS.md
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'

const BASE = 'https://tiles.siterkep.hu'
const get = async p => {
  const r = await fetch(`${BASE}/${p}`)
  if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`)
  return r.json()
}
const m = await get('latest.json')
const [descents, segments, areas] = await Promise.all([get(m.descents), get(m.segstats), get(m.areas)])

const n = x => Math.round(x).toLocaleString('en-GB')
const sum = (rows, k) => rows.reduce((a, r) => a + (r[k] ?? 0), 0)
const segs = Object.entries(segments)
const single = segs.filter(([, s]) => s.passes === 1).length
const recorded = [...areas.areas, ...(areas.more ?? [])].filter(a => a.tracked)
const hu = recorded.filter(a => a.country === 'HU').map(a => a.name)

// Section ids can change with a build, so the opening case is found by what it is.
const [id, hook] = segs.filter(([, s]) => /Alpincenterpiste/.test(s.run ?? '') && s.signed === 0 && s.verdict === 'steeper')
  .sort((a, b) => b[1].passes - a[1].passes || b[1].avg - a[1].avg)[0] ?? []

const rows = [
  ['Recorded runs, their length, their height', `${n(descents.length)}; ${n(sum(descents, 'len') / 1000)} km; ${n(sum(descents, 'drop') / 1000)} km`, '`descents.json`: count, sum of `len`, sum of `drop`'],
  ['Ski areas somebody recorded in; of these in Hungary', `${recorded.length}; ${hu.length} (${hu.join(', ')})`, '`areas.json`: `tracked` in `areas` and `more`, `country`'],
  ['Slope sections; resting on one recorded run', `${n(segs.length)}; ${n(single)} (${Math.round(100 * single / segs.length)} %)`, '`segments.json`: count, `passes` = 1'],
  ['The opening case', hook ? `section \`${id}\`: run ${hook.run}, marked blue, average ${hook.avg} %, steepest part ${hook.max} %, ${hook.passes} recorded runs, at ${hook.c[1]}, ${hook.c[0]}` : '**NOT FOUND: the opening shot is not true any more**', '`segments.json`: `run`, `signed` 0, verdict `steeper`, most `passes`, then the highest `avg`'],
]
const text = `# Facts for the film

Read from the live map by \`node video/facts.mjs --write\` on ${new Date().toISOString().slice(0, 10)}. Map build \`${m.version}\`, built ${m.built}.
The map changes every night: run it again on the day of the render and on the day of posting.

| Fact | Value | From |
|---|---|---|
${rows.map(r => `| ${r.join(' | ')} |`).join('\n')}
`
console.log(text)
if (process.argv.includes('--write')) fs.writeFileSync(fileURLToPath(new URL('FACTS.md', import.meta.url)), text)
if (!hook) process.exit(1)
