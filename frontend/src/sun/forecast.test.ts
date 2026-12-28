import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {FORECAST_MAX_AGE_MS, forecastUrl, hourAt, KEEP, loadForecast, parseForecast, snowLast24h} from './forecast'
import {weatherLine} from './hints'
import type {ForecastStorage} from './forecast'
import type {SunResortInfo} from './format'

const pad = (n: number) => String(n).padStart(2, '0');
function canned(over: Partial<Record<string, unknown>> = {}, days = 4, startDay = 14) {
  const time: string[] = [], low: (number | null)[] = [], mid: (number | null)[] = [], temp: (number | null)[] = [], snow: (number | null)[] = [];
  for (let d = 0; d < days; d++) for (let h = 0; h < 24; h++) {
    time.push(`2026-01-${pad(startDay + d)}T${pad(h)}:00`);
    low.push(10); mid.push(h === 12 ? 95 : 5); temp.push(-3); snow.push(0.5);
  }
  return {hourly: {time, temperature_2m: temp, cloud_cover_low: low, cloud_cover_mid: mid, snowfall: snow, ...over}};
}
const info = {name: 'Kaprun', lat: 47.2, lon: 12.7, elev: 1800, tz: 'Europe/Vienna'} as SunResortInfo;
function store(initial: Record<string, string> = {}): ForecastStorage & {m: Map<string, string>} {
  const m = new Map(Object.entries(initial));
  return {m, getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v)};
}
const okFetch = (body: unknown) => vi.fn(async () => ({ok: true, json: async () => body}) as Response) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
const badFetch = () => vi.fn(async () => { throw new Error('offline'); }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
const KEY = 'skimap-sun-forecast:Kaprun';
const NOW = Date.parse('2026-01-15T10:00:00Z');

describe('forecastUrl', () => {
  it('asks Open-Meteo for the hourly fields', () => {
    const u = new URL(forecastUrl(47.2, 12.7, 1800));
    expect(u.host).toBe('api.open-meteo.com');
    expect(u.pathname).toBe('/v1/forecast');
    const p = u.searchParams;
    expect(p.get('latitude')).toBe('47.2000');
    expect(p.get('longitude')).toBe('12.7000');
    expect(p.get('elevation')).toBe('1800');
    expect(p.get('hourly')).toBe('temperature_2m,cloud_cover_low,cloud_cover_mid,cloud_cover_high,snowfall,rain,showers,is_day');
    expect(p.get('timezone')).toBe('auto');
    expect(p.get('past_days')).toBe('1');
    expect(p.get('forecast_days')).toBe('6');
    expect(p.has('daily')).toBe(false);
    expect([...p.keys()].some(k => /key/i.test(k))).toBe(false);
  });
});

describe('parseForecast', () => {
  it('sums low and mid cloud, capped at 100', () => {
    const f = parseForecast(canned(), 5)!;
    expect(f.fetchedAt).toBe(5);
    expect(f.hours).toHaveLength(96);
    expect(f.hours[0]).toEqual({t: '2026-01-14T00:00', temp: -3, cloud: 15, snow: 0.5});
    expect(f.hours[12].cloud).toBe(100);
  });
  it('keeps a null cloud as null and hourAt then says no forecast', () => {
    const c = canned();
    c.hourly.cloud_cover_low[36] = null; // 2026-01-15T12:00
    const f = parseForecast(c, 0)!;
    expect(f.hours[36].cloud).toBeNull();
    expect(hourAt(f, '2026-01-15', 749)).toBeNull();
    expect(hourAt(f, '2026-01-15', 11 * 60)).not.toBeNull();
  });
  it('rejects unusable responses', () => {
    expect(parseForecast(null, 0)).toBeNull();
    expect(parseForecast({}, 0)).toBeNull();
    expect(parseForecast({hourly: {time: []}}, 0)).toBeNull();
    expect(parseForecast(canned({cloud_cover_mid: [1, 2]}), 0)).toBeNull();
    expect(parseForecast(canned({snowfall: 'x'}), 0)).toBeNull();
    expect(parseForecast(canned({time: [1, 2]}), 0)).toBeNull();
  });
  it('adds rain and showers up, and leaves them out where a server sends none', () => {
    const c = canned(), n = c.hourly.time.length;
    const wet = {...c, hourly: {...c.hourly, rain: Array(n).fill(0.4), showers: [null, ...Array(n - 1).fill(0.1)]}};
    const f = parseForecast(wet, 0)!;
    expect(f.hours[0]).not.toHaveProperty('rain');
    expect(f.hours[1].rain).toBeCloseTo(0.5);
    expect(parseForecast(c, 0)!.hours[1]).not.toHaveProperty('rain');
  });
  it('treats junk values as null', () => {
    const c = canned();
    (c.hourly.temperature_2m as unknown[])[0] = 'warm';
    (c.hourly.cloud_cover_mid as unknown[])[1] = NaN;
    const f = parseForecast(c, 0)!;
    expect(f.hours[0].temp).toBeNull();
    expect(f.hours[1].cloud).toBeNull();
  });
});

describe('hourAt and snowLast24h', () => {
  const f = parseForecast(canned(), 0)!;
  it('hourAt returns the hour the time falls in', () => {
    expect(hourAt(f, '2026-01-15', 749)?.t).toBe('2026-01-15T12:00');
    expect(hourAt(f, '2026-02-15', 749)).toBeNull();
    expect(hourAt(null, '2026-01-15', 749)).toBeNull();
  });
  it('sums the 24 hours up to the time, across midnight', () => {
    expect(snowLast24h(f, '2026-01-15', 600)).toBeCloseTo(12);
    expect(snowLast24h(f, '2026-01-14', 600)).toBeNull(); // yesterday's hours are missing
    expect(snowLast24h(null, '2026-01-15', 600)).toBeNull();
  });
  it('is null when one hour is null', () => {
    const c = canned();
    (c.hourly.snowfall as (number | null)[])[30] = null; // 2026-01-15T06:00
    const g = parseForecast(c, 0)!;
    expect(snowLast24h(g, '2026-01-15', 600)).toBeNull();
    expect(snowLast24h(g, '2026-01-16', 1020)).toBeCloseTo(12);
  });
});

describe('the kept forecasts', () => {
  /** A storage like the browser's, which can be gone through. */
  function browserStore() {
    const s = store();
    return {...s, key: (i: number) => [...s.m.keys()][i] ?? null, removeItem: (k: string) => void s.m.delete(k), get length() { return s.m.size; }};
  }
  it('keep the rain', async () => {
    const s = store(), c = canned(), rain = c.hourly.time.map(() => 0.5);
    await loadForecast(info, {fetch: okFetch({...c, hourly: {...c.hourly, rain}}), storage: s, now: () => NOW});
    const r = await loadForecast(info, {fetch: badFetch(), storage: s, now: () => NOW + 1000});
    expect(r).toMatchObject({source: 'cache'});
    expect(r.forecast!.hours[3].rain).toBe(0.5);
  });
  it('are the newest few, none too old to show, and nothing else in the storage is touched', async () => {
    const s = browserStore();
    s.setItem('skimap-lang', 'hu');
    s.setItem('skimap-sun-forecast:Alt', JSON.stringify({t: NOW - FORECAST_MAX_AGE_MS - 1, name: 'Alt'}));
    for (let i = 0; i < KEEP + 5; i++) {
      await loadForecast({...info, name: `R${i}`}, {fetch: okFetch(canned()), storage: s, now: () => NOW + i});
      if (i === 0) expect(s.getItem('skimap-sun-forecast:Alt')).toBeNull();
    }
    expect(s.m.size).toBe(KEEP + 1);
    expect(s.getItem('skimap-lang')).toBe('hu');
    expect(s.getItem('skimap-sun-forecast:R4')).toBeNull();
    expect(s.getItem('skimap-sun-forecast:R5')).not.toBeNull();
  });
});

describe('loadForecast through the shared server', () => {
  const SHARED = 'https://live.example';
  /** Answers per host; a missing one fails. */
  const net = (by: {shared?: unknown; direct?: unknown}) => vi.fn(async (u: string | URL | Request) => {
    const body = String(u).startsWith(SHARED) ? by.shared : by.direct;
    if (body === undefined) throw new Error('offline');
    return {ok: true, json: async () => body} as Response;
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
  const load = (fetch: typeof globalThis.fetch, s = store(), at = NOW) => loadForecast(info, {fetch, storage: s, now: () => at, shared: SHARED});

  it('asks it first, for the ski area, and says how old the forecast is', async () => {
    const s = store(), fetch = net({shared: {age: 1200, ...canned()}});
    const r = await load(fetch, s);
    expect(fetch.mock.calls.map(c => c[0])).toEqual([`${SHARED}/forecast?lat=47.2000&lon=12.7000&elev=1800`]);
    expect(r).toMatchObject({source: 'network', ageMs: 1200_000});
    expect(r.forecast!.fetchedAt).toBe(NOW - 1200_000);
    expect(JSON.parse(s.m.get(KEY)!).t).toBe(NOW - 1200_000);
  });
  it('asks the weather service itself when the server is down, old or answers nonsense', async () => {
    for (const shared of [undefined, {error: 'not_found'}, canned(), {age: -5, ...canned()}, {age: 'x', ...canned()}]) {
      const fetch = net({shared, direct: canned()});
      expect(await load(fetch)).toMatchObject({source: 'network', ageMs: 0});
      expect(String(fetch.mock.calls[1][0])).toBe(forecastUrl(47.2, 12.7, 1800));
    }
  });
  it('looks for a newer one when the shared one is over an hour old, and keeps the old one without', async () => {
    const old = {age: 3 * 3600, ...canned()};
    expect((await load(net({shared: old, direct: canned()}))).ageMs).toBe(0);
    expect(await load(net({shared: old}))).toMatchObject({source: 'network', ageMs: 3 * 3600_000});
  });
  it('takes an older one from a server with its own weather service, without asking Open-Meteo', async () => {
    const fetch = net({shared: {age: 3 * 3600, own: true, ...canned()}, direct: canned()});
    expect(await load(fetch)).toMatchObject({source: 'network', ageMs: 3 * 3600_000});
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('knows, also from its own storage, that our weather server made the forecast', async () => {
    const s = store();
    expect((await load(net({shared: {age: 60, own: true, source: 'own', ...canned()}}), s)).forecast?.own).toBe(true);
    expect(await load(net({}), s)).toMatchObject({source: 'cache', forecast: {own: true}});
    for (const by of [{shared: {age: 60, own: true, source: 'free', ...canned()}}, {shared: {age: 60, own: true, ...canned()}}, {direct: canned()}]) {
      const kept = store();
      expect((await load(net(by), kept)).forecast?.own).toBeUndefined();
      expect((await load(net({}), kept)).forecast?.own).toBeUndefined();
    }
  });
  it('never asks Open-Meteo itself where the free service is switched off', async () => {
    const old = {age: 3 * 3600, ...canned()};
    for (const [shared, source] of [[undefined, 'none'], [old, 'network']] as const) {
      const fetch = net({shared, direct: canned()});
      const got = await loadForecast(info, {fetch, storage: store(), now: () => NOW, shared: SHARED, free: false});
      expect(got.source).toBe(source);
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });
  describe('when the server is slow', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });
    /** The server's forecast comes after `ms`, unless the phone gives up; its sign of life is there or not. */
    const slow = (ms: number, alive: boolean) => vi.fn((u: string | URL | Request, init?: RequestInit) => {
      const url = String(u);
      const answer = (body: unknown) => ({ok: true, json: async () => body}) as Response;
      if (url === `${SHARED}/health`) return alive ? Promise.resolve(answer('ok')) : Promise.reject(new Error('down'));
      if (!url.startsWith(SHARED)) return Promise.resolve(answer(canned()));
      return new Promise<Response>((done, fail) => {
        setTimeout(() => done(answer({age: 0, own: true, source: 'own', ...canned()})), ms);
        init!.signal!.addEventListener('abort', () => fail(new Error('gave up')));
      });
    }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
    const run = async (ms: number, alive: boolean) => {
      const fetch = slow(ms, alive), started = Date.now();
      let took = -1;
      const got = load(fetch).then(r => { took = Date.now() - started; return r; });
      await vi.runAllTimersAsync();
      return {own: (await got).forecast?.own === true, took, asked: fetch.mock.calls.map(c => String(c[0]).replace(/\?.*/, ''))};
    };
    const FORECAST = `${SHARED}/forecast`, HEALTH = `${SHARED}/health`, FREE = 'https://api.open-meteo.com/v1/forecast';

    it('does not ask for a sign of life when the answer comes in time', async () => {
      expect(await run(4900, true)).toEqual({own: true, took: 4900, asked: [FORECAST]});
    });
    it('waits on for a server that is alive', async () => {
      expect(await run(30_000, true)).toEqual({own: true, took: 30_000, asked: [FORECAST, HEALTH]});
    });
    it('gives up after a long time, though the server is alive', async () => {
      expect(await run(60_000, true)).toEqual({own: false, took: 35_000, asked: [FORECAST, HEALTH, FREE]});
    });
    it('turns to Open-Meteo soon when there is no sign of life', async () => {
      expect(await run(30_000, false)).toEqual({own: false, took: 5000, asked: [FORECAST, HEALTH, FREE]});
    });
  });
  it('keeps the phone\'s own forecast when it is newer than the old shared one', async () => {
    const s = store();
    await load(net({shared: {age: 0, ...canned()}}), s);
    expect(await load(net({shared: {age: 5 * 3600, ...canned()}}), s, NOW + 2 * 3600_000)).toMatchObject({source: 'cache-offline', ageMs: 2 * 3600_000});
  });
  it('without a server only the weather service is asked', async () => {
    const fetch = net({direct: canned()});
    await loadForecast(info, {fetch, storage: store(), now: () => NOW, shared: ''});
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('loadForecast', () => {
  it('fetches, stores and returns network', async () => {
    const s = store(), fetch = okFetch(canned());
    const r = await loadForecast(info, {fetch, storage: s, now: () => NOW});
    expect(r.source).toBe('network');
    expect(r.ageMs).toBe(0);
    expect(r.forecast?.hours).toHaveLength(96);
    const saved = JSON.parse(s.m.get(KEY)!);
    expect(saved.t).toBe(NOW);
    expect(saved.forecast.hours).toHaveLength(96);
  });
  it('reuses a young cache without fetching', async () => {
    const s = store(), first = okFetch(canned());
    await loadForecast(info, {fetch: first, storage: s, now: () => NOW});
    const fetch = okFetch(canned());
    const r = await loadForecast(info, {fetch, storage: s, now: () => NOW + 29 * 60_000});
    expect(r.source).toBe('cache');
    expect(r.ageMs).toBe(29 * 60_000);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('falls back to an older cache when offline', async () => {
    const s = store();
    await loadForecast(info, {fetch: okFetch(canned()), storage: s, now: () => NOW});
    const r = await loadForecast(info, {fetch: badFetch(), storage: s, now: () => NOW + 3 * 3600_000});
    expect(r.source).toBe('cache-offline');
    expect(r.ageMs).toBe(3 * 3600_000);
    expect(r.forecast).not.toBeNull();
  });
  it('falls back when the response is unusable or not ok', async () => {
    const s = store();
    await loadForecast(info, {fetch: okFetch(canned()), storage: s, now: () => NOW});
    const bad = vi.fn(async () => ({ok: true, json: async () => ({hourly: {}})}) as Response) as unknown as typeof fetch;
    expect((await loadForecast(info, {fetch: bad, storage: s, now: () => NOW + 3600_000})).source).toBe('cache-offline');
    const notOk = vi.fn(async () => ({ok: false, json: async () => canned()}) as Response) as unknown as typeof fetch;
    expect((await loadForecast(info, {fetch: notOk, storage: s, now: () => NOW + 3600_000})).source).toBe('cache-offline');
  });
  it('ignores a cache older than 3 days', async () => {
    const s = store();
    await loadForecast(info, {fetch: okFetch(canned()), storage: s, now: () => NOW});
    const r = await loadForecast(info, {fetch: badFetch(), storage: s, now: () => NOW + FORECAST_MAX_AGE_MS + 1000});
    expect(r).toEqual({forecast: null, source: 'none', ageMs: 0});
  });
  it('ignores corrupt, future-dated and wrong-resort caches', async () => {
    const good = (over: object) => JSON.stringify({t: NOW - 3600_000, name: 'Kaprun', forecast: {fetchedAt: NOW - 3600_000, hours: parseForecast(canned(), 0)!.hours}, ...over});
    const cases = [
      'not json', '{}', 'null', '"x"',
      good({t: NOW + 3600_000}),
      good({name: 'Zell'}),
      good({forecast: {fetchedAt: 1, hours: 'x'}}),
      good({forecast: {fetchedAt: 1, hours: [{t: 5}]}}),
      good({t: 'yesterday'}),
    ];
    for (const raw of cases) {
      const r = await loadForecast(info, {fetch: badFetch(), storage: store({[KEY]: raw}), now: () => NOW});
      expect(r.source, raw).toBe('none');
      expect(r.forecast).toBeNull();
    }
    // sanity: the same helper produces an accepted cache
    expect((await loadForecast(info, {fetch: badFetch(), storage: store({[KEY]: good({})}), now: () => NOW})).source).toBe('cache-offline');
  });
  it('copes with missing or throwing storage', async () => {
    const r = await loadForecast(info, {fetch: okFetch(canned()), storage: undefined, now: () => NOW});
    expect(r.source).toBe('network');
    const throwing: ForecastStorage = {getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); }};
    expect((await loadForecast(info, {fetch: okFetch(canned()), storage: throwing, now: () => NOW})).source).toBe('network');
    expect((await loadForecast(info, {fetch: badFetch(), storage: undefined, now: () => NOW})).source).toBe('none');
  });
});

describe('an old forecast', () => {
  it('is used up to 3 days and dropped after', async () => {
    const s = store();
    await loadForecast(info, {fetch: okFetch(canned()), storage: s, now: () => NOW});
    for (const [hours, source] of [[5, 'cache-offline'], [47, 'cache-offline'], [49, 'cache-offline'], [73, 'none']] as const) {
      const r = await loadForecast(info, {fetch: badFetch(), storage: s, now: () => NOW + hours * 3600_000});
      expect(r.source, `${hours} h`).toBe(source);
    }
  });
});

describe('weatherLine', () => {
  it('says that the forecast is on its way', () => {
    expect(weatherLine(null, null, 'loading', 0)).toEqual([{key: 'sun.weather.loading'}]);
  });
  const h = (cloud: number | null, temp: number | null) => ({t: 'x', temp, cloud, snow: 0});
  const keys = (l: {key: string}[]) => l.map(m => m.key);
  it('describes clear weather without a sky word', () => {
    expect(weatherLine(h(15, 0), null, 'network', 0)).toEqual([
      {key: 'sun.weather.temp', params: {t: '0'}}, {key: 'sun.weather.cloud', params: {n: 15}}, {key: 'sun.weather.goodLight'}]);
  });
  it('puts the flat-light warning first, then temperature and cloud', () => {
    expect(keys(weatherLine(h(90, 1), null, 'network', 0))).toEqual(['sun.weather.flatLikely', 'sun.weather.temp', 'sun.weather.cloud']);
    expect(keys(weatherLine(h(60, 1), null, 'cache', 0))).toEqual(['sun.weather.temp', 'sun.weather.cloud']);
  });
  it('uses a true minus sign', () => {
    expect(weatherLine(h(15, -4), null, 'network', 0)[0].params).toEqual({t: '−4'});
  });
  it('leads with the forecast age and puts fresh snow before good light', () => {
    const l = weatherLine(h(15, 0), 6, 'cache-offline', 3 * 3600_000);
    expect(keys(l)).toEqual(['sun.weather.age', 'sun.weather.temp', 'sun.weather.cloud', 'sun.weather.fresh', 'sun.weather.goodLight']);
    expect(l[0]).toEqual({key: 'sun.weather.age', params: {n: 3}});
    expect(weatherLine(h(15, 0), 4.9, 'network', 0).some(m => m.key === 'sun.weather.fresh')).toBe(false);
    expect(keys(weatherLine(h(95, 0), null, 'cache-offline', 2 * 3600_000))[0]).toBe('sun.weather.age');
    expect(keys(weatherLine(h(95, 0), null, 'cache-offline', 2 * 3600_000))[1]).toBe('sun.weather.flatLikely');
  });
  it('gives the age past one hour, in hours up to 47 and then in days', () => {
    const age = (hours: number) => weatherLine(h(15, 0), null, 'cache-offline', hours * 3600_000).find(m => m.key.startsWith('sun.weather.age'));
    expect(age(1)).toBeUndefined();
    expect(age(5)).toEqual({key: 'sun.weather.age', params: {n: 5}});
    expect(age(47)).toEqual({key: 'sun.weather.age', params: {n: 47}});
    expect(age(49)).toEqual({key: 'sun.weather.ageDays', params: {n: 2}});
    expect(age(71)).toEqual({key: 'sun.weather.ageDays', params: {n: 3}});
    expect(keys(weatherLine(h(15, 0), null, 'network', 2 * 3600_000))[0]).toBe('sun.weather.age');
  });
  it('shows no weather and no age for an hour the forecast does not reach', () => {
    expect(weatherLine(null, null, 'cache-offline', 50 * 3600_000)).toEqual([{key: 'sun.weather.noForecast'}]);
  });
  it('says no forecast without data', () => {
    expect(weatherLine(h(15, 0), 6, 'none', 0)).toEqual([{key: 'sun.weather.noForecast'}]);
    expect(weatherLine(null, null, 'network', 0)).toEqual([{key: 'sun.weather.noForecast'}]);
  });
  it('skips what is unknown', () => {
    expect(keys(weatherLine(h(15, null), null, 'network', 0))).toEqual(['sun.weather.cloud', 'sun.weather.goodLight']);
  });
});
