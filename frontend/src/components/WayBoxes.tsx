import {useEffect, useRef, useState} from 'react'
import {format, STRINGS, type Lang, type StringKey} from '../i18n'
import {stepColor} from '../map/routeLayer'
import type {RouteOk} from '../route/follow'
import type {Step} from '../route/graph'
import {moving, walked} from '../route/ways'
import {LiftIcon, SkyIcon, SteepIcon, WalkIcon} from '../ui/icons'
import {radioKeys, radioTab} from '../ui/radioKeys'
import {useMark} from '../ui/useMark'

/** One way to choose from, by its time on the move as its strip is, with what is said about it. `sun`: 0 to 1, null when there is nothing to say. */
export interface WayInfo {way: RouteOk; sun: number | null; /** a lift on it will have closed */ closed: boolean}

const minutes = (s: number) => Math.max(1, Math.round(s / 60));
/** "24 min", from an hour on "1 h 9 min". */
export function howLong(seconds: number, t: (k: StringKey) => string): string {
    const all = minutes(seconds), h = Math.floor(all / 60), n = all % 60;
    return [h > 0 && format(t('day.stops.h'), {n: h}), (n > 0 || h === 0) && format(t('route.minutes'), {n})].filter(Boolean).join(' ');
}
/** The minutes on foot; null when there is nothing to say: a few steps to the lift are part of every way. */
const onFoot = (way: RouteOk) => walked(way) >= 60 ? minutes(walked(way)) : null;
/** The share is an estimate: in steps of 5 %. */
export const sunPercent = (share: number) => Math.round(share * 20) * 5;

/** The steps as pieces of one strip: neighbours of one look are one piece. */
export function stripPieces(steps: Step[]): {kind: Step['kind']; color: string; time: number}[] {
    const out: {kind: Step['kind']; color: string; time: number}[] = [];
    for (const s of steps) {
        const color = stepColor(s), last = out[out.length - 1];
        if (last && last.kind === s.kind && last.color === color) last.time += s.time;
        else out.push({kind: s.kind, color, time: s.time});
    }
    return out;
}

/** The way in one line: slopes in their colours, lifts striped and walks dotted, each as long as it takes. It has a white edge
 *  as the line on the map has, so that black slopes show on a dark screen. */
export function Strip({steps}: {steps: Step[]}) {
    return (
        <span aria-hidden="true" className="flex gap-px p-[2px] rounded-full bg-on-accent overflow-hidden">
            {stripPieces(steps).map((p, i) => (
                <span key={i} className="h-1.5 min-w-[2px] first:rounded-l-full last:rounded-r-full"
                      style={{flex: `${p.time} 1 0`, background: p.kind === 'ski' ? p.color
                          : `repeating-linear-gradient(90deg, ${p.color} 0 ${p.kind === 'lift' ? '4px, transparent 4px 6px' : '2px, transparent 2px 5px'})`}}/>
            ))}
        </span>
    );
}

/** `narrow`: under each other, as three boxes on a phone have no room for one line. */
function Facts({info, t, narrow = false}: {info: WayInfo; t: (k: StringKey) => string; narrow?: boolean}) {
    const {way, sun} = info, foot = onFoot(way);
    return (
        <span className={`flex ${narrow ? 'flex-col items-start' : 'flex-wrap items-center gap-x-2.5'} text-footnote text-ink-2 tabular-nums`}>
            {way.steepest !== null && (
                <span className="inline-flex items-center gap-1" title={format(t('route.steepest'), {n: Math.round(way.steepest)})}>
                    <SteepIcon size={12}/>{way.steepestEst ? '≈' : ''}{Math.round(way.steepest)}%
                </span>
            )}
            {foot !== null && (
                <span className="inline-flex items-center gap-1" title={format(t('route.onFoot'), {n: foot})}><WalkIcon size={13}/>{format(t('route.minutes'), {n: foot})}</span>
            )}
            {sun !== null && (
                <span className="inline-flex items-center gap-1" title={format(t('route.sun.share'), {n: sunPercent(sun)})}><SkyIcon sky="sun" size={14}/>{sunPercent(sun)}%</span>
            )}
        </span>
    );
}

