import type {ReactNode} from 'react'

const S = ({size, w = 1.8, children}: {size: number; w?: number; children: ReactNode}) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
)
const arms = (length: number, branch = '') => [0, 60, 120, 180, 240, 300].map(a => <path key={a} transform={`rotate(${a} 12 12)`} d={`M12 12V${12 - length}${branch}`}/>)
const TWIGS = 'M12 6l-2.6-2.3M12 6l2.6-2.3'

/** One flake that melts from the first point of the scale to the last: in ice, sharp, just right, wet and blunt, dripping. */
export function Flake({k, size = 28}: {k: 0 | 1 | 2 | 3 | 4; size?: number}) {
    if (k === 0) return <S size={size} w={1.6}><path d="M12 1.5l9.1 5.25v10.5L12 22.5l-9.1-5.25V6.75z"/>{arms(6.5, 'M12 8.2l-1.8-1.6M12 8.2l1.8-1.6')}</S>
    if (k === 1) return <S size={size} w={1.7}>{arms(10, TWIGS)}</S>
    if (k === 2) return <S size={size} w={1.7}>
        <g transform="translate(.2 2.8) scale(.88)" strokeWidth={1.9}>{arms(10, TWIGS)}</g>
        <path fill="currentColor" strokeWidth={.8} d="M20.5.8l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z"/>
    </S>
    if (k === 3) return <S size={size} w={3.4}>{arms(8.5)}</S>
    return <S size={size} w={2.8}>
        <g transform="translate(1.5 -1) scale(.87)">{arms(8)}</g>
        <path strokeWidth={1.7} fill="currentColor" d="M5 17.5c-1.1 1.5-1.5 2.2-1.5 2.9a1.5 1.5 0 0 0 3 0c0-.7-.4-1.4-1.5-2.9zM18.8 16.5c-1.3 1.8-1.8 2.7-1.8 3.5a1.8 1.8 0 0 0 3.6 0c0-.8-.5-1.7-1.8-3.5z"/>
    </S>
}

export const ThumbIcon = ({down = false, size = 24}: {down?: boolean; size?: number}) => (
    <S size={size}><g transform={down ? 'rotate(180 12 12)' : undefined}>
        <path d="M7 10.5V20H4.5a1 1 0 0 1-1-1v-7.5a1 1 0 0 1 1-1zM7 10.5l4-7.2c1.6 0 2.6 1.2 2.3 2.8l-.6 3.4h5.5a2 2 0 0 1 2 2.4L18.9 18.4a2 2 0 0 1-2 1.6H7"/>
    </g></S>
)
