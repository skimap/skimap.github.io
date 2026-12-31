import {describe, expect, it} from 'vitest'
import {hints, spans} from './hints'
import type {HintInput, Msg} from './hints'
import {CELLS} from './clock'
import type {LightState} from './light'

function strip(fill: LightState, runs: [number, number, LightState][] = []): LightState[] {
  const c = new Array<LightState>(CELLS).fill(fill);
  for (const [from, n, s] of runs) for (let i = from; i < from + n; i++) c[i] = s;
  return c;
}
const sunFrom = (i: number, n: number) => strip('flat', [[0, i, 'shade'], [i, n, 'sun']]);
const base = (cells: LightState[], over: Partial<HintInput> = {}): HintInput =>
  ({cells, aspect: 180, tempC: 1, snow24: 0, slot: 20, forecast: true, ...over});
const keys = (m: Msg[]) => m.map(x => x.key);
const snow = (m: Msg[]) => m.slice(1);

describe('spans', () => {
  it('lists the non-shade runs', () => {
    const c = strip('shade', [[1, 14, 'sun'], [30, 3, 'dim']]);
    expect(spans(c)).toEqual([[490, 630], [780, 810]]);
    expect(spans(strip('shade'))).toEqual([]);
    expect(spans(strip('sun'))).toEqual([[480, 1020]]);
  });
  it('writes the spans line first', () => {
    const c = strip('shade', [[1, 14, 'sun'], [30, 3, 'dim']]);
    expect(hints(base(c, {tempC: null}))[0]).toEqual({key: 'sun.card.spans', params: {spans: '8:10–10:30, 13:00–13:30'}});
  });
});

describe('special days', () => {
  it('flat all day', () => {
    expect(hints(base(strip('flat')))).toEqual([{key: 'sun.hint.flatAll'}, {key: 'sun.hint.firm'}]);
    expect(keys(hints(base(strip('shade', [[10, 5, 'flat']]))))).toEqual(['sun.hint.flatAll', 'sun.hint.firm']);
  });
  it('shade all day', () => {
    expect(hints(base(strip('shade'), {snow24: 6}))).toEqual([{key: 'sun.hint.shadeAll'}, {key: 'sun.hint.powder'}]);
    expect(hints(base(strip('shade'), {snow24: 0}))).toEqual([{key: 'sun.hint.shadeAll'}, {key: 'sun.hint.hardCold'}]);
  });
  it('leaves the snow to the snow model', () => {
    expect(keys(hints(base(strip('flat'), {model: true})))).toEqual(['sun.hint.flatAll']);
    expect(keys(hints(base(strip('shade'), {model: true})))).toEqual(['sun.hint.shadeAll']);
    expect(keys(hints(base(sunFrom(6, 40), {tempC: 5, snow24: 9, model: true})))).toEqual(['sun.card.spans']);
  });
  it('no forecast gives the spans line only', () => {
    const r = hints(base(sunFrom(6, 20), {forecast: false, tempC: 5, snow24: 9}));
    expect(r).toHaveLength(1);
    expect(r[0].key).toBe('sun.card.spans');
  });
});

