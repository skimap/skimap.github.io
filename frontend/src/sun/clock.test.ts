import { describe, expect, it } from 'vitest';
import { addDays, hhmm, localParts, localToDate, nowSlot } from './clock';

const V = 'Europe/Vienna';
const at = (iso: string) => new Date(iso);

describe('localToDate', () => {
  it('winter noon in Vienna is 11:00Z', () => {
    expect(localToDate(V, '2026-01-15', 720).toISOString()).toBe('2026-01-15T11:00:00.000Z');
  });
  it('summer noon is 10:00Z', () => {
    expect(localToDate(V, '2026-07-01', 720).toISOString()).toBe('2026-07-01T10:00:00.000Z');
  });
  it('DST switch day noon is 10:00Z', () => {
    expect(localToDate(V, '2026-03-29', 720).toISOString()).toBe('2026-03-29T10:00:00.000Z');
  });
  it('DST switch day morning is still winter time', () => {
    expect(localToDate(V, '2026-03-29', 480).toISOString()).toBe('2026-03-29T06:00:00.000Z');
  });
  it('US zone', () => {
    expect(localToDate('America/Denver', '2026-01-15', 720).toISOString()).toBe('2026-01-15T19:00:00.000Z');
  });
});

describe('localParts', () => {
  it('uses the resort zone, not the device zone', () => {
    expect(localParts(at('2026-01-15T23:30:00Z'), 'America/Denver')).toEqual({ ymd: '2026-01-15', minutes: 990 });
    expect(localParts(at('2026-01-15T23:30:00Z'), V)).toEqual({ ymd: '2026-01-16', minutes: 30 });
  });
  it('midnight is minute 0, not 1440', () => {
    expect(localParts(at('2026-01-15T23:00:00Z'), V)).toEqual({ ymd: '2026-01-16', minutes: 0 });
  });
  it('round-trips through localToDate on the DST day', () => {
    const d = localToDate(V, '2026-03-29', 600);
    expect(localParts(d, V)).toEqual({ ymd: '2026-03-29', minutes: 600 });
  });
});

describe('addDays', () => {
  it('crosses year end', () => expect(addDays('2026-12-31', 1)).toBe('2027-01-01'));
  it('goes backwards', () => expect(addDays('2026-03-01', -1)).toBe('2026-02-28'));
});

describe('nowSlot', () => {
  const slot = (iso: string) => nowSlot(at(iso), V).minutes;
  it('rounds down to 10 minutes inside the day', () => {
    expect(slot('2026-01-15T06:59:00Z')).toBe(480); // 07:59
    expect(slot('2026-01-15T07:00:00Z')).toBe(480); // 08:00
    expect(slot('2026-01-15T11:34:00Z')).toBe(750); // 12:34
    expect(slot('2026-01-15T16:00:00Z')).toBe(1020); // 17:00
    expect(slot('2026-01-15T16:01:00Z')).toBe(480); // 17:01
  });
  it('keeps the resort date', () => {
    expect(nowSlot(at('2026-01-15T23:30:00Z'), V).ymd).toBe('2026-01-16');
  });
});

describe('hhmm', () => {
  it('formats', () => {
    expect(hhmm(570)).toBe('9:30');
    expect(hhmm(480)).toBe('8:00');
  });
});

describe('parts of a minute', () => {
  it('count in the date and not in the figures', () => {
    expect(localToDate(V, '2026-01-15', 720.5).toISOString()).toBe('2026-01-15T11:00:30.000Z');
    expect(hhmm(577.9)).toBe('9:37');
  });
});
