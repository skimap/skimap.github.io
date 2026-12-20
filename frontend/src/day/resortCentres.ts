// The resort centres the day server cleans with (day/resorts.json), so the preview erases exactly what the server erases.
import type {ResortList} from './clean'

let loaded: Promise<ResortList> | null = null

/** day-resorts.json is a copy of day/resorts.json (a test keeps them equal); fetched once, when a day is first picked.
 *  When it cannot be fetched the list is empty: the preview then erases the radius at every end, the safe side. */
export function loadResortCentres(fetchFn: typeof fetch = fetch, url = `${import.meta.env.BASE_URL}day-resorts.json`): Promise<ResortList> {
  if (!loaded) {
    const p: Promise<ResortList> = (async () => {
      const res = await fetchFn(url)
      if (!res.ok) throw new Error(`resorts ${res.status}`)
      const rows = await res.json() as unknown
      if (!Array.isArray(rows)) throw new Error('resorts shape')
      return rows.map(r => [String(r[0]), Number(r[1]), Number(r[2])] as [string, number, number])
    })()
    loaded = p
    p.catch(() => { if (loaded === p) loaded = null })
  }
  return loaded.catch(() => [])
}

/** For tests. */
export const _forgetResortCentres = () => { loaded = null }
