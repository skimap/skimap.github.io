import {describe, expect, it} from 'vitest'
import {DIRS, STATES} from './light'
import {CELLS, DAY_START, STEP, localToDate} from './clock'
import {sunPosition} from './position'
import {edgeAspect, edgeStrip, sampleStatesAt} from './strip'
import type {SunBlock} from './format'
import type {Forecast} from './forecast'

const TZ = 'Europe/Vienna';
const YMD = '2026-06-21';

function block(horizonHalfDeg: number, aspects: number[] = [64, 64, 255], winterLat = 47.2): SunBlock {
  const n = aspects.length;
  return {
    info: {name: 'T', lat: winterLat, lon: 12.7, elev: 1800, tz: TZ, trees: false, bbox: [12.6, 47.1, 12.8, 47.3], spacing: 25, samples: n, offset: 0, length: 0},
    edges: [{id: 1, name: null, start: 0, count: n}],
    lon: new Float64Array(n).fill(12.7), lat: new Float64Array(n).fill(winterLat),
    aspect: Uint8Array.from(aspects), horizon: new Uint8Array(n * DIRS).fill(horizonHalfDeg),
  };
}
const fc = (cloud: number | null): Forecast => ({fetchedAt: 0, hours: Array.from({length: 24}, (_, h) => ({t: `${YMD}T${String(h).padStart(2, '0')}:00`, temp: 0, cloud, snow: 0}))});

describe('edgeStrip', () => {
  it('has CELLS states, shade until the sun clears the skyline', () => {
    const b = block(2 * 45); // 45 degree skyline all round
    const s = edgeStrip(b, 0, YMD, null);
    expect(s).toHaveLength(CELLS);
    const firstSun = s.findIndex(x => x === 'sun');
    expect(firstSun).toBeGreaterThan(0);
    for (let i = 0; i < CELLS; i++) {
      const el = sunPosition(localToDate(TZ, YMD, DAY_START + STEP * i), 47.2, 12.7).elevation;
      expect(s[i], `cell ${i}`).toBe(el > 45 ? 'sun' : 'shade');
    }
  });
  it('turns sunlit cells flat under heavy cloud and keeps them sun when cloud is unknown', () => {
    const b = block(0);
    expect(edgeStrip(b, 0, YMD, fc(90)).filter(x => x === 'flat').length).toBeGreaterThan(20);
    expect(edgeStrip(b, 0, YMD, fc(90)).includes('sun')).toBe(false);
    const unknown = edgeStrip(b, 0, YMD, fc(null));
    expect(unknown).toEqual(edgeStrip(b, 0, YMD, null));
    expect(unknown.includes('flat')).toBe(false);
    expect(unknown.includes('sun')).toBe(true);
  });
  it('is shade at 08:00 in winter before sunrise', () => {
    const b = block(0);
    b.info.lon = 6; // far west in the time zone: sunrise after 08:00 local
    expect(sunPosition(localToDate(TZ, '2026-12-21', 480), 47.2, 6).elevation).toBeLessThan(0);
    expect(edgeStrip(b, 0, '2026-12-21', null)[0]).toBe('shade');
  });
  it('gives a tie across samples to the sunnier state', () => {
    const b = block(0, [64, 64]);
    b.horizon.fill(255, 0, DIRS); // sample 0 blocked by a 127 degree skyline
    const s = edgeStrip(b, 0, YMD, null);
    expect(s[30]).toBe('sun');
  });
  it('copes with an unknown edge', () => {
    expect(edgeStrip(block(0), 5, YMD, null)).toEqual(new Array(CELLS).fill('shade'));
  });
});

describe('edgeAspect', () => {
  it('takes the majority 45 degree sector', () => {
    expect(edgeAspect(block(0, [64, 64, 255]), 0)).toBeCloseTo(90, 0);
    expect(edgeAspect(block(0, [64, 64, 180]), 0)).toBeCloseTo(90, 0);
  });
  it('is null for flat ground or no edge', () => {
    expect(edgeAspect(block(0, [255, 255, 255]), 0)).toBeNull();
    expect(edgeAspect(block(0), 9)).toBeNull();
  });
});

describe('sampleStatesAt', () => {
  it('returns a state code per sample', () => {
    const b = block(0, [64, 64, 255]);
    const out = sampleStatesAt(b, YMD, 720, fc(90));
    expect(out).toHaveLength(3);
    for (const c of out) { expect(c).toBeGreaterThanOrEqual(0); expect(c).toBeLessThan(4); }
    expect(Array.from(out)).toEqual([2, 2, 2]);
    expect(STATES[sampleStatesAt(b, YMD, 720, null)[0]]).toBe('sun');
  });
  it('reuses a big enough buffer', () => {
    const buf = new Uint8Array(3);
    expect(sampleStatesAt(block(0), YMD, 720, null, buf)).toBe(buf);
  });
});
