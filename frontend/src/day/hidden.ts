// Descents the owner hid after reports: the server lists their files, the map filters them out.
import {useEffect, useState} from 'react'
import type {DescentStats} from '../map/descents'
import {dayEnabled, hiddenFiles} from './client'

export const REFRESH_MS = 10 * 60 * 1000

/** Maps "day-abc-1" to the ids of the records whose file is "day-abc-1.gpx". */
export function hiddenDescentIds(files: string[], stats: DescentStats[]): number[] {
  const hidden = new Set(files.map(f => `${f}.gpx`))
  const ids: number[] = []
  for (const s of stats) if (hidden.has(s.file)) ids.push(s.id)
  return ids
}

/** Fetches the hidden files now and every REFRESH_MS; does nothing when the day server is off. */
export function watchHidden(onFiles: (files: string[]) => void, enabled = dayEnabled()): () => void {
  if (!enabled) return () => {}
  let live = true
  const load = async () => {
    const r = await hiddenFiles()
    if (live && r.ok && Array.isArray(r.data?.files)) onFiles(r.data.files.filter(f => typeof f === 'string'))
  }
  void load()
  const timer = setInterval(load, REFRESH_MS)
  return () => { live = false; clearInterval(timer) }
}

const NONE: number[] = []

/** Ids of the hidden descents among `stats` (empty while unknown). */
export function useHiddenDescents(stats: DescentStats[] | null): number[] {
  const [files, setFiles] = useState<string[]>([])
  useEffect(() => watchHidden(setFiles), [])
  const [ids, setIds] = useState<number[]>(NONE)
  useEffect(() => {
    const next = stats && files.length ? hiddenDescentIds(files, stats) : NONE
    setIds(prev => prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next)
  }, [files, stats])
  return ids
}
