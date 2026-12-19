/** The per-area progress of the nightly sun and terrain-shading build (europe-status.json, manifest key eustatus). */
export interface EuStatus { built: string; sun: {done: string[]; failed: string[]}; shade: string[] }
export type AreaState = 'done' | 'waiting' | 'failed'

const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string')

/** The status file, or null on any failure or a body of the wrong shape. */
export async function loadEuStatus(url: string, fetchFn: typeof fetch = fetch): Promise<EuStatus | null> {
    try {
        const res = await fetchFn(url);
        if (!res.ok) return null;
        const j = await res.json() as Partial<EuStatus> | null;
        if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
        if (!j.sun || typeof j.sun !== 'object' || !strings(j.sun.done) || !strings(j.sun.failed) || !strings(j.shade)) return null;
        return {built: typeof j.built === 'string' ? j.built : '', sun: {done: j.sun.done, failed: j.sun.failed}, shade: j.shade};
    } catch {
        return null;
    }
}

/** Where one area stands; null when there is no status; an id in neither list is waiting. */
export function areaStates(status: EuStatus | null, id: string): {sun: AreaState; shade: AreaState} | null {
    if (!status) return null;
    const sun: AreaState = status.sun.done.includes(id) ? 'done' : status.sun.failed.includes(id) ? 'failed' : 'waiting';
    return {sun, shade: status.shade.includes(id) ? 'done' : 'waiting'};
}
