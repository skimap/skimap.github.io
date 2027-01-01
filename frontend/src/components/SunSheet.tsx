import {useEffect, useMemo, useState} from 'react'
import {format, useLang, type Lang} from '../i18n'
import {SUN_COLORS} from '../legend'
import {pointAt, snowHours, type SnowHours, type SnowPlace} from '../snow/snow'
import type {SunSnow} from '../snow/useSunSnow'
import {CELLS, DAY_END, DAY_START, localToDate, STEP} from '../sun/clock'
import {hourAt, snowLast24h} from '../sun/forecast'
import {hints} from '../sun/hints'
import {useSlot, type SlotStore} from '../sun/slot'
import {edgeAspect, edgeStrip} from '../sun/strip'
import {Fold} from '../ui/Fold'
import BottomSheet from './BottomSheet'
import SnowTile, {SnowBones, SnowEstimate} from './SnowTile'
import {dayOptions, resortToday} from './SunPanel'
import type {SunModel} from './useSun'
import {useBackClose} from './useBackClose'

interface SunSheetProps {
    model: SunModel;
    open: boolean;
    onClose: () => void;
    lang: Lang;
    /** CSS `bottom` of the card: it lies on the time panel (sunCardBottom). */
    lift?: string;
    /** The slope whose snow the day server knows; null while that server is off. */
    snow?: SunSnow | 'wait' | null;
    /** The check of our own weather server was tapped. */
    onOwnWeather?: () => void;
}

const TICKS = [8, 10, 12, 14, 16, 17];

/** Where the chosen time is on the strip; "Now" can be outside it. */
function Marker({slot}: { slot: SlotStore }) {
    const left = useSlot(slot, s => (s.minutes - DAY_START) / (DAY_END - DAY_START) * 100);
    if (left < 0 || left > 100) return null;
    return <div data-testid="sun-marker" aria-hidden="true"
                className="absolute -top-1 w-[3px] h-[30px] -ml-px rounded-[2px] bg-ink shadow-[0_0_0_1px_var(--surface)]" style={{left: `${left}%`}}/>;
}

/** The snow model's hours there. undefined: on their way; null: there are none. */
function useSnowHours(place: SnowPlace | null): SnowHours | null | undefined {
    const [lat, lon] = place?.at ?? [null, null], aspect = place?.aspect ?? null, slope = place?.slope ?? null;
    const key = `${lat} ${lon} ${aspect} ${slope}`;
    const [got, setGot] = useState<{key: string; hours: SnowHours | null} | null>(null);
    useEffect(() => {
        if (lat === null || lon === null) return;
        let live = true;
        void snowHours({at: [lat, lon], aspect, slope}).then(hours => { if (live) setGot({key, hours}); });
        return () => { live = false; };
    }, [key, lat, lon, aspect, slope]);
    return lat === null ? null : got?.key === key ? got.hours : undefined;
}

const hourOf = (ms: number) => Math.floor(ms / 3600_000);

/** The day of one tapped run: its light from 8:00 to 17:00, and what the snow is probably like at the chosen time. */
export default function SunSheet({model, open, onClose, lang, lift, snow = null, onOwnWeather}: SunSheetProps) {
    const {t} = useLang();
    useBackClose(open, onClose);
    const {block, edge, resort, forecast} = model;
    const ymd = useSlot(model.slot, s => s.ymd);
    // By the cells of the strip: a drag renders the card once per cell, and only the marker in between.
    const cell = useSlot(model.slot, s => Math.floor((s.minutes - DAY_START) / STEP));
    const minutes = DAY_START + cell * STEP;
    const shown = open && block !== null && edge !== null && block.edges[edge] !== undefined;

    const cells = useMemo(() => shown ? edgeStrip(block, edge, ymd, forecast) : [], [shown, block, edge, ymd, forecast]);

    const slope = shown && snow !== 'wait' ? snow : null;
    const snowDay = useSnowHours(slope?.place ?? null);

    let body = null;
    let title = t('layer.sun');
    if (shown) {
        const name = block.edges[edge].name;
        const hour = hourAt(forecast, ymd, minutes);
        const at = localToDate(block.info.tz, ymd, minutes).getTime();
        const point = pointAt(snowDay ?? null, at);
        const waits = snow === 'wait' || snowDay === undefined;
        // In this hour the slope's own tile, with what skiers say; nobody can confirm another one.
        const current = slope?.slope && hourOf(at) === hourOf(Date.now()) ? slope.place : null;
        const lines = hints({
            cells, aspect: edgeAspect(block, edge), tempC: hour?.temp ?? null,
            snow24: snowLast24h(forecast, ymd, minutes),
            slot: cell, forecast: forecast !== null, model: waits || point !== null,
        });
        title = name?.trim() || t('sun.card.unnamed');
        const day = dayOptions(resortToday(model), lang).find(d => d.ymd === ymd)?.label ?? ymd;
        body = <div data-testid="sun-card" className="flex flex-col gap-2.5">
            <div className="text-caption font-semibold text-ink-2 uppercase tracking-[.04em]">
                {format(t('sun.card.strip'), {day})}
            </div>
            <div className="relative">
                <div data-testid="sun-strip" className="flex h-[22px] rounded-[2px] overflow-hidden">
                    {cells.slice(0, CELLS).map((c, i) => <div key={i} style={{flex: 1, background: SUN_COLORS[c]}}/>)}
                </div>
                <Marker slot={model.slot}/>
            </div>
            <div className="relative h-4 text-caption text-ink-2 -mt-1" aria-hidden="true">
                {TICKS.map((h, i) => (
                    <span key={h} data-tick={h} className="absolute top-0"
                          style={{left: `${(h * 60 - DAY_START) / (DAY_END - DAY_START) * 100}%`,
                                  transform: i === 0 ? undefined : i === TICKS.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)'}}>{h}</span>
                ))}
            </div>
            <Fold open={waits || point !== null}>{point === null ? <SnowBones/>
                : current ? <SnowTile place={current} onOwnWeather={onOwnWeather}/> : <SnowEstimate point={point} onOwnWeather={onOwnWeather}/>}</Fold>
            {lines.length > 0 && <ul className="m-0 pl-[18px] list-disc flex flex-col gap-1 text-subhead text-ink">
                {lines.map(m => <li key={m.key}>{format(t(m.key), m.params ?? {})}</li>)}
            </ul>}
            <p className="m-0 text-caption text-ink-2">
                {t(!resort?.trees ? (model.forecast ? 'sun.card.estimateTerrain' : 'sun.card.estimateBare')
                    : (model.forecast ? 'sun.card.estimate' : 'sun.card.estimateTrees'))}
            </p>
        </div>;
    }

    return <BottomSheet open={shown} onClose={onClose} title={title} lift={lift}>{body}</BottomSheet>;
}
