const PAD = 4;

/** Points as [x, y] in a square box: longitude scaled by cos(latitude), north up, fitted and centred. */
export function sketchPoints(sketch: number[][], size: number): [number, number][] {
    const pts = sketch.filter(p => p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (pts.length === 0) return [];
    const lats = pts.map(p => p[1]), lons = pts.map(p => p[0]);
    const lat0 = Math.min(...lats), lat1 = Math.max(...lats), lon0 = Math.min(...lons), lon1 = Math.max(...lons);
    const k = Math.max(Math.cos(((lat0 + lat1) / 2) * Math.PI / 180), 0.01);
    const w = (lon1 - lon0) * k, h = lat1 - lat0;
    const room = size - 2 * PAD;
    const scale = Math.max(w, h) > 0 ? room / Math.max(w, h) : 0;
    const ox = (size - w * scale) / 2, oy = (size - h * scale) / 2;
    return pts.map(p => [ox + (p[0] - lon0) * k * scale, oy + (lat1 - p[1]) * scale]);
}

const num = (n: number) => String(Math.round(n * 10) / 10);

/** A day's track as a small line picture. The line takes its colour from a token class. */
export default function TrackSketch({sketch, size}: {sketch: number[][]; size: number}) {
    const pts = sketchPoints(sketch, size);
    return (
        <svg viewBox={`0 0 ${size} ${size}`} width="100%" height="100%" role="img" aria-hidden="true" data-testid="track-sketch" className="block">
            {pts.length === 1 && <circle cx={num(pts[0][0])} cy={num(pts[0][1])} r={2.5} className="fill-accent"/>}
            {pts.length > 1 && (
                <polyline points={pts.map(p => `${num(p[0])},${num(p[1])}`).join(' ')} fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="stroke-accent"/>
            )}
        </svg>
    );
}
