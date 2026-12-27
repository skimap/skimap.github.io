// The ski areas picked last in the search, kept on the device: they are on top of its list before anything is typed.
export const RECENT_KEY = 'skimap.recentAreas'
const KEEP = 5

/** Their `value`s in the search (Option), the latest first. */
export function readRecent(): string[] {
    try {
        const v: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
        return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, KEEP) : []
    } catch { return [] }
}

export function addRecent(value: string): string[] {
    const now = [value, ...readRecent().filter(v => v !== value)].slice(0, KEEP)
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(now)) } catch { /* private mode */ }
    return now
}
