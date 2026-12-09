import type { SunPos } from './position';

export type LightState = 'sun' | 'dim' | 'flat' | 'shade';
/** Sunnier first; the index is the state code. */
export const STATES: readonly LightState[] = ['sun', 'dim', 'flat', 'shade'];
export const DIRS = 32;

const DIR_STEP = 360 / DIRS; // 11.25 degrees

/** Skyline elevation in degrees for a sample and azimuth; bytes are half degrees, sample-major. */
export function skylineAngle(horizon: Uint8Array, sample: number, azimuth: number): number {
  const az = ((azimuth % 360) + 360) % 360;
  const pos = az / DIR_STEP;
  const i0 = Math.floor(pos) % DIRS;
  const i1 = (i0 + 1) % DIRS;
  const f = pos - Math.floor(pos);
  const base = sample * DIRS;
  const a = horizon[base + i0] / 2;
  const b = horizon[base + i1] / 2;
  return a + (b - a) * f;
}

export function isSunlit(horizon: Uint8Array, sample: number, sun: SunPos): boolean {
  // Written so NaN and a sun at or below the horizon both fall through to shade.
  if (!(sun.elevation > 0) || !Number.isFinite(sun.azimuth)) return false;
  return sun.elevation > skylineAngle(horizon, sample, sun.azimuth);
}

/** cloud = low+mid cover percent (clamped to 0..100); null = no forecast. */
export function lightState(sunlit: boolean, cloud: number | null): LightState {
  if (!sunlit) return 'shade';
  if (cloud === null || !Number.isFinite(cloud)) return 'sun';
  const c = Math.min(100, Math.max(0, cloud));
  if (c < 50) return 'sun';
  if (c <= 80) return 'dim';
  return 'flat';
}

export function majority(states: ArrayLike<LightState>): LightState {
  const counts = new Array<number>(STATES.length).fill(0);
  for (let i = 0; i < states.length; i++) counts[STATES.indexOf(states[i])]++;
  let best = 0;
  for (let k = 1; k < counts.length; k++) if (counts[k] > counts[best]) best = k; // strict: ties keep the sunnier
  return STATES[best];
}
