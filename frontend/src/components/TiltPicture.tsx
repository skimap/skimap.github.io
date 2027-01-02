import {TILT_COLOR, TILT_PICTURE} from '../map/segments'

/** The angle that is drawn: steeper than the ground, or a gentle tilt would look level. */
export const drawnTilt = (pct: number) => Math.min(30, Math.max(7, Math.atan(Math.abs(pct) / 100) * 180 / Math.PI * 1.5));

/** A skier from behind on ground that falls to one side, with an arrow down it; without a side the ground is level. */
export function TiltPicture({side, pct = 0}: {side?: 'left' | 'right'; pct?: number}) {
    const {sky, snow, ink, coat} = TILT_PICTURE;
    const way = side === 'right' ? 1 : -1, deg = side ? way * drawnTilt(pct) : 0;
    return (
        <svg data-testid={side ? 'tilt-mark' : 'tilt-level'} viewBox="0 0 124 92" width="70" height="52" preserveAspectRatio="xMidYMid slice" className="shrink-0 rounded-sm" style={{background: sky}} aria-hidden="true">
            <g transform={`rotate(${deg.toFixed(1)} 62 62)`}>
                <rect x="-60" y="62" width="244" height="120" fill={snow}/>
                <path d="M-60 62H184" stroke={ink} strokeWidth="3"/>
            </g>
            <g transform="translate(62 62)">
                <path d="M-6 -2L-5 -17M6 -2L5 -17" stroke={ink} strokeWidth="6" strokeLinecap="round" transform={`rotate(${(deg / 2).toFixed(1)})`}/>
                <path d="M-6 -17L-8 -33Q0 -38 8 -33L6 -17Z" fill={coat} stroke={ink} strokeWidth="2"/>
                <circle cy="-42" r="6.5" fill={ink}/>
                <path d="M-10 -2h7M3 -2h7" stroke={ink} strokeWidth="4" strokeLinecap="round" transform={`rotate(${deg.toFixed(1)})`}/>
            </g>
            {side && <path d="M0 -5H14V-12L30 0L14 12V5H0Z" fill={TILT_COLOR} stroke={ink} strokeWidth="2.5" strokeLinejoin="round"
                  transform={`rotate(${deg.toFixed(1)} 62 62) translate(${62 + way * 24} 47) scale(${way} 1)`}/>}
        </svg>
    );
}
