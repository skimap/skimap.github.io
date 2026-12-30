import {useEffect, useId, useRef, useState} from 'react'
import {STOP_KINDS, type DayStop, type StopKind} from '../day/client'
import {KIND_LABEL, stopClock, stopLabel, stopsLine, stopTime, type DayStops as Stops} from '../day/stops'
import {useLang} from '../i18n'
import type {LatLon} from '../route/graph'
import {Fold} from '../ui/Fold'
import {ChevronIcon} from '../ui/icons'
import {moves} from '../ui/sheetStage'

const ROW = 'w-full min-h-[44px] flex items-center gap-3 px-3 py-2 text-left';
const RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text';
const CHIP = `press-in relative min-h-[44px] px-3.5 rounded-full text-callout font-semibold focus-visible:outline-offset-2 ${RING}`;

/** What one stop was, and the way back to the estimate. */
function Choices({stop, busy, failed, onChoose}: {stop: DayStop; busy: boolean; failed: boolean; onChoose: (kind: StopKind | null) => void}) {
    const {t} = useLang();
    const box = useRef<HTMLDivElement>(null);
    const more = failed || !!stop.was;
    // the message and the way back come below, where the card may end
    useEffect(() => { if (more) box.current?.scrollIntoView?.({block: 'nearest'}); }, [more]);
    return (
        <div ref={box} className="px-3 pb-3 flex flex-col gap-2">
            <div role="group" aria-label={t('day.stops.which')} aria-busy={busy} className="flex flex-wrap gap-2">
                {STOP_KINDS.map(kind => (
                    <button key={kind} type="button" aria-pressed={kind === stop.kind} onClick={() => onChoose(kind)}
                            className={`${CHIP} ${kind === stop.kind ? 'bg-accent text-on-accent' : 'bg-surface text-ink'}`}>{t(KIND_LABEL[kind])}</button>
                ))}
            </div>
            {failed && <p role="alert" className="m-0 text-subhead text-danger">{t('day.stops.failed')}</p>}
            {stop.was && <button type="button" onClick={() => onChoose(null)} className={`self-start min-h-[44px] px-1 text-callout font-semibold text-accent-text active:opacity-70 ${RING}`}>{t('day.stops.back')}</button>}
        </div>
    );
}

/** Waits and hut visits of the day: a line, and in it each of them in the order of the day; a tap on one shows its place and
 *  what else it may have been. `stops` undefined: on their way. The line has room for two from the start, because the track is
 *  fitted above the card before they come. */
export default function DayStops({stops, tz, correct, onStop}: Omit<Stops, 'stops'> & {stops: DayStop[] | undefined; onStop: (at: LatLon | null) => void}) {
    const {t, lang} = useLang();
    const [open, setOpen] = useState(false);
    /** The start of the chosen stop. */
    const [chosen, setChosen] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    /** The start of the stop whose correction did not go through. */
    const [failed, setFailed] = useState<number | null>(null);
    const list = useId();
    const [lat, lon] = (open && stops?.find(s => s.at === chosen)?.p) || [];
    useEffect(() => {
        if (lat === undefined || lon === undefined) return;
        onStop([lat, lon]);
        return () => onStop(null);
    }, [lat, lon, onStop]);
    const choose = (at: number, kind: StopKind | null) => {
        if (busy) return;
        setBusy(true);
        setFailed(null);
        void correct(at, kind).then(ok => { setBusy(false); if (!ok) setFailed(at); });
    };
    return (
        <section data-testid="day-stops" aria-busy={!stops} className="bg-surface-2 rounded-tile overflow-hidden mb-3">
            <button type="button" aria-expanded={open && !!stops} aria-controls={list} disabled={!stops} onClick={() => setOpen(!open)}
                    className={`w-full min-h-[84px] flex items-center gap-3 px-3 py-2.5 text-left active:bg-separator focus-visible:outline-offset-[-2px] ${RING}`}>
                <span className="flex-1 min-w-0">
                    <span className="block text-subhead text-ink-2">{t('day.stops.title')}</span>
                    <span className="block text-callout font-semibold text-ink tabular-nums">{stops ? stopsLine(stops, lang) : '–'}</span>
                </span>
                {stops && <span className={`shrink-0 text-ink-3 turns flex items-center ${open ? 'rotate-90' : ''}`}><ChevronIcon size={18}/></span>}
            </button>
            {stops && <Fold open={open} id={list} className="border-t border-separator">
                <ul className="list-none m-0 p-0 divide-y divide-separator">
                    {stops.map((s, i) => {
                        const {at} = s, on = at !== undefined && at === chosen;
                        const inner = <>
                            {at !== undefined && <span className="shrink-0 w-12 text-body text-ink-2 tabular-nums">{stopClock(at, tz)}</span>}
                            <span className="flex-1 min-w-0">
                                <span className="block break-words text-body text-ink">{stopLabel(s, lang)}</span>
                                {s.was && <span className="block text-footnote text-ink-2">{t('day.stops.corrected')}</span>}
                            </span>
                            <span className="shrink-0 text-body text-ink-2 tabular-nums">{stopTime(s.s, lang)}</span>
                            {at !== undefined && <span className={`shrink-0 text-ink-3 turns flex items-center ${on ? 'rotate-90' : ''}`}><ChevronIcon size={16}/></span>}
                        </>;
                        return (
                            <li key={at ?? i} id={`${list}-${i}`}>
                                {at === undefined ? <div className={ROW}>{inner}</div> : <>
                                    <button type="button" aria-expanded={on} onClick={() => { setChosen(on ? null : at); setFailed(null); }}
                                            className={`${ROW} active:bg-separator focus-visible:outline-offset-[-2px] ${RING}`}>{inner}</button>
                                    <Fold open={on} onOpen={() => document.getElementById(`${list}-${i}`)?.scrollIntoView?.({block: 'nearest', behavior: moves() ? 'smooth' : 'auto'})}><Choices stop={s} busy={busy} failed={failed === at} onChoose={kind => choose(at, kind)}/></Fold>
                                </>}
                            </li>
                        );
                    })}
                </ul>
                <p className="m-0 px-3 py-2.5 border-t border-separator text-footnote text-ink-2">{t('day.stops.note')}</p>
            </Fold>}
        </section>
    );
}