describe('softening', () => {
  const soft = (n: number, over: Partial<HintInput>) => snow(hints(base(sunFrom(6, n), {tempC: -2, aspect: 135, ...over})));
  it('fires at 90 minutes of sun on a warm enough face', () => {
    expect(soft(9, {})).toEqual([{key: 'sun.hint.soften', params: {time: '10:30'}}]);
    expect(soft(8, {})).toEqual([]);
    expect(soft(9, {tempC: -2.1})).toEqual([]);
    expect(soft(9, {aspect: 134})).toEqual([]);
    expect(soft(9, {aspect: 270}).map(m => m.key)).toEqual(['sun.hint.soften']);
    expect(soft(9, {aspect: 271})).toEqual([]);
    expect(soft(9, {aspect: null})).toEqual([]);
  });
  it('counts dim cells as exposure', () => {
    const c = strip('shade', [[6, 4, 'sun'], [10, 5, 'dim']]);
    expect(snow(hints(base(c, {tempC: 0, aspect: 200})))[0]).toEqual({key: 'sun.hint.soften', params: {time: '10:30'}});
  });
  it('is too cold from -6 down', () => {
    expect(soft(9, {tempC: -6})).toEqual([{key: 'sun.hint.tooCold'}]);
    expect(soft(1, {tempC: -6})).toEqual([{key: 'sun.hint.tooCold'}]);
    expect(soft(9, {tempC: -6, snow24: 5}).map(m => m.key)).toEqual(['sun.hint.tooColdFresh']);
    expect(soft(9, {tempC: -5.9})).toEqual([]); // the brief's -2 floor wins over its '-5.9 softens' line
  });
});

describe('slush', () => {
  const sl = (n: number, tempC: number) => snow(hints(base(sunFrom(6, n), {tempC, aspect: 180})));
  it('fires from 3 C and 120 minutes', () => {
    expect(sl(12, 3)).toEqual([{key: 'sun.hint.slush', params: {time: '11:00'}}]);
    expect(sl(12, 2.9).map(m => m.key)).toEqual(['sun.hint.soften']);
    expect(sl(11, 3).map(m => m.key)).toEqual(['sun.hint.soften']);
  });
});

describe('icy', () => {
  // sun for `sun` cells from 08:00, shade for `shade` cells, flat after
  const icy = (sun: number, shade: number, tempC: number) =>
    snow(hints(base(strip('flat', [[0, sun, 'sun'], [sun, shade, 'shade']]), {tempC, aspect: 0, slot: 40})));
  it('needs an hour of sun then an hour of shade at or below 0 C', () => {
    expect(icy(6, 6, 0)).toEqual([{key: 'sun.hint.icy', params: {time: '10:00'}}]);
    expect(icy(6, 6, 0.1)).toEqual([]);
    expect(icy(5, 6, 0)).toEqual([]);
    expect(icy(6, 5, 0)).toEqual([]);
  });
  it('reports the first qualifying shade run', () => {
    const c = strip('flat', [[0, 2, 'sun'], [2, 3, 'shade'], [5, 6, 'sun'], [11, 7, 'shade']]);
    expect(snow(hints(base(c, {tempC: -1, aspect: 0})))).toEqual([{key: 'sun.hint.icy', params: {time: '10:50'}}]);
  });
});

describe('powder', () => {
  const c = strip('sun', [[0, 6, 'shade']]);
  it('needs 5 cm and mostly shade so far', () => {
    expect(snow(hints(base(c, {snow24: 5, slot: 7, tempC: 1, aspect: 0})).filter(m => m.key !== 'sun.hint.slush'))).toEqual([{key: 'sun.hint.powder'}]);
    expect(keys(hints(base(c, {snow24: 4.9, slot: 7, tempC: null})))).not.toContain('sun.hint.powder');
    expect(keys(hints(base(c, {snow24: 5, slot: 20, tempC: null})))).not.toContain('sun.hint.powder');
  });
});

describe('cap', () => {
  const c = strip('flat', [[0, 8, 'shade'], [8, 6, 'sun'], [14, 6, 'shade']]);
  it('never gives more than two snow hints, in order', () => {
    const r = hints(base(c, {tempC: 0, snow24: 9, slot: 7, aspect: 180}));
    expect(keys(r)).toEqual(['sun.card.spans', 'sun.hint.icy', 'sun.hint.powder']);
    expect(keys(hints(base(strip('flat', [[0, 8, 'shade'], [8, 9, 'sun'], [17, 6, 'shade']]), {tempC: 0, snow24: 9, slot: 7, aspect: 180}))))
      .toEqual(['sun.card.spans', 'sun.hint.soften', 'sun.hint.icy']);
  });
  });
