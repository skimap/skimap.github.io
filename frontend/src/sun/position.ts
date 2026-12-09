export interface SunPos {
  azimuth: number; // degrees clockwise from north
  elevation: number; // degrees above the geometric horizon (no refraction)
}

const RAD = Math.PI / 180;

/** NOAA solar position algorithm. Longitude is east-positive. */
export function sunPosition(at: Date, lat: number, lon: number): SunPos {
  const jd = at.getTime() / 86400000 + 2440587.5;
  const t = (jd - 2451545.0) / 36525;

  const l0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const mr = m * RAD;
  const c =
    Math.sin(mr) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * mr) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * mr) * 0.000289;
  const trueLong = l0 + c;
  const omega = 125.04 - 1934.136 * t;
  const appLong = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);

  const meanObliq = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const obliq = meanObliq + 0.00256 * Math.cos(omega * RAD);
  const decl = Math.asin(Math.sin(obliq * RAD) * Math.sin(appLong * RAD));

  const y = Math.tan((obliq * RAD) / 2) ** 2;
  const l0r = l0 * RAD;
  const eqTime =
    4 *
    (y * Math.sin(2 * l0r) -
      2 * e * Math.sin(mr) +
      4 * e * y * Math.sin(mr) * Math.cos(2 * l0r) -
      0.5 * y * y * Math.sin(4 * l0r) -
      1.25 * e * e * Math.sin(2 * mr)) /
    RAD; // minutes

  const utcMinutes =
    at.getUTCHours() * 60 + at.getUTCMinutes() + at.getUTCSeconds() / 60 + at.getUTCMilliseconds() / 60000;
  const trueSolarTime = (((utcMinutes + eqTime + 4 * lon) % 1440) + 1440) % 1440;
  const hourAngle = trueSolarTime / 4 - 180; // degrees, negative in the morning
  const ha = hourAngle * RAD;

  const latr = lat * RAD;
  const cosZenith = Math.min(
    1,
    Math.max(-1, Math.sin(latr) * Math.sin(decl) + Math.cos(latr) * Math.cos(decl) * Math.cos(ha)),
  );
  const zenith = Math.acos(cosZenith);
  const elevation = 90 - zenith / RAD;

  const sinZ = Math.sin(zenith);
  let azimuth: number;
  if (sinZ < 1e-9) {
    azimuth = 180; // sun at the zenith: azimuth undefined, pick a finite value
  } else {
    const cosAz = Math.min(1, Math.max(-1, (Math.sin(latr) * cosZenith - Math.sin(decl)) / (Math.cos(latr) * sinZ)));
    const a = Math.acos(cosAz) / RAD;
    azimuth = hourAngle > 0 ? (a + 180) % 360 : (540 - a) % 360;
  }
  if (!Number.isFinite(azimuth)) azimuth = 180; // at the poles cos(lat) is 0
  return { azimuth, elevation };
}
