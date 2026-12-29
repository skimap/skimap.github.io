// What the studio shows before the nightly build: which published tracks to hide, the edited lines to
// draw instead, the extent of a view and the to-do groups.
import type {Feature, FeatureCollection, LineString, MultiPolygon, Polygon, Position} from 'geojson'
import type {DescentStats} from '../map/descents'
import type {ResortData, StudioReport, TrackRow} from './api'
import {applyEdits} from './edits'
import type {SegTodoItem} from './segTodo'

/** Changed after the build the map shows was made. */
export const isPending = (row: TrackRow, builtIso: string): boolean =>
  row.changed !== null && row.changed * 1000 > Date.parse(builtIso)

/** The published descents that come from this track: archive `<id>.gpx`, visitor `<id>-<n>….gpx`. */
function descentsOf(row: TrackRow, stats: DescentStats[]): DescentStats[] {
  return stats.filter(s => row.source === 'archive' ? s.file === row.id + '.gpx' : s.file.startsWith(row.id + '-'))
}

/** Its points are not those of the published line any more: it is trimmed, cut, or a removed part was put back. */
const redrawn = (row: TrackRow): boolean => row.edits !== null || !!row.restored

/** Descents of pending rows that are not on the map any more or are edited: the map hides them, the preview redraws them. */
export function hiddenDescentsFor(rows: TrackRow[], stats: DescentStats[], builtIso: string, previewed?: Set<string>): number[] {
  const ids = new Set<number>()
  for (const row of rows) {
    if (!isPending(row, builtIso) || (row.state === 'map' && !redrawn(row))) continue
    // An edited row on the map loses its published line only once its edited line is there to replace it.
    if (row.state === 'map' && previewed && !previewed.has(row.id)) continue
    for (const s of descentsOf(row, stats)) ids.add(s.id)
  }
  return stats.filter(s => ids.has(s.id)).map(s => s.id)
}

export const PREVIEW_MAX = 50

/** The rows whose points the preview needs: on the map and pending, edited or new since the build (no published
 *  descent; with unknown stats, edited rows only). A row changed only by accept or meta keeps its published line. Newest change first, at most `max`. */
export function previewRows(rows: TrackRow[], stats: DescentStats[] | null, builtIso: string, max = PREVIEW_MAX): TrackRow[] {
  return rows
    .filter(r => r.state === 'map' && isPending(r, builtIso) && (redrawn(r) || (stats !== null && descentsOf(r, stats).length === 0)))
    .sort((a, b) => (b.changed ?? 0) - (a.changed ?? 0))
    .slice(0, max)
}

/** The edited line of each track on the map; pieces hold [lat, lon, …] points, the lines [lon, lat]. */
export function previewLines(tracks: {row: TrackRow; pieces: number[][][]}[]): FeatureCollection<LineString> {
  const features: Feature<LineString>[] = []
  for (const {row, pieces} of tracks) {
    if (row.state !== 'map') continue
    for (const [, run] of applyEdits(pieces, row.edits)) {
      features.push({type: 'Feature', properties: {id: row.id},
        geometry: {type: 'LineString', coordinates: run.map(p => [p[1], p[0]])}})
    }
  }
  return {type: 'FeatureCollection', features}
}

const positions = (g: Polygon | MultiPolygon): Position[] =>
  (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).flat(2) as unknown as Position[]

/** [west, south, east, north] around the rows' boxes and the shapes, or null when there is nothing to frame. */
export function boundsOf(rows: TrackRow[], shapes: (Polygon | MultiPolygon)[]): [number, number, number, number] | null {
  let b: [number, number, number, number] | null = null
  const add = (w: number, s: number, e: number, n: number) => {
    b = b === null ? [w, s, e, n] : [Math.min(b[0], w), Math.min(b[1], s), Math.max(b[2], e), Math.max(b[3], n)]
  }
  for (const r of rows) if (r.bbox) add(...r.bbox)
  for (const shape of shapes) for (const [x, y] of positions(shape)) add(x, y, x, y)
  return b
}

export interface TodoGroups { new: TrackRow[]; reports: StudioReport[]; unsorted: TrackRow[]; segments: SegTodoItem[] }

export function todoGroups(data: ResortData, segItems: SegTodoItem[], resort: string | null): TodoGroups {
  return {
    new: data.tracks.filter(r => r.state === 'map' && !r.checked),
    reports: data.reports,
    unsorted: data.tracks.filter(r => r.state === 'unsorted'),
    segments: segItems.filter(i => i.resort === resort),
  }
}
