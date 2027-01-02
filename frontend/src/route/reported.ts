// The lifts and slopes of the route network that today's reports call closed.
import {Heap, LIFT, LONGEST_CLIMB_M, type RouteGraph} from './graph'

/** One lift or slope. */
export interface Reported {
    name: string | null
    lift: boolean
    /** The signed grade of a slope (0 blue, 1 red, 2 black), to name an unnamed one. */
    grade: number | null
    /** Its closed lines on the map. */
    lines: string[]
    edges: number[]
    /** When it was reported. */
    at: string
}

/** What is closed there. A stretch that two slopes share is closed only when both are. */
export function reportedOn(g: RouteGraph, closed: ReadonlyMap<string, string>): Reported[] {
    const found = new Map<number, Reported>()
    if (!closed.size) return []
    g.edges.forEach((e, i) => {
        if (!e.lines || e.up !== undefined || !e.lines.every(l => closed.has(l))) return
        let r = found.get(e.run)
        if (!r) found.set(e.run, r = {name: e.name, lift: e.kind === 0, grade: g.runs[e.run]?.grade ?? null, lines: [], edges: [], at: closed.get(e.lines[0])!})
        r.edges.push(i)
        for (const l of e.lines) {
            if (!r.lines.includes(l)) r.lines.push(l)
            if (Date.parse(closed.get(l)!) < Date.parse(r.at)) r.at = closed.get(l)!
        }
    })
    return [...found.values()]
}

/** Those that a way takes, in its order. */
export function reportedIn(g: RouteGraph, used: Iterable<number>, all: Reported[]): Reported[] {
    if (!all.length) return []
    const of = new Map(all.flatMap(r => r.edges.map(e => [e, r] as const)))
    return [...new Set([...used].flatMap(e => of.get(g.edges[e].up ?? e) ?? []))]
}

/** A closed metre counts like so many open ones: any open way down comes first, else the one with the least that is closed. */
const CLOSED = 1e5

/** Where the reports contradict each other: a lift that runs, and every way down from its top closed. Some way down must be
 *  open; the map has the border between two slopes elsewhere than the resort, or the report is late. Gives the closed edges of
 *  the way with the least of them, each with that lift's name. `shut`: all closed edges. `running`: the lines reported open. */
export function mustBeOpen(g: RouteGraph, shut: ReadonlySet<number>, running: ReadonlySet<string>): Map<number, string | null> {
    const out = new Map<number, string | null>()
    if (!shut.size || !running.size) return out
    const feet = new Set(g.edges.flatMap((e, i) => e.kind === LIFT && !e.down && !shut.has(i) ? [e.from] : []))
    const tops = new Map(g.edges.flatMap((e, i) => e.kind === LIFT && !e.down && !shut.has(i) && !feet.has(e.to) && e.lines?.some(l => running.has(l)) ? [[e.to, e.name] as const] : []))
    for (const [top, name] of tops) {
        const cost = new Map([[top, 0]]), by = new Map<number, number>(), heap = new Heap()
        heap.push(0, top)
        while (heap.size) {
            const [c, v] = heap.pop()
            if (c > cost.get(v)!) continue
            if (feet.has(v)) {
                for (let u = v, i = by.get(u); i !== undefined; u = g.edges[i].from, i = by.get(u)) if (shut.has(i) && !out.has(i)) out.set(i, name)
                break
            }
            for (let k = g.outStart[v]; k < g.outStart[v + 1]; k++) {
                const i = g.out[k], e = g.edges[i]
                if (e.kind === LIFT ? !e.down || shut.has(i) : e.up !== undefined && (shut.has(e.up) || e.len > LONGEST_CLIMB_M)) continue
                const next = c + e.len * (shut.has(i) ? CLOSED : 1)
                if (next < (cost.get(e.to) ?? Infinity)) { cost.set(e.to, next); by.set(e.to, i); heap.push(next, e.to) }
            }
        }
    }
    return out
}
