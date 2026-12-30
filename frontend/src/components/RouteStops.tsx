import {useState, type ReactNode} from 'react'
import {format, STRINGS, type Lang, type StringKey} from '../i18n'
import {BREAKS, MAX_AVOIDED, MAX_STOPS, type AvoidKind} from '../route/ways'
import {Button, IconButton} from '../ui/Button'
import {Fold} from '../ui/Fold'
import {CloseIcon, CupIcon, DownIcon, NoEntryIcon, PlusIcon, UpIcon} from '../ui/icons'

export interface StopRow {name: string; /** "14:38", null without a way */ time: string | null; /** when the break there ends, null without one */ leaves: string | null; /** minutes of break, 0: none */ pause: number; /** behind already, while following */ done: boolean}
/** When one is at the stop: "12:13–12:58" with a break, "12:13" without. */
export const stopTimes = (s: Pick<StopRow, 'time' | 'leaves'>) => s.time && s.leaves ? `${s.time}–${s.leaves}` : s.time;
export interface AvoidRow {name: string; kind: AvoidKind}

/** The mark of a stop, as on the map. */
export function StopMark({n}: {n: number}) {
    return <span aria-hidden="true" className="shrink-0 w-7 h-7 rounded-full border-[3px] border-accent bg-on-accent text-accent grid place-items-center text-footnote font-bold tabular-nums">{n}</span>;
}
const AvoidMark = () => (
    <span aria-hidden="true" className="shrink-0 w-7 h-7 rounded-full bg-danger grid place-items-center"><span className="block w-3.5 h-1 rounded-[1px] bg-on-danger"/></span>
);

const PILL = 'press flex-1 min-w-0 min-h-[44px] px-2 rounded-full bg-transparent border border-field-border text-ink text-callout font-semibold inline-flex items-center justify-center gap-1.5 active:bg-surface-2 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text';

/** The two buttons under From and To: they add the first one, and open the list once there is one. */
export function StopButtons({lang, stops, avoided, off, onStop, onAvoid}: {lang: Lang; stops: number; avoided: number; off: boolean; onStop: () => void; onAvoid: () => void}) {
    const t = (k: StringKey) => STRINGS[lang][k];
    return (
        <div className="flex gap-2" data-testid="stop-buttons">
            <button type="button" className={PILL} disabled={off} onClick={onStop}>{stops ? <span aria-hidden="true" className="shrink-0 w-4 h-4 rounded-full border-[3px] border-accent bg-on-accent"/> : <PlusIcon size={18}/>}<span className="truncate">{stops ? format(t('route.stopsN'), {n: stops}) : t('route.stop')}</span></button>
            <button type="button" className={PILL} disabled={off} onClick={onAvoid}><NoEntryIcon size={18}/><span className="truncate">{avoided ? format(t('route.avoidN'), {n: avoided}) : t('route.avoid')}</span></button>
        </div>
    );
}

/** `below`: what stands under the name, as wide as the row. */
function Row({mark, name, note, below, children}: {mark: ReactNode; name: string; note: string | null; below?: ReactNode; children: ReactNode}) {
    return (
        <li className="py-1.5 border-b border-separator last:border-b-0">
            <div className="flex items-center gap-2 min-h-[44px]">
            {mark}
            <span className="flex-1 min-w-0 ml-1">
                <span className="block text-body leading-tight line-clamp-2 [overflow-wrap:anywhere]" title={name}>{name}</span>
                {note && <span className="block text-subhead text-ink-2">{note}</span>}
            </span>
            {children}
            </div>
            {below}
        </li>
    );
}

const CHOICE = 'press min-h-[48px] px-1 rounded-btn text-callout font-semibold tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text';

/** The break at a stop: how long it is, and to choose another. */
function Break({lang, name, pause, open, onOpen, onPause}: {lang: Lang; name: string; pause: number; open: boolean; onOpen: (v: boolean) => void; onPause: (minutes: number) => void}) {
    const t = (k: StringKey) => STRINGS[lang][k];
    const text = pause ? format(t('route.breakN'), {n: pause}) : t('route.break'), at = format(t('route.breakAt'), {x: name});
    return (
        <div className="flex flex-col gap-2 pl-9 pb-1">
            <button type="button" aria-expanded={open} aria-label={pause ? `${at}: ${text}` : at} onClick={() => onOpen(!open)}
                    className={`press self-start min-h-[44px] px-4 rounded-full inline-flex items-center gap-1.5 text-callout font-semibold active:opacity-70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text ${pause ? 'bg-accent-tint text-ink' : 'bg-surface-2 text-accent-text'}`}>
                {pause ? <CupIcon size={18}/> : <PlusIcon size={18}/>}{text}
            </button>
            <Fold open={open}>
                <div role="group" aria-label={at} className="grid grid-cols-3 gap-2 p-0.5">
                    {[0, ...BREAKS].map(n => (
                        <button key={n} type="button" aria-pressed={n === pause} onClick={() => { onPause(n); onOpen(false); }}
                                className={`${CHOICE} ${n === pause ? 'bg-accent text-on-accent' : 'bg-surface-2 text-ink active:opacity-70'}`}>
                            {n ? format(t('route.minutes'), {n}) : t('route.breakNone')}
                        </button>
                    ))}
                </div>
            </Fold>
        </div>
    );
}

