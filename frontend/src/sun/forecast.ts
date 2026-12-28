// Open-Meteo hourly forecast: cloud (low + mid), temperature, snowfall and rain around a resort.
// Our own server hands out one forecast per area to everyone; the phone asks Open-Meteo itself when it cannot,
// unless the site is built without the free service (docs/setup-weather.md).
// Anything missing or odd becomes null, and a null cloud means "no forecast" for that hour.
import {addDays} from './clock'
import type {SunResortInfo} from './format'

export interface Hour { t: string; temp: number | null; cloud: number | null; snow: number | null;
    /** Millimetres; absent where the forecast has none (a server from before it, a kept forecast). */
    rain?: number }
/** `own`: made by our own weather server, not by the free service. */
export interface Forecast { fetchedAt: number; hours: Hour[]; own?: boolean }

export const FORECAST_MAX_AGE_MS = 3 * 24 * 3600_000;
export const FORECAST_REUSE_MS = 30 * 60_000;
const FETCH_TIMEOUT_MS = 8000;
/** Our server may take this long: it fetches what a new region needs, and may ask Open-Meteo itself after that
 *  (OWN_TIMEOUT and TIMEOUT in live/forecast.py). */
const SHARED_TIMEOUT_MS = 35_000;
/** Without an answer by now, the server is asked for a sign of life; without one in the time after it, it is down. */
const SHARED_SLOW_MS = 5000;
const ALIVE_TIMEOUT_MS = 5000;
/** A shared forecast older than this is only used when Open-Meteo gives none. The server asks once an hour. */
const SHARED_FRESH_MS = 3700_000;
/** Forecasts kept at once: people look at many ski areas, and the storage is shared with everything the app keeps. */
export const KEEP = 30;
/** Today and the five days after it, as live/forecast.py asks. */
const DAYS = 6;
const CACHE_PREFIX = 'skimap-sun-forecast:';
const HOUR_T = /^\d{4}-\d{2}-\d{2}T\d{2}:00$/;

