// Where the app finds sun data and forecasts in the browser: the network, its caches and the saved areas.
import {LIVE_URL} from '../live/client'
import {savedSunUrls} from '../offline/areas'
import {tileStore} from '../offline/runtime'
import type {ForecastDeps} from './forecast'

export async function openCache(name: string): Promise<Cache | undefined> {
    try { return typeof caches !== 'undefined' ? await caches.open(name) : undefined; } catch { return undefined; }
}

export async function savedSuns() {
    return savedSunUrls(await (await tileStore)?.listAreas().catch(() => []) ?? []);
}

function forecastStorage(): Storage | undefined {
    try { return window.localStorage; } catch { return undefined; }
}

/** How the app asks for a forecast: the group server shares one, where the site has that server. */
export function forecastDeps(): ForecastDeps {
    return {fetch: (...a) => fetch(...a), storage: forecastStorage(), now: Date.now, shared: LIVE_URL,
        free: import.meta.env.VITE_FREE_WEATHER !== 'off'};
}
