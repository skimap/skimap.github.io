// A small network for the tests of ways, stops and avoided places.
import {parseRoutes, type LatLon} from './graph'

const M_PER_DEG = 111195, COS = Math.cos(47 * Math.PI / 180)
export const pt = (x: number, y: number): [number, number] => [12 + x / (M_PER_DEG * COS), 47 + y / M_PER_DEG]
export const ll = (x: number, y: number): LatLon => [47 + y / M_PER_DEG, 12 + x / (M_PER_DEG * COS)]

// T, the top, and V, the valley 3 km below. Three slopes of their own lead down: Mid (600 s), West (660 s), East (780 s).
// Slow leads down as well and takes 40 minutes. The lift goes back up beside Mid. X is a slope that ends nowhere.
const T = 0, V = 1, W = 2, E = 3, M = 4, X = 5
const NODES: [number, number][] = [[0, 3000], [0, 0], [-1500, 1500], [1500, 1500], [0, 1500], [300, 4000]]
const RUNS: [string | null, number][] = [['Mid', 1], ['West', 0], ['East', 2], ['Slow', 0], ['Lift', 0], ['X', 0]]
const EDGES: [number, number, number, number, number | null, number, number, number][] = [
    [T, M, 1, 300, 30, 0, 0, 0], [M, V, 1, 300, 30, 0, 0, 1],
    [T, W, 1, 330, 20, 0, 1, 2], [W, V, 1, 330, 20, 0, 1, 3],
    [T, E, 1, 390, 50, 0, 2, 4], [E, V, 1, 390, 50, 0, 2, 5],
    [T, V, 1, 2400, 10, 0, 3, 6],
    [V, T, 0, 600, null, 0, 4, 7],
    [T, X, 1, 60, 10, 0, 5, 8],
]
const GEOMS: [number, number][][] = [[[0, 3000], [0, 1500]], [[0, 1500], [0, 0]], [[0, 3000], [-1500, 1500]], [[-1500, 1500], [0, 0]],
    [[0, 3000], [1500, 1500]], [[1500, 1500], [0, 0]], [[0, 3000], [3000, 1500], [0, 0]], [[0, 0], [20, 1500], [0, 3000]], [[0, 3000], [300, 4000]]]
type Edge = [number, number, number, number, number | null, number, number, number, number[]?, number?]
/** The network with more on it: nodes from 6 on, runs from 6 on, lines from 9 on. */
export const net = (more: {nodes?: [number, number][]; runs?: [string | null, number][]; edges?: Edge[]; geoms?: [number, number][][]} = {}) => parseRoutes({format: 2, ids: [],
    nodes: [...NODES, ...more.nodes ?? []].map(([x, y]) => pt(x, y)), runs: [...RUNS, ...more.runs ?? []], edges: [...EDGES, ...more.edges ?? []],
    geoms: [...GEOMS, ...more.geoms ?? []].map(l => l.map(([x, y]) => pt(x, y)))})
export const g = net()
