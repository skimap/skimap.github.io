import type {ReactNode} from 'react'
import {format, StringKey, useLang} from '../i18n'
import {pisteColor} from '../legend'
import {formatLength} from '../map/descents'
import {diffGroup, Estimate} from '../map/estimate'
import type {SheetBox} from '../map/keepInView'
import {runTitle} from '../map/runTitle'
import {StatTile} from '../ui/StatTile'
import BottomSheet from './BottomSheet'
import {cardFooter, type RoutePlaceActions} from './RouteHereButton'
import {type CardStatus, StatusNote} from './ResortStatus'
import SnowTile from './SnowTile'
import {useBackClose} from './useBackClose'

export function estimateTitle(e: Estimate, t: (k: StringKey) => string): string {
    return e.name ? runTitle(e.name, t) : t('est.unnamed');
}

/** The numbers of one European run, estimated from the terrain model: always marked ≈, never shown as measured. */
export function EstimateBody({e}: { e: Estimate }) {
    const {t, lang} = useLang();
    const group = diffGroup(e.diff);
    return <>
        <div className="grid grid-cols-2 gap-2.5">
            <StatTile label={t('seg.avg')} value={`≈${Math.round(e.avg)}%`} swatch={pisteColor(e.avg)}/>
            <StatTile label={t('seg.max')} value={`≈${Math.round(e.max)}%`} swatch={pisteColor(e.max)}/>
            <StatTile label={t('est.len')} value={formatLength(e.len, lang)}/>
            <StatTile label={t('est.drop')} value={`≈${Math.round(e.drop)} m`}/>
        </div>
        {group && <p className="m-0 text-subhead text-ink-2">{format(t('est.marked'), {diff: t(group)})}</p>}
        <p className="m-0 text-footnote text-ink-2">{t(e.recorded ? 'est.noteRecorded' : 'est.note')}</p>
    </>;
}

/** A tapped European run without tracks: its terrain-model estimate. */
export default function EstimateSheet({home, estimate, onClose, onRouteHere, place, onBox, status, snow, onOwnWeather}: {
    /** When to leave from there for home. */
    home?: ReactNode;
    estimate: Estimate | null; onClose: () => void;
    /** Plans the way to the tapped point; absent on a map without routes. */
    onRouteHere?: () => void;
    /** While a route is planned. */
    place?: RoutePlaceActions;
    onBox?: (box: SheetBox | null) => void;
    /** What is open (status/useStatus.ts). */
    status?: CardStatus;
    /** The tapped point, given only while the day server is on: what the snow is like there. */
    snow?: { at: [number, number] | null };
    /** The check of our own weather server was tapped. */
    onOwnWeather?: () => void;
}) {
    const {t} = useLang();
    useBackClose(estimate !== null, onClose);
    return (
        <BottomSheet open={estimate !== null} onClose={onClose} onBox={onBox} title={estimate ? estimateTitle(estimate, t) : ''}
                     footer={cardFooter(estimate !== null, onRouteHere, place)}>
            <div className="flex flex-col gap-3" data-testid="estimate-sheet">
                {estimate && status && <StatusNote lines={[estimate.id]} status={status.all} now={status.now} own={status.own}/>}
                {home}
                {estimate?.id && snow?.at && <SnowTile key={estimate.id} place={{at: snow.at, run: estimate.id, aspect: null, slope: Math.abs(estimate.avg)}} onOwnWeather={onOwnWeather}/>}
                {estimate && <EstimateBody e={estimate}/>}
            </div>
        </BottomSheet>
    );
}
