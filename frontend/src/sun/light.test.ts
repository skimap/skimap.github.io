import { describe, expect, it } from 'vitest';
import { isSunlit, lightState, majority, skylineAngle, STATES, type LightState } from './light';

function horizon(): Uint8Array {
  const h = new Uint8Array(32).fill(20);
  h[16] = 60;
  return h;
}

describe('skylineAngle', () => {
  it('reads a direction exactly', () => expect(skylineAngle(horizon(), 0, 180)).toBe(30));
  it('interpolates between directions', () => expect(skylineAngle(horizon(), 0, 185.625)).toBe(20));
  it('wraps at 360', () => expect(skylineAngle(horizon(), 0, 359.9)).toBeCloseTo(10, 1));
  it('wraps exactly at 360 and negative azimuths', () => {
    expect(skylineAngle(horizon(), 0, 360)).toBe(10);
    expect(skylineAngle(horizon(), 0, -180)).toBe(30);
  });
  it('is sample-major', () => {
    const h = new Uint8Array(64).fill(20);
    h[32 + 8] = 40;
    expect(skylineAngle(h, 1, 90)).toBe(20);
    expect(skylineAngle(h, 0, 90)).toBe(10);
  });
});

describe('isSunlit', () => {
  const h = horizon();
  it('compares elevation with the skyline', () => {
    expect(isSunlit(h, 0, { azimuth: 185.625, elevation: 19.9 })).toBe(false);
    expect(isSunlit(h, 0, { azimuth: 185.625, elevation: 20.1 })).toBe(true);
  });
  it('is shade with the sun at or below the horizon, even over a flat horizon', () => {
    const flat = new Uint8Array(32);
    expect(isSunlit(flat, 0, { azimuth: 90, elevation: 0 })).toBe(false);
    expect(isSunlit(flat, 0, { azimuth: 90, elevation: -5 })).toBe(false);
  });
  it('is shade for NaN input', () => {
    expect(isSunlit(h, 0, { azimuth: NaN, elevation: NaN })).toBe(false);
    expect(isSunlit(h, 0, { azimuth: NaN, elevation: 40 })).toBe(false);
  });
});

describe('lightState', () => {
  it('maps the table', () => {
    expect(lightState(true, null)).toBe('sun');
    expect(lightState(true, 49)).toBe('sun');
    expect(lightState(true, 50)).toBe('dim');
    expect(lightState(true, 80)).toBe('dim');
    expect(lightState(true, 81)).toBe('flat');
    expect(lightState(false, 95)).toBe('shade');
    expect(lightState(false, null)).toBe('shade');
  });
  it('orders STATES sunniest first', () => {
    expect(STATES).toEqual(['sun', 'dim', 'flat', 'shade']);
  });
});

describe('majority', () => {
  it('ties go to the sunnier state', () => {
    expect(majority(['shade', 'sun', 'shade', 'sun'])).toBe('sun');
  });
  it('picks the most common', () => {
    expect(majority(['shade', 'shade', 'sun'])).toBe('shade');
  });
  it('accepts any ArrayLike', () => {
    const a: ArrayLike<LightState> = { 0: 'flat', 1: 'dim', length: 2 };
    expect(majority(a)).toBe('dim');
  });
});