export function forecastUrl(lat: number, lon: number, elev: number): string {
    const q = new URLSearchParams({
        latitude: lat.toFixed(4),
        longitude: lon.toFixed(4),
        elevation: String(Math.round(elev)),
        hourly: 'temperature_2m,cloud_cover_low,cloud_cover_mid,cloud_cover_high,snowfall,rain,showers,is_day',
        timezone: 'auto',
        past_days: '1',
        forecast_days: String(DAYS),
    });
    return `https://api.open-meteo.com/v1/forecast?${q.toString().replace(/%2C/g, ',')}`;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function parseForecast(json: unknown, fetchedAt: number): Forecast | null {
    const h = (json as {hourly?: Record<string, unknown>} | null)?.hourly;
    if (!h || typeof h !== 'object') return null;
    const cols = [h.time, h.temperature_2m, h.cloud_cover_low, h.cloud_cover_mid, h.snowfall];
    if (!cols.every(Array.isArray)) return null;
    const [time, temp, low, mid, snow] = cols as unknown[][];
    if (time.length === 0 || [temp, low, mid, snow].some(c => c.length !== time.length)) return null;
    const wet = [h.rain, h.showers].filter((c): c is unknown[] => Array.isArray(c) && c.length === time.length);
    const hours: Hour[] = [];
    for (let i = 0; i < time.length; i++) {
        const t = time[i];
        if (typeof t !== 'string' || !HOUR_T.test(t)) return null;
        const l = num(low[i]);
        const m = num(mid[i]);
        const rain = wet.length ? wet.map(c => num(c[i])) : [null];
        hours.push({t, temp: num(temp[i]), cloud: l === null || m === null ? null : Math.min(100, Math.max(0, l + m)), snow: num(snow[i]),
            ...(rain.every(v => v !== null) && {rain: rain.reduce<number>((sum, v) => sum + v!, 0)})});
    }
    return {fetchedAt, hours};
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The forecast hour the time falls in, or null when it is missing or has no cloud value. */
export function hourAt(f: Forecast | null, ymd: string, minutes: number): Hour | null {
    if (!f) return null;
    const t = `${ymd}T${pad(Math.floor(minutes / 60))}:00`;
    const hour = f.hours.find(x => x.t === t);
    return hour && hour.cloud !== null ? hour : null;
}

/** Snowfall in cm over the 24 hourly values ending at the hour of the time; null unless all are present. */
export function snowLast24h(f: Forecast | null, ymd: string, minutes: number): number | null {
    if (!f) return null;
    const end = Math.floor(minutes / 60);
    let sum = 0;
    for (let k = 0; k < 24; k++) {
        const abs = end - k;
        const day = Math.floor(abs / 24);
        const t = `${addDays(ymd, day)}T${pad(abs - day * 24)}:00`;
        const snow = f.hours.find(x => x.t === t)?.snow;
        if (typeof snow !== 'number' || !Number.isFinite(snow)) return null;
        sum += snow;
    }
    return sum;
}

export interface ForecastStorage extends Pick<Storage, 'getItem' | 'setItem'>, Partial<Pick<Storage, 'removeItem' | 'key' | 'length'>> {}
/** What a forecast is asked for; `name` is what it is kept under. */
export type ForecastPlace = Pick<SunResortInfo, 'name' | 'lat' | 'lon' | 'elev'>
export type ForecastSource = 'network' | 'cache' | 'cache-offline' | 'none'

interface Stored { t: number; name: string; forecast: Forecast }

/** A stored forecast for this resort that is not corrupt, not from the future and not older than the limit. */
function readCache(info: ForecastPlace, storage: ForecastStorage | undefined, now: number): Forecast | null {
    try {
        const raw = storage?.getItem(CACHE_PREFIX + info.name);
        if (!raw) return null;
        const s = JSON.parse(raw) as Partial<Stored> | null;
        if (!s || typeof s !== 'object' || typeof s.t !== 'number' || !Number.isFinite(s.t)) return null;
        if (s.name !== undefined && s.name !== info.name) return null;
        if (s.t > now || now - s.t > FORECAST_MAX_AGE_MS) return null;
        const hours = (s.forecast as Partial<Forecast> | undefined)?.hours;
        if (!Array.isArray(hours) || hours.length === 0) return null;
        const clean: Hour[] = [];
        for (const x of hours as Partial<Hour>[]) {
            if (!x || typeof x.t !== 'string' || !HOUR_T.test(x.t)) return null;
            const rain = num(x.rain);
            clean.push({t: x.t, temp: num(x.temp), cloud: num(x.cloud), snow: num(x.snow), ...(rain !== null && {rain})});
        }
        return {fetchedAt: s.t, hours: clean, ...(s.forecast?.own === true && {own: true})};
    } catch {
        return null;
    }
}

/** Drops the forecasts that are too old to show, and the oldest ones beyond the newest KEEP. */
function tidy(storage: ForecastStorage, now: number): void {
    if (!storage.key || !storage.removeItem) return;
    const found: {key: string; t: number}[] = [];
    for (let i = 0; i < (storage.length ?? 0); i++) {
        const key = storage.key(i);
        if (!key?.startsWith(CACHE_PREFIX)) continue;
        // the time is the first thing in the text (Stored), so the hours need no reading
        found.push({key, t: Number(/^\{"t":(\d+)/.exec(storage.getItem(key) ?? '')?.[1] ?? 0)});
    }
    found.sort((a, b) => b.t - a.t).forEach(({key, t}, i) => { if (i >= KEEP || now - t > FORECAST_MAX_AGE_MS) storage.removeItem!(key); });
}

export interface ForecastDeps {
    fetch: typeof fetch;
    storage: ForecastStorage | undefined;
    now: () => number;
    /** Address of the server that shares forecasts; without one the phone asks Open-Meteo itself. */
    shared?: string;
    /** False where the phone must not ask Open-Meteo's free service, which is for non-commercial use. */
    free?: boolean;
}

async function ask(url: string, signal: AbortSignal, deps: ForecastDeps, fetchedAt: (json: unknown) => number): Promise<Forecast | null> {
    try {
        const res = await deps.fetch(url, {signal});
        if (!res.ok) return null;
        const json: unknown = await res.json();
        const at = fetchedAt(json);
        return Number.isFinite(at) ? parseForecast(json, at) : null;
    } catch {
        return null;
    }
}

async function alive(deps: ForecastDeps): Promise<boolean> {
    try {
        return (await deps.fetch(`${deps.shared}/health`, {signal: AbortSignal.timeout(ALIVE_TIMEOUT_MS)})).ok;
    } catch {
        return false;
    }
}

/** `enough`: no need to ask Open-Meteo too, because it is fresh or the server has a weather service of its own. */
async function askShared(info: ForecastPlace, deps: ForecastDeps, now: number): Promise<{forecast: Forecast; enough: boolean} | null> {
    const url = `${deps.shared}/forecast?lat=${info.lat.toFixed(4)}&lon=${info.lon.toFixed(4)}&elev=${Math.round(info.elev)}`;
    let own = false, made = false;
    const stop = new AbortController();
    const long = setTimeout(() => stop.abort(), SHARED_TIMEOUT_MS);
    // With nobody else to ask there is no reason to give up early.
    const slow = deps.free === false ? undefined
        : setTimeout(() => void alive(deps).then(yes => { if (!yes) stop.abort(); }), SHARED_SLOW_MS);
    const forecast = await ask(url, stop.signal, deps, json => {
        const answer = json as {age?: unknown; own?: unknown; source?: unknown} | null;
        const age = num(answer?.age);
        own = answer?.own === true;
        made = answer?.source === 'own';
        return age === null || age < 0 ? NaN : now - age * 1000;
    });
    clearTimeout(long);
    clearTimeout(slow);
    return forecast && {forecast: made ? {...forecast, own: true} : forecast, enough: own || now - forecast.fetchedAt <= SHARED_FRESH_MS};
}

export async function loadForecast(info: ForecastPlace, deps: ForecastDeps): Promise<{forecast: Forecast | null; source: ForecastSource; ageMs: number}> {
    const now = deps.now();
    const cached = readCache(info, deps.storage, now);
    if (cached && now - cached.fetchedAt < FORECAST_REUSE_MS) {
        return {forecast: cached, source: 'cache', ageMs: now - cached.fetchedAt};
    }
    const shared = deps.shared ? await askShared(info, deps, now) : null;
    const direct = shared?.enough || deps.free === false ? null
        : await ask(forecastUrl(info.lat, info.lon, info.elev), AbortSignal.timeout(FETCH_TIMEOUT_MS), deps, () => now);
    const forecast = direct ?? shared?.forecast ?? null;
    if (forecast && (!cached || forecast.fetchedAt >= cached.fetchedAt)) {
        try {
            deps.storage?.setItem(CACHE_PREFIX + info.name, JSON.stringify({t: forecast.fetchedAt, name: info.name, forecast} satisfies Stored));
            if (deps.storage) tidy(deps.storage, now);
        } catch { /* storage full or denied: the forecast still works */ }
        return {forecast, source: 'network', ageMs: now - forecast.fetchedAt};
    }
    if (cached) return {forecast: cached, source: 'cache-offline', ageMs: now - cached.fetchedAt};
    return {forecast: null, source: 'none', ageMs: 0};
}
