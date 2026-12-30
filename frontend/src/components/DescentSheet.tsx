import type {ReactNode} from 'react'
import {useEffect, useState} from 'react'
import {trackOf} from '../day/reportState'
import {useLang} from '../i18n'
import {pisteColor} from '../legend'
import {DescentStats, formatDate, formatLength, loadDescentStats} from '../map/descents'
import type {SheetBox} from '../map/keepInView'
import {Button} from '../ui/Button'
import {StatTile} from '../ui/StatTile'
import BottomSheet from './BottomSheet'
import {cardFooter, type RoutePlaceActions} from './RouteHereButton'
import {useBackClose} from './useBackClose'

interface DescentSheetProps {
    /** When to leave from there for home. */
    home?: ReactNode;
    /** URL of descents.json */
    statsUrl: string;
    id: number | null;
    onClose: () => void;
    /** Given only while the day server is on: opens the report sheet for this descent's whole track. */
    onReport?: (target: string) => void;
    /** Plans the way to the tapped point; absent on a map without routes. */
    onRouteHere?: () => void;
    /** While a route is planned. */
    place?: RoutePlaceActions;
    onBox?: (box: SheetBox | null) => void;
}

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; stats: DescentStats };

/** The four numbers of one descent. */
export function DescentBody({stats, onReport}: { stats: DescentStats; onReport?: (target: string) => void }) {
    const {t, lang} = useLang();
    // A report names the whole track the descent came from, archive or visitor's day.
    const target = onReport ? trackOf(stats.file) : null;
    return (<>
        <div className="grid grid-cols-2 gap-2.5">
            <StatTile label={t('sheet.avg')} value={`${Math.round(stats.avg)}%`} swatch={pisteColor(stats.avg)}/>
            <StatTile label={t('sheet.max')} value={`${Math.round(stats.max)}%`} swatch={pisteColor(stats.max)}/>
            <StatTile label={t('sheet.length')} value={formatLength(stats.len, lang)}/>
            <StatTile label={t('sheet.drop')} value={`${Math.round(stats.drop)} m`}/>
        </div>
        {target !== null && <Button variant="plain" full onClick={() => onReport!(target)}>{t('report.track')}</Button>}
    </>);
}

/** Numbers for one tapped descent. Project 2's segment sheet replaces it. */
export default function DescentSheet({home, statsUrl, id, onClose, onReport, onRouteHere, place, onBox}: DescentSheetProps) {
    const {lang, t} = useLang();
    const [state, setState] = useState<State>({status: 'loading'});
    useBackClose(id !== null, onClose);
    useEffect(() => {
        if (id === null) return;
        let live = true;
        setState({status: 'loading'});
        loadDescentStats(statsUrl)
            .then(all => {
                const stats = all.get(id);
                if (live) setState(stats ? {status: 'ready', stats} : {status: 'error'});
            })
            .catch(() => { if (live) setState({status: 'error'}); });
        return () => { live = false; };
    }, [statsUrl, id]);

    const date = state.status === 'ready' ? formatDate(state.stats.date, lang) : null;
    return (
        <BottomSheet open={id !== null} onClose={onClose} onBox={onBox} title={t('sheet.title')} subtitle={date}
                     footer={cardFooter(state.status === 'ready', onRouteHere, place)}>
            <div className="flex flex-col gap-3" data-testid="descent-sheet">
                {state.status === 'loading' && <p role="status" className="m-0 text-subhead text-ink-2">{t('sheet.loading')}</p>}
                {state.status === 'error' && <p role="alert" className="m-0 text-subhead text-danger">{t('sheet.error')}</p>}
                {home}
                {state.status === 'ready' && <DescentBody stats={state.stats} onReport={onReport}/>}
            </div>
        </BottomSheet>
    );
}
