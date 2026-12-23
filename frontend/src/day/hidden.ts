// What was hidden since the map was built: the server lists the descents' files and, per map version, the
// slope section ids; the map filters them out.
import {useCallback, useEffect, useMemo, useState, useSyncExternalStore} from 'react'
import type {DescentStats} from '../map/descents'
import {sectionsVersion} from '../map/manifest'
import {foreignSections, subscribeForeign} from '../offline/foreign'
import {dayEnabled, hiddenFiles} from './client'

export const REFRESH_MS = 10 * 60 * 1000

/** Maps "day-abc-1" to the ids of the records whose file is "day-abc-1.gpx". */
export function hiddenDescentIds(files: string[], stats: DescentStats[]): number[] {
  const hidden = new Set(files.map(f => `${f}.gpx`))
  const ids: number[] = []
  for (const s of stats) if (hidden.has(s.file)) ids.push(s.id)
  return ids
}

/** The hidden section ids of the map version `version`, and of the one that cut the sections at `path`
 *  (manifest.segments), so that a hide made while a build ran holds when they did not change. None for any
 *  other shape of answer, and none once `foreign` tiles of another version are on the map
 *  (offline/foreign.ts). */
export function hiddenSegmentIds(segments: unknown, version: string, foreign = false, path?: string): string[] {
  if (foreign) return []
  const found = [...new Set([version, sectionsVersion(path) ?? version])].flatMap(v => {
    const ids: unknown = (segments as Record<string, unknown> | null | undefined)?.[v]
    return Array.isArray(ids) ? ids.filter((s): s is string => typeof s === 'string') : []
  })
  return [...new Set(found)]
}

/** Whether the open section card is of a section that is hidden now, so it closes. */
export const cardHidden = (segment: string | null, hidden: string[]): boolean =>
  segment !== null && hidden.includes(segment)

/** Fetches the hidden files now and every REFRESH_MS; does nothing when the day server is off. */
export function watchHidden(onHidden: (files: string[], segments: unknown) => void,
  enabled = dayEnabled()): () => void {
  if (!enabled) return () => {}
  let live = true
  const load = async () => {
    const r = await hiddenFiles()
    if (live && r.ok && Array.isArray(r.data?.files)) {
      onHidden(r.data.files.filter(f => typeof f === 'string'), r.data.segments)
    }
  }
  void load()
  const timer = setInterval(load, REFRESH_MS)
  return () => { live = false; clearInterval(timer) }
}

const NONE: number[] = []

/** Ids of the hidden descents among `stats` (empty while unknown) with a way to add one at once, and the
 *  hidden section ids of the map shown (its version, and manifest.segments). */
export function useHiddenSet(stats: DescentStats[] | null, version = '', path?: string):
  {ids: number[]; segments: string[]; add: (file: string) => void} {
  const [polled, setPolled] = useState<string[]>([])
  const [sections, setSections] = useState<unknown>(undefined)
  const [added, setAdded] = useState<string[]>([])
  useEffect(() => watchHidden((files, segments) => { setPolled(files); setSections(segments) }), [])
  // Keyed by its text, so a poll with the same answer keeps the same array and the map's filters stand.
  const foreign = useSyncExternalStore(subscribeForeign, foreignSections)
  const key = JSON.stringify(hiddenSegmentIds(sections, version, foreign, path))
  const segments = useMemo(() => JSON.parse(key) as string[], [key])
  const add = useCallback((file: string) => setAdded(a => a.includes(file) ? a : [...a, file]), [])
  const [ids, setIds] = useState<number[]>(NONE)
  useEffect(() => {
    const files = added.length ? [...new Set([...polled, ...added])] : polled
    const next = stats && files.length ? hiddenDescentIds(files, stats) : NONE
    setIds(prev => prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next)
  }, [polled, added, stats])
  return {ids, segments, add}
}

/** Ids of the hidden descents among `stats` (empty while unknown). */
export const useHiddenDescents = (stats: DescentStats[] | null): number[] => useHiddenSet(stats).ids
