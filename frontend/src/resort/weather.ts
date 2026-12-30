// The weather on a resort's card: which point is asked, and what the hours say about each ski day.
import {type EuArea, loadEuAreas} from '../map/euAreas'
import type {LatLon} from '../route/graph'
import {addDays, localParts} from '../sun/clock'
import {memoize} from '../sun/findSun'
import type {Forecast, ForecastPlace, Hour} from '../sun/forecast'
import {loadSunDirectory, type SunDeps, type SunDirectory} from '../sun/format'
import type {Resort} from './resorts'

/** Where the weather is asked; `tz`: the resort's own clock. */
export interface WeatherPlace extends ForecastPlace { tz: string }
export type Sky = 'sun' | 'part' | 'cloud' | 'rain' | 'snow'
/** `temp`: °C at noon. `snow`: cm since the lifts closed the day before. */
export interface SkiDay { ymd: string; today: boolean; sky: Sky; temp: number; snow: number }

export const CARD_DAYS = 5
/** The lifts open and close about then: a day's sky is what lies between, and after it the card begins with tomorrow. */
const OPEN = 9, CLOSE = 16
/** A sun area this near to the middle of the card's area is the same place; names are not always written alike. */
const SAME_KM = 1
/** How far a sun area may be to lend its height to one of which none is known. */
const LEND_KM = 15

/** Countries of the map on another clock than Central Europe's (Russia's slopes in the east are an hour or two off). */
const CLOCKS: Record<string, string> = {
    GB: 'Europe/London', IE: 'Europe/London', PT: 'Europe/London', IS: 'Atlantic/Reykjavik',
    BG: 'Europe/Athens', CY: 'Europe/Athens', EE: 'Europe/Athens', FI: 'Europe/Athens', GR: 'Europe/Athens', LB: 'Europe/Athens',
    LT: 'Europe/Athens', LV: 'Europe/Athens', MD: 'Europe/Athens', RO: 'Europe/Athens', UA: 'Europe/Athens',
    BY: 'Europe/Moscow', RU: 'Europe/Moscow', TR: 'Europe/Moscow', AM: 'Asia/Tbilisi', AZ: 'Asia/Tbilisi', GE: 'Asia/Tbilisi',
}

/** Central Europe's: of most of the map. */
export const HOME_CLOCK = 'Europe/Vienna'
const clockOf = (country: string | null | undefined): string => CLOCKS[country ?? ''] ?? HOME_CLOCK

const middle = ([w, s, e, n]: Resort['box']): LatLon => [(s + n) / 2, (w + e) / 2]
const km = ([lat, lon]: LatLon, to: {lat: number; lon: number}) =>
    Math.hypot((to.lat - lat) * 111.2, (to.lon - lon) * 111.2 * Math.cos(lat * Math.PI / 180))

/** The clock at a place: of the nearest ski area. */
export const zoneAt = (at: LatLon, areas: EuArea[]): string =>
    clockOf(areas.reduce<{area?: EuArea; far: number}>((best, area) => { const far = km(at, area); return far < best.far ? {area, far} : best }, {far: Infinity}).area?.country)

const byDistance = (resort: Resort, sun: SunDirectory | null) =>
    (sun?.resorts ?? []).map(info => ({info, km: km(middle(resort.box), info)})).sort((a, b) => a.km - b.km)

/** The point of a recorded area that has sun data: the sun view's, so that both show one forecast. */
export function sunPlace(resort: Resort, sun: SunDirectory | null): WeatherPlace | null {
    const near = byDistance(resort, sun)
    const {info} = near.find(x => x.info.name === resort.name) ?? near.find(x => x.km <= SAME_KM) ?? {}
    return info ? {name: info.name, lat: info.lat, lon: info.lon, elev: info.elev, tz: info.tz} : null
}

/** The point of any other area: its row in the list of areas. Where that has no height, the nearest sun area lends its own. */
export function rowPlace(resort: Resort, row: EuArea | undefined, sun: SunDirectory | null): WeatherPlace | null {
    const [lat, lon] = middle(resort.box)
    const elev = row?.elev ?? byDistance(resort, sun).find(x => x.km <= LEND_KM)?.info.elev
    if (elev === undefined) return null
    return {name: `area:${resort.id}`, lat: row?.lat ?? lat, lon: row?.lon ?? lon, elev, tz: clockOf(resort.country)}
}

const dirs = new Map<string, Promise<SunDirectory>>()

/** Where an area's weather is asked. Null when it has none: a lift pass spans many valleys, and one number would be
 *  wrong for most of them. */
export async function weatherPlace(resort: Resort, urls: {sun?: string; areas?: string}, deps: SunDeps): Promise<WeatherPlace | null> {
    if (resort.pass) return null
    const {sun: url, areas} = urls
    const sun = url && !resort.estimated ? await memoize(dirs, url, () => loadSunDirectory(url, deps)).catch(() => null) : null
    const known = sunPlace(resort, sun)
    if (known) return known
    const rows = areas ? await loadEuAreas(areas, deps.fetch).catch(() => []) : []
    return rowPlace(resort, rows.find(a => a.id === resort.id), sun)
}

const at = (ymd: string, hour: number) => `${ymd}T${String(hour).padStart(2, '0')}:00`
const sum = (hours: Hour[], of: (h: Hour) => number | null | undefined) => hours.reduce((s, h) => s + (of(h) ?? 0), 0)

/** One ski day, or null when the forecast does not hold all of it. */
function skiDay(hours: Hour[], ymd: string, today: string): SkiDay | null {
    // An hour's snow and rain are what fell in the hour before it.
    const since = hours.filter(h => h.t > at(addDays(ymd, -1), CLOSE) && h.t <= at(ymd, CLOSE))
    const open = since.filter(h => h.t > at(ymd, OPEN))
    const noon = open.find(h => h.t === at(ymd, 12))
    if (since.length < 23 || !noon || noon.temp === null) return null // 23: the clocks change in the night
    if (since.some(h => h.snow === null) || open.some(h => h.cloud === null)) return null
    const cloud = sum(open, h => h.cloud) / open.length
    const rain = sum(open, h => h.rain), flakes = sum(open, h => h.snow)
    // 7 cm of snow are 10 mm of water: what falls more of names the day
    const sky: Sky = rain >= 1 && rain > flakes / 0.7 ? 'rain' : flakes >= 1 ? 'snow' : cloud < 30 ? 'sun' : cloud < 70 ? 'part' : 'cloud'
    return {ymd, today: ymd === today, sky, temp: noon.temp, snow: sum(since, h => h.snow)}
}

/** The next ski days: from today, or from tomorrow once the lifts have closed; as many as the forecast holds. */
export function skiDays(f: Forecast, now: Date, tz: string): SkiDay[] {
    const {ymd, minutes} = localParts(now, tz)
    const first = minutes >= CLOSE * 60 ? 1 : 0
    const days: SkiDay[] = []
    for (let i = 0; i < CARD_DAYS; i++) {
        const day = skiDay(f.hours, addDays(ymd, first + i), ymd)
        if (!day) break
        days.push(day)
    }
    return days
}
