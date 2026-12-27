// Finding a resort of the studio by a town near it, as the map's search does. The studio knows a resort by the name the
// day server gives it, so its place comes from the server's list and its towns from the European area there.
import {tileUrl, type Manifest} from '../map/manifest'
import {fold, loadEuAreas, townFor, type EuArea, type Town} from '../map/euAreas'
import {loadResortCentres} from '../day/resortCentres'
import type {ResortList} from '../day/clean'

export type ResortTowns = ReadonlyMap<string, Town[]>

const NEAR_KM = 5 // an area of another name this close has the same towns ("Planai", "Planai & Hochwurzen")

/** The towns near each named resort, nearest first. Two resorts of one name are one row in the studio: it gets the towns
 *  of both. A name the server's list does not have (somebody typed it) takes the area of that very name. */
export function resortTowns(names: string[], centres: ResortList, areas: EuArea[]): Map<string, Town[]> {
  const known = areas.filter(a => a.towns && !a.unnamed)
  const places = new Map<string, [number, number][]>()
  for (const [name, lat, lon] of centres) places.set(name, [...(places.get(name) ?? []), [lat, lon]])
  const out = new Map<string, Town[]>()
  for (const name of names) {
    const found = new Set<EuArea>()
    const at = places.get(name)
    if (!at) known.filter(a => a.name === name).forEach(a => found.add(a))
    for (const [lat, lon] of at ?? []) {
      const kLon = 111.2 * Math.cos(lat * Math.PI / 180)
      const near = known.map(area => ({area, same: area.name === name, km: Math.hypot((area.lat - lat) * 111.2, (area.lon - lon) * kLon)}))
        .filter(x => x.km <= (x.same ? 3 * NEAR_KM : NEAR_KM))
        .sort((a, b) => Number(b.same) - Number(a.same) || a.km - b.km)
      if (near.length) found.add(near[0].area)
    }
    const towns = [...found].flatMap(a => a.towns ?? []).sort((a, b) => a.km - b.km)
    if (towns.length) out.set(name, towns)
  }
  return out
}

/** The resorts that a query finds by a town and not by their own name, nearest first, each with that town. */
export function byTown(names: string[], towns: ResortTowns, query: string): {resort: string; town: string}[] {
  const q = fold(query.trim())
  if (!q) return []
  return names.flatMap(resort => {
    const town = fold(resort).includes(q) ? null : townFor(towns.get(resort), q)
    return town ? [{resort, ...town}] : []
  }).sort((a, b) => Number(b.starts) - Number(a.starts) || a.km - b.km).map(({resort, name}) => ({resort, town: name}))
}

/** What resortTowns needs, fetched; without it (an older map, no connection) the studio finds resorts by name only. */
export async function loadTownSources(m: Manifest): Promise<{centres: ResortList; areas: EuArea[]} | null> {
  if (!m.areas) return null
  try {
    // the studio is one folder below the site's files
    const [centres, areas] = await Promise.all([loadResortCentres(fetch, '../day-resorts.json'), loadEuAreas(tileUrl(m, 'areas'))])
    return {centres, areas}
  } catch { return null }
}