/** What a screen reader says of a way. */
export function wayLabel({way, sun, closed}: WayInfo, t: (k: StringKey) => string): string {
    const foot = onFoot(way);
    return [
        format(t(way.lifts === 0 ? 'route.bar.summaryNone' : way.lifts === 1 ? 'route.bar.summaryOne' : 'route.bar.summary'), {min: howLong(moving(way), t), lifts: way.lifts}),
        way.steepest !== null ? format(t('route.steepest'), {n: Math.round(way.steepest)}) : null,
        foot !== null ? format(t('route.onFoot'), {n: foot}) : null,
        sun !== null ? format(t('route.sun.share'), {n: sunPercent(sun)}) : null,
        closed ? t('route.small.closed') : null,
    ].filter(Boolean).join(', ');
}

/** The ways side by side, to choose one. A single way shows its strip only. */
export default function WayBoxes({lang, ways, chosen, onChoose}: {lang: Lang; ways: WayInfo[]; chosen: number; onChoose: (i: number) => void}) {
    const t = (k: StringKey) => STRINGS[lang][k];
    if (!ways.length || !ways[0].way.steps.length) return null;
    if (ways.length === 1) {
        return (
            <div data-testid="way-one" className="flex items-center gap-3 min-h-[24px]">
                <span className="flex-1 min-w-0"><Strip steps={ways[0].way.steps}/></span>
                <Facts info={ways[0]} t={t}/>
            </div>
        );
    }
    return <Boxes {...{lang, ways, chosen, onChoose}}/>;
}

/** Ways whose boxes have been on the screen. */
const seen = new WeakSet<RouteOk>();

function Boxes({lang, ways, chosen, onChoose}: {lang: Lang; ways: WayInfo[]; chosen: number; onChoose: (i: number) => void}) {
    const t = (k: StringKey) => STRINGS[lang][k];
    // They come up one after another when they are found, not each time the sheet opens or takes another size.
    const [enters] = useState(() => !seen.has(ways[1].way));
    useEffect(() => ways.forEach(({way}) => seen.add(way)), [ways]);
    const group = useRef<HTMLDivElement>(null);
    useMark(group, chosen);
    return (
        <div ref={group} role="radiogroup" aria-label={t('route.ways')} data-testid="ways" onKeyDown={radioKeys} className={`relative isolate flex gap-2 ${enters ? 'ways-enter' : ''}`}>
            {ways.map((info, i) => {
                const on = i === chosen, {way, closed} = info;
                return (
                    <button key={i} type="button" role="radio" aria-checked={on} tabIndex={radioTab(on, i === 0, true)} aria-label={wayLabel(info, t)} onClick={() => onChoose(i)}
                            className="press-in relative flex-1 min-w-0 min-h-[72px] flex rounded-btn text-left text-ink
                                focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text">
                        <span aria-hidden="true" className="absolute inset-0 -z-20 rounded-btn bg-surface shadow-[inset_0_0_0_1px_var(--field-border)]"/>
                        {on && <span data-mark="" aria-hidden="true" className="absolute inset-0 -z-10 rounded-btn bg-accent-tint shadow-[inset_0_0_0_2px_var(--accent)]"/>}
                        <span className="flex-1 min-w-0 flex flex-col gap-1.5 px-2 py-2">
                        <span className="flex flex-wrap items-center justify-between gap-x-1">
                            <span className="text-callout font-bold tabular-nums whitespace-nowrap">{format(t('route.minutes'), {n: minutes(moving(way))})}</span>
                            {way.lifts > 0 && <span className={`inline-flex items-center gap-0.5 text-footnote tabular-nums ${closed ? 'text-danger font-bold' : 'text-ink-2'}`}><LiftIcon size={14}/>{way.lifts}</span>}
                        </span>
                        <Strip steps={way.steps}/>
                        <Facts info={info} t={t} narrow={ways.length > 2}/>
                        </span>
                    </button>
                );
            })}
        </div>
    );
}
