// All times are minutes since local midnight in the resort's time zone.
export const DAY_START = 480;
export const DAY_END = 1020;
export const STEP = 10;
export const CELLS = 54;

const formatters = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(tz, f);
  }
  return f;
}

function wall(at: Date, tz: string) {
  const o: Record<string, number> = {};
  for (const p of fmt(tz).formatToParts(at)) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return { y: o.year, mo: o.month, d: o.day, h: o.hour % 24, mi: o.minute, s: o.second };
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function localParts(at: Date, tz: string): { ymd: string; minutes: number } {
  const w = wall(at, tz);
  return { ymd: `${pad(w.y, 4)}-${pad(w.mo)}-${pad(w.d)}`, minutes: w.h * 60 + w.mi };
}

/** Offset (ms) of the zone from UTC at the given instant. */
function offsetAt(at: Date, tz: string): number {
  const w = wall(at, tz);
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - Math.floor(at.getTime() / 1000) * 1000;
}

export function localToDate(tz: string, ymd: string, minutes: number): Date {
  const [y, mo, d] = ymd.split('-').map(Number);
  const guess = Date.UTC(y, mo - 1, d) + Math.round(minutes * 60000); // wall time read as UTC; a dragged time has parts of a minute
  const first = guess - offsetAt(new Date(guess), tz);
  // The offset may differ at the corrected instant (DST switch): correct once.
  const second = guess - offsetAt(new Date(first), tz);
  return new Date(second);
}

export function addDays(ymd: string, n: number): string {
  const [y, mo, d] = ymd.split('-').map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d + n));
  return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export type Slot = { ymd: string; minutes: number };

export function nowSlot(at: Date, tz: string): Slot {
  const { ymd, minutes } = localParts(at, tz);
  if (minutes < DAY_START || minutes > DAY_END) return { ymd, minutes: DAY_START };
  return { ymd, minutes: Math.floor(minutes / STEP) * STEP };
}

export function hhmm(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${pad(Math.floor(minutes % 60))}`;
}
