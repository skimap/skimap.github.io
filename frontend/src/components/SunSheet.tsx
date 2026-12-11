import {format, useLang, type Lang} from '../i18n'
import {SUN_COLORS} from '../legend'
import {CELLS, DAY_END, DAY_START, STEP} from '../sun/clock'
import {hourAt, snowLast24h} from '../sun/forecast'
import {hints} from '../sun/hints'
import {edgeAspect, edgeStrip} from '../sun/strip'
import BottomSheet from './BottomSheet'
import {dayOptions, resortToday} from './SunPanel'
import type {SunModel} from './useSun'
import {useBackClose} from './useBackClose'

interface SunSheetProps {
    model: SunModel;
    open: boolean;
    onClose: () => void;
    lang: Lang;
    /** Height of the time panel the card lies on. */
    lift?: number;
}

const TICKS = [8, 10, 12, 14, 16, 17];

/** The day of one tapped run: its light from 8:00 to 17:00, and what the snow probably does. */
export default function SunSheet({model, open, onClose, lang, lift}: SunSheetProps) {
    const {t} = useLang();
    useBackClose(open, onClose);
    const {block, edge, resort} = model;
    const shown = open && block !== null && edge !== null && block.edges[edge] !== undefined;

    let body = null;
    let title = t('layer.sun');
    if (shown) {
        const name = block.edges[edge].name;
        const cells = edgeStrip(block, edge, model.ymd, model.forecast);
        const hour = hourAt(model.forecast, model.ymd, model.minutes);
        const lines = hints({
            cells, aspect: edgeAspect(block, edge), tempC: hour?.temp ?? null,
            snow24: snowLast24h(model.forecast, model.ymd, model.minutes),
            slot: Math.floor((model.minutes - DAY_START) / STEP), forecast: model.forecast !== null,
        });
        title = name?.trim() || t('sun.card.unnamed');
        const day = dayOptions(resortToday(model), lang).find(d => d.ymd === model.ymd)?.label ?? model.ymd;
        const left = (model.minutes - DAY_START) / (DAY_END - DAY_START) * 100;
        body = <div data-testid="sun-card" className="flex flex-col gap-2.5">
            <div className="text-caption font-semibold text-ink-2 uppercase tracking-[.04em]">
                {format(t('sun.card.strip'), {day})}
            </div>
            <div className="relative">
                <div data-testid="sun-strip" className="flex h-[22px] rounded-[2px] overflow-hidden">
                    {cells.slice(0, CELLS).map((c, i) => <div key={i} style={{flex: 1, background: SUN_COLORS[c]}}/>)}
                </div>
                <div data-testid="sun-marker" aria-hidden="true"
                     className="absolute -top-1 w-[3px] h-[30px] -ml-px rounded-[2px] bg-ink shadow-[0_0_0_1px_var(--surface)]" style={{left: `${left}%`}}/>
            </div>
            <div className="relative h-4 text-caption text-ink-2 -mt-1" aria-hidden="true">
                {TICKS.map((h, i) => (
                    <span key={h} data-tick={h} className="absolute top-0"
                          style={{left: `${(h * 60 - DAY_START) / (DAY_END - DAY_START) * 100}%`,
                                  transform: i === 0 ? undefined : i === TICKS.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)'}}>{h}</span>
                ))}
            </div>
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