const AVOID_NOTE: Record<AvoidKind, StringKey> = {slope: 'route.avoidSlope', lift: 'route.avoidLift', run: 'route.avoidRun'};

/** The stops in their order and the avoided places, to change them. */
export default function RouteStops({lang, stops, avoided, onSwap, onPause, onRemoveStop, onRemoveAvoided}: {
    lang: Lang; stops: StopRow[]; avoided: AvoidRow[];
    /** The stop at `i` and the one after it change places. */
    onSwap: (i: number) => void;
    onPause: (i: number, minutes: number) => void;
    onRemoveStop: (i: number) => void;
    onRemoveAvoided: (i: number) => void;
}) {
    const t = (k: StringKey) => STRINGS[lang][k];
    /** The stop whose break is being chosen. */
    const [choosing, setChoosing] = useState<number | null>(null);
    if (!stops.length && !avoided.length) return null;
    return (
        <ul className="list-none m-0 p-0" data-testid="route-places" aria-label={t('route.places')}>
            {stops.map((s, i) => (
                <Row key={`s${i}`} mark={<StopMark n={i + 1}/>} name={s.name} note={s.done ? s.leaves ? format(t('route.breakNow'), {time: s.leaves}) : t('route.stopDone') : s.leaves ? stopTimes(s) : s.time && format(t('route.stopAt'), {time: s.time})}
                     below={!s.done && <Break lang={lang} name={s.name} pause={s.pause} open={choosing === i} onOpen={v => setChoosing(v ? i : null)} onPause={m => onPause(i, m)}/>}>
                    {stops.length > 1 && <>
                        <IconButton label={format(t('route.up'), {x: s.name})} disabled={i === 0 || s.done || stops[i - 1].done} onClick={() => { setChoosing(null); onSwap(i - 1); }}><UpIcon size={18}/></IconButton>
                        <IconButton label={format(t('route.downList'), {x: s.name})} disabled={i === stops.length - 1 || s.done} onClick={() => { setChoosing(null); onSwap(i); }}><DownIcon size={18}/></IconButton>
                    </>}
                    <IconButton label={format(t('route.remove'), {x: s.name})} onClick={() => { setChoosing(null); onRemoveStop(i); }}><CloseIcon size={18}/></IconButton>
                </Row>
            ))}
            {avoided.map((a, i) => (
                <Row key={`a${i}`} mark={<AvoidMark/>} name={a.name} note={t(AVOID_NOTE[a.kind])}>
                    <IconButton label={format(t('route.remove'), {x: a.name})} onClick={() => onRemoveAvoided(i)}><CloseIcon size={18}/></IconButton>
                </Row>
            ))}
        </ul>
    );
}

/** Under the list: one more of each, as long as there is room. */
export function AddMore({lang, stops, avoided, onStop, onAvoid}: {lang: Lang; stops: number; avoided: number; onStop: () => void; onAvoid: () => void}) {
    const t = (k: StringKey) => STRINGS[lang][k];
    const button = 'flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 !px-2';
    return (
        <div>
            <div className="flex gap-2">
                <Button variant="secondary" className={button} disabled={stops >= MAX_STOPS} onClick={onStop}><PlusIcon size={18}/>{t('route.stop')}</Button>
                <Button variant="secondary" className={button} disabled={avoided >= MAX_AVOIDED} onClick={onAvoid}><NoEntryIcon size={18}/>{t('route.avoid')}</Button>
            </div>
            {(stops >= MAX_STOPS || avoided >= MAX_AVOIDED) && <p className="m-0 mt-2 text-subhead text-ink-2">{[stops >= MAX_STOPS && t('route.fullStops'), avoided >= MAX_AVOIDED && t('route.fullAvoid')].filter(Boolean).join(' · ')}</p>}
        </div>
    );
}
