// Where the app finds sun data and forecasts in the browser: the network, its caches and the saved areas.
import {savedSunUrls} from '../offline/areas'
import {tileStore} from '../offline/runtime'

export async function openCache(name: string): Promise<Cache | undefined> {
    try { return typeof caches !== 'undefined' ? await caches.open(name) : undefined; } catch { return undefined; }
}

export async function savedSuns() {
    return savedSunUrls(await (await tileStore)?.listAreas().catch(() => []) ?? []);
}

export function forecastStorage(): Storage | undefined {
    try { return window.localStorage; } catch { return undefined; }
}
