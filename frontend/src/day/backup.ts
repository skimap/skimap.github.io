// What the owner's Backup row says, from the copies the homeserver reported (day/backups.py).

export const NIGHTS = 14
/** One copy a night: with none for this long, a night was missed. The pull script refuses an older snapshot too. */
export const LATE_MS = 36 * 3600_000

/** saved; missed; late (missed, and no copy since); before the oldest copy that is kept, so not known. */
export type Night = 'saved' | 'missed' | 'late' | 'before'

export interface BackupSummary {
  last: Date
  late: boolean
  /** Whole calendar days since the last copy, in local time. */
  daysAgo: number
  count: number
  /** NIGHTS of them, the oldest first. */
  nights: Night[]
  /** The local days of the first and the last night. */
  from: Date
  to: Date
  /** The strip ends today; otherwise yesterday, because today's copy may still come. */
  endsToday: boolean
}

// Local calendar days as numbers, so that a day of 23 or 25 hours counts as one.
const dayNo = (d: Date) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000)

/** null: there is no copy yet. */
export function backupSummary(copies: string[], now: Date): BackupSummary | null {
  const times = copies.map(c => new Date(c)).filter(d => !Number.isNaN(d.getTime())).sort((a, b) => a.getTime() - b.getTime())
  const last = times[times.length - 1] as Date | undefined
  if (!last) return null
  const late = now.getTime() - last.getTime() > LATE_MS
  const saved = new Set(times.map(dayNo))
  const today = dayNo(now), first = dayNo(times[0]), newest = dayNo(last)
  const endsToday = late || newest >= today
  const end = endsToday ? today : today - 1
  const nights = Array.from({length: NIGHTS}, (_, i): Night => {
    const d = end - NIGHTS + 1 + i
    return saved.has(d) ? 'saved' : d < first ? 'before' : d > newest ? 'late' : 'missed'
  })
  const back = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days)
  return {last, late, daysAgo: Math.max(0, today - newest), count: times.length, nights, from: back(today - end + NIGHTS - 1), to: back(today - end), endsToday}
}
