// A mistake in the app that nobody saw coming is told to the own server, so that it can be repaired: the version, the
// kind of error and the place in the program. No text of the error, no address, nothing about the person.
import {DAY_URL} from './day/client'

export interface Oops { version: string; kind: string; at: string }

const MAX_REPORTS = 3
let sent = 0

/** The first place in the stack inside our own files, as "file.js:line:column"; '' when there is none. */
export function placeOf(stack: string | undefined): string {
    return /([\w.-]+\.(?:js|tsx?)(?::\d+){1,2})/.exec(stack ?? '')?.[1].slice(0, 120) ?? ''
}

export function oopsOf(error: unknown, version = __APP_VERSION__): Oops {
    const e = error instanceof Error ? error : null
    return {version, kind: (e?.name ?? typeof error).replace(/\W/g, '').slice(0, 40), at: placeOf(e?.stack)}
}

/** At most a few per visit; a failed report is dropped. */
export function reportOops(error: unknown, fetchFn: typeof fetch = (...a) => fetch(...a)): void {
    if (!DAY_URL || sent >= MAX_REPORTS) return
    const body = oopsOf(error)
    if (!body.at) return // an extension's or a network error: nothing to repair here
    sent++
    try {
        void fetchFn(`${DAY_URL}/day/oops`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), keepalive: true}).catch(() => {})
    } catch { /* never a second error */ }
}

/** Reports what no component catches. */
export function watchOops(target: Window = window): void {
    target.addEventListener('error', e => { if (e.error) reportOops(e.error) })
    target.addEventListener('unhandledrejection', e => { if (e.reason instanceof TypeError && !/fetch|load failed|network/i.test(e.reason.message) || e.reason instanceof ReferenceError || e.reason instanceof RangeError) reportOops(e.reason) })
}
