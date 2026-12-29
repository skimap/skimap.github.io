import type {ReactNode} from 'react'
import {format, STRINGS, type Lang, type StringKey} from '../i18n'
import {MAX_AVOIDED, MAX_STOPS, type AvoidKind} from '../route/ways'
import {Button, IconButton} from '../ui/Button'
import {CloseIcon, DownIcon, NoEntryIcon, PlusIcon, UpIcon} from '../ui/icons'

export interface StopRow {name: string; /** "14:38", null without a way */ time: string | null; /** behind already, while following */ done: boolean}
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

function Row({mark, name, note, children}: {mark: ReactNode; name: string; note: string | null; children: ReactNode}) {
    return (
        <li className="flex items-center gap-2 min-h-[56px] py-1.5 border-b border-separator last:border-b-0">
            {mark}
            <span className="flex-1 min-w-0 ml-1">
                <span className="block text-body leading-tight line-clamp-2 [overflow-wrap:anywhere]" title={name}>{name}</span>
                {note && <span className="block text-subhead text-ink-2">{note}</span>}
            </span>
            {children}
        </li>
    );
}

const AVOID_NOTE: Record<AvoidKind, StringKey> = {slope: 'route.avoidSlope', lift: 'route.avoidLift', run: 'route.avoidRun'};

/** The stops in their order and the avoided places, to change them. */
export default function RouteStops({lang, stops, avoided, onSwap, onRemoveStop, onRemoveAvoided}: {
    lang: Lang; stops: StopRow[]; avoided: AvoidRow[];
    /** The stop at `i` and the one after it change places. */
    onSwap: (i: number) => void;
    onRemoveStop: (i: number) => void;
    onRemoveAvoided: (i: number) => void;
}) {
    const t = (k: StringKey) => STRINGS[lang][k];
    if (!stops.length && !avoided.length) return null;
    return (
        <ul className="list-none m-0 p-0" data-testid="route-places" aria-label={t('route.places')}>
            {stops.map((s, i) => (
                <Row key={`s${i}`} mark={<StopMark n={i + 1}/>} name={s.name} note={s.done ? t('route.stopDone') : s.time && format(t('route.stopAt'), {time: s.time})}>
                    {stops.length > 1 && <>
                        <IconButton label={format(t('route.up'), {x: s.name})} disabled={i === 0 || s.done || stops[i - 1].done} onClick={() => onSwap(i - 1)}><UpIcon size={18}/></IconButton>
                        <IconButton label={format(t('route.downList'), {x: s.name})} disabled={i === stops.length - 1 || s.done} onClick={() => onSwap(i)}><DownIcon size={18}/></IconButton>
                    </>}
                    <IconButton label={format(t('route.remove'), {x: s.name})} onClick={() => onRemoveStop(i)}><CloseIcon size={18}/></IconButton>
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
