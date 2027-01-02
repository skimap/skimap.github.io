import type {ReactNode} from 'react'
import {useLang} from '../i18n'
import {PISTE_LEGEND, PISTE_LIMITS} from '../legend'
import {percentText} from '../map/segments'

const COLOURS = PISTE_LEGEND.flatMap(g => g.items.map(i => i.color))
/** Half the room of a number in px, at the normal text size; a rough one has a sign more. */
const HALF = {avg: [39, 50], max: [26, 34]} as const

/** Where the bar ends, in %: a very steep part needs a longer one. */
export const scaleTop = (max: number) => max > 58 ? 100 : 60
const share = (pct: number, top: number) => Math.min(100, Math.max(0, pct / top * 100))

/** A number that stands at its mark, with its word on the side that has more room. */
function Label({at, half, word, children}: {at: number; half: number; word: string; children: ReactNode}) {
    const px = `calc(var(--ts) * ${half}px)`, left = at > 50
    return (
        <p className="m-0 grid items-baseline" style={{gridTemplateColumns: `clamp(0px, calc(${at.toFixed(1)}% - ${px}), calc(100% - 2 * ${px})) calc(2 * ${px}) minmax(0, 1fr)`}}>
            <span data-side={left ? 'left' : 'right'} className={`row-start-1 min-w-0 text-subhead font-semibold ${left ? 'col-start-1 text-right pr-1.5' : 'col-start-3 pl-1.5'}`}>{word}</span>{' '}
            <span className="row-start-1 col-start-2 text-center whitespace-nowrap font-bold tabular-nums">{children}</span>
        </p>
    )
}

/** The arrow of a number: down onto the bar from above, or up from below. */
const Mark = ({at, up}: {at: number; up?: boolean}) => (
    <svg data-testid={up ? 'mark-max' : 'mark-avg'} viewBox="0 0 18 28" width="18" height="28" className={`absolute -translate-x-1/2 ${up ? '-bottom-[11px]' : '-top-[11px]'}`} style={{left: `${at.toFixed(1)}%`}}>
        <path d={up ? 'M1 27H17L10.5 17V2H7.5V17Z' : 'M1 1H17L10.5 11V26H7.5V11Z'} fill="var(--ink)" stroke="var(--surface-2)" strokeWidth="1.5" strokeLinejoin="round"/>
    </svg>
)

/** The steepness on a bar in the map's own colours: the average over it, the steepest part under it. */
export function SteepScale({avg, max, rough}: {avg: number | null; max: number | null; rough: boolean}) {
    const {t} = useLang()
    const number = (v: number | null, cls: string) => <span className={cls}>{percentText(v, rough)}</span>
    const big = 'text-[calc(var(--ts)*34px)] leading-none'
    if (avg === null) return <p data-testid="seg-scale" className="m-0 flex items-baseline gap-2"><span className="text-subhead font-semibold">{t('seg.avgWord')}</span>{' '}{number(avg, `${big} font-bold`)}</p>
    const top = scaleTop(Math.max(avg, max ?? 0)), edges = [0, ...PISTE_LIMITS, top], a = share(avg, top), m = max === null ? null : share(max, top)
    return (
        <div data-testid="seg-scale">
            <Label at={a} half={HALF.avg[Number(rough)]} word={t('seg.avgWord')}>{number(avg, big)}</Label>
            <div className="relative h-4 my-[13px]" aria-hidden="true">
                <div className="absolute inset-0 flex rounded-full overflow-hidden shadow-[0_0_0_1px_var(--separator)]">
                    {COLOURS.map((c, i) => <span key={c} style={{background: c, width: `${(edges[i + 1] - edges[i]) / top * 100}%`}}/>)}
                </div>
                <Mark at={a}/>
                {m !== null && <Mark at={m} up/>}
            </div>
            {m !== null && <Label at={m} half={HALF.max[Number(rough)]} word={t('seg.maxWord')}>{number(max, 'text-metric-sm')}</Label>}
        </div>
    )
}
