// Picking a track on the studio map, as pure logic: which tracks lie under a click, and which one a repeated
// click moves to.

export interface LastClick { x: number; y: number; index: number }

/** A click this close (px) to the last one is the same spot. */
export const SAME_SPOT = 4

/** The distinct track ids under a click, in the order given (topmost first). A click at the same spot as the last
 *  one moves on to the next track and wraps; a click elsewhere starts at the first. */
export function pickAt(features: {id: string}[], last: LastClick | null, x: number, y: number): {ids: string[]; index: number} {
  const ids = [...new Set(features.map(f => f.id))]
  const again = last !== null && Math.hypot(x - last.x, y - last.y) <= SAME_SPOT
  return {ids, index: ids.length === 0 ? 0 : again ? (last.index + 1) % ids.length : 0}
}

/** Each published descent's track: an archive file `<id>.gpx`, a ski day's `<id>-<n>….gpx`. */
export function descentTrackIds(stats: {id: number; file: string}[], rows: {id: string; source: 'day' | 'archive'}[]): Map<number, string> {
  const archive = new Set(rows.filter(r => r.source === 'archive').map(r => r.id))
  const days = new Set(rows.filter(r => r.source === 'day').map(r => r.id))
  const out = new Map<number, string>()
  for (const s of stats) {
    const stem = s.file.endsWith('.gpx') ? s.file.slice(0, -4) : s.file
    if (archive.has(stem)) { out.set(s.id, stem); continue }
    for (let cut = stem.lastIndexOf('-'); cut > 0; cut = stem.lastIndexOf('-', cut - 1)) {
      const id = stem.slice(0, cut)
      if (days.has(id)) { out.set(s.id, id); break }
    }
  }
  return out
}

/** The track a rendered line belongs to: an edited line carries `id`, a published descent `d`. */
export function featureTrackId(props: Record<string, unknown> | null, trackOf: ReadonlyMap<number, string>): string | null {
  if (!props) return null
  if (typeof props.id === 'string') return props.id
  return typeof props.d === 'number' ? trackOf.get(props.d) ?? null : null
}
