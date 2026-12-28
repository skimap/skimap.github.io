// The lifts and slopes of the route network that today's reports call closed.
import type {RouteGraph} from './graph'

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
