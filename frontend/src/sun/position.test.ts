import { describe, expect, it } from 'vitest';
import { sunPosition } from './position';

const LAT = 47.2692;
const LON = 11.4041;
const TOL = 0.2;

function near(actual: number, expected: number) {
  expect(Math.abs(actual - expected)).toBeLessThan(TOL);
}

describe('sunPosition', () => {
  it('Innsbruck winter noon', () => {
    const p = sunPosition(new Date('2026-01-15T11:00:00Z'), LAT, LON);
    near(p.azimuth, 174.0);
    near(p.elevation, 21.45);
  });
  it('Innsbruck winter morning', () => {
    const p = sunPosition(new Date('2026-01-15T08:00:00Z'), LAT, LON);
    near(p.azimuth, 133.0);
    near(p.elevation, 7.7);
  });
  it('Innsbruck midsummer', () => {
    const p = sunPosition(new Date('2026-06-21T10:00:00Z'), LAT, LON);
    near(p.azimuth, 140.8);
    near(p.elevation, 61.7);
  });
  it('equator at the equinox', () => {
    const p = sunPosition(new Date('2026-03-20T12:00:00Z'), 0, 0);
    near(p.elevation, 88.1);
  });
  it('polar night is far below the horizon, not NaN', () => {
    const p = sunPosition(new Date('2026-12-21T12:00:00Z'), 80, 0);
    expect(Number.isNaN(p.elevation)).toBe(false);
    expect(Number.isNaN(p.azimuth)).toBe(false);
    expect(p.elevation).toBeLessThan(-10);
  });
});
