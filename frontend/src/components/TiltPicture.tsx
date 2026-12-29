import {TILT_COLOR} from '../map/segments'

/** The angle that is drawn: steeper than the ground, or a gentle tilt would look level. */
export const drawnTilt = (pct: number) => Math.min(30, Math.max(7, Math.atan(Math.abs(pct) / 100) * 180 / Math.PI * 1.5));

/** A skier from behind on ground that falls to one side, with an arrow down it. Its colours stay in the dark theme too: a picture. */
export function TiltPicture({side, pct}: {side: 'left' | 'right'; pct: number}) {
    const way = side === 'right' ? 1 : -1, deg = way * drawnTilt(pct);
    return (
        <svg data-testid="tilt-mark" viewBox="0 0 124 92" width="124" preserveAspectRatio="xMidYMid slice" className="shrink-0 self-stretch min-h-[92px] bg-[#dcebfa]" aria-hidden="true">
            <g transform={`rotate(${deg.toFixed(1)} 62 62)`}>
                <rect x="-60" y="62" width="244" height="120" fill="#ffffff"/>
                <path d="M-60 62H184" stroke="#141a26" strokeWidth="3"/>
            </g>
            <g transform="translate(62 62)">
                <path d="M-6 -2L-5 -17M6 -2L5 -17" stroke="#141a26" strokeWidth="6" strokeLinecap="round" transform={`rotate(${(deg / 2).toFixed(1)})`}/>
                <path d="M-6 -17L-8 -33Q0 -38 8 -33L6 -17Z" fill="#1d6fdc" stroke="#141a26" strokeWidth="2"/>
                <circle cy="-42" r="6.5" fill="#141a26"/>
                <path d="M-10 -2h7M3 -2h7" stroke="#141a26" strokeWidth="4" strokeLinecap="round" transform={`rotate(${deg.toFixed(1)})`}/>
            </g>
            <path d="M0 -5H14V-12L30 0L14 12V5H0Z" fill={TILT_COLOR} stroke="#141a26" strokeWidth="2.5" strokeLinejoin="round"
                  transform={`rotate(${deg.toFixed(1)} 62 62) translate(${62 + way * 24} 47) scale(${way} 1)`}/>
        </svg>
    );
}
