// The date of a ski day: read from the file's own times, and the person may correct it before the day is added.

/** The first day the day server takes (day/store.py, SKI_DATE_MIN). */
export const MIN_DAY = '2000-01-01'

/** Today where the person is, as YYYY-MM-DD. */
export function localToday(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

/** Whether it is a real day (YYYY-MM-DD) that somebody can have skied on. */
export function dayOk(day: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < MIN_DAY || day > today) return false
  const d = new Date(`${day}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day
}
