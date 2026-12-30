// The per-area route files of the European ski areas (tools/europe_routes.py): the index of boxes,
// picking the areas a point is in, and merging their graphs so the router itself stays unchanged.
import {outEdges, type LatLon, type RouteGraph} from './graph'
import {TILES_BASE, type Manifest} from '../map/manifest'

export interface AreaEntry { id: string; west: number; south: number; east: number; north: number; hash: string }
export interface AreaIndex { areas: AreaEntry[] }

const PAD_M = 500
const M_PER_DEG = 6371008.8 * Math.PI / 180

export function parseIndex(json: unknown): AreaIndex {
    const j = json as {format?: unknown; areas?: unknown} | null
    if (!j || typeof j !== 'object' || j.format !== 1 || !Array.isArray(j.areas)) throw new Error('routes-eu.json: unsupported')
    return {areas: (j.areas as unknown[][]).map(r => ({
        id: String(r[0]), west: r[1] as number, south: r[2] as number, east: r[3] as number, north: r[4] as number, hash: String(r[5]),
    }))}
}

/** The areas whose box (padded 500 m) holds the point [lat, lon], the smallest box first. */
export function areasAt(index: AreaIndex, [lat, lon]: LatLon): AreaEntry[] {
    const dLat = PAD_M / M_PER_DEG
    const dLon = PAD_M / (M_PER_DEG * Math.max(0.01, Math.cos(lat * Math.PI / 180)))
    const size = (a: AreaEntry) => (a.east - a.west) * (a.north - a.south)
    return index.areas
        .filter(a => lat >= a.south - dLat && lat <= a.north + dLat && lon >= a.west - dLon && lon <= a.east + dLon)
        .sort((a, b) => size(a) - size(b))
}

/** The areas whose box meets the extent [west, south, east, north] (touching counts). */
export function areasMeeting(index: AreaIndex, [west, south, east, north]: [number, number, number, number]): AreaEntry[] {
    return index.areas.filter(a => a.west <= east && a.east >= west && a.south <= north && a.north >= south)
}

/** Where an area's route file is, relative to the tiles base (like tileUrl). */
export function areaFileUrl(_m: Manifest, hash: string): string {
    return `${TILES_BASE}/routes/eu/${hash}.json`
}

/** Route planning exists for tracked resorts (routes.json), for the European areas, or both. */
export function hasRoutes(m: Manifest): boolean {
    return !!(m.routes || m.routeseu)
}

/** One graph out of several: indices are offset, nothing links the parts. */
export function mergeGraphs(graphs: RouteGraph[]): RouteGraph {
    if (graphs.length === 1) return graphs[0]
    const nodes: RouteGraph['nodes'] = [], ids: string[] = [], edges: RouteGraph['edges'] = []
    const runs: RouteGraph['runs'] = [], geoms: RouteGraph['geoms'] = [], cum: number[][] = [], z: (number | null)[] = []
    for (const g of graphs) {
        const nodeAt = nodes.length, geomAt = geoms.length, runAt = runs.length, edgeAt = edges.length
        nodes.push(...g.nodes)
        for (let i = 0; i < g.nodes.length; i++) { ids.push(g.ids[i] ?? ''); z.push(g.z?.[i] ?? null) }
        runs.push(...g.runs)
        geoms.push(...g.geoms)
        cum.push(...g.cum)
        for (const e of g.edges) {
            edges.push({...e, from: e.from + nodeAt, to: e.to + nodeAt,
                geom: e.geom >= 0 ? e.geom + geomAt : -1, run: e.run >= 0 ? e.run + runAt : -1,
                ...(e.up === undefined ? {} : {up: e.up + edgeAt}), ...(e.back === undefined ? {} : {back: e.back + edgeAt})})
        }
    }
    return {nodes, ids, edges, runs, geoms, cum, ...outEdges(nodes.length, edges), z}
}
