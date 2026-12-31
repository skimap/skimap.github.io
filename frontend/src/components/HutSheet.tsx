import type {ReactNode} from 'react'
import {format, useLang} from '../i18n'
import {hoursText} from '../map/hours'
import {HUT_LABEL, type Hut} from '../map/huts'
import type {SheetBox} from '../map/keepInView'
import {Button} from '../ui/Button'
import BottomSheet from './BottomSheet'
import {RoutePlaceButtons, type RoutePlaceActions} from './RouteHereButton'
import {useBackClose} from './useBackClose'

const LINK = 'min-h-[44px] flex items-center text-body text-accent-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text'

/** A tapped hut, bar or toilet: what it is, when it opens where that is known, and the way there. */
export default function HutSheet({home, hut, onClose, onRouteHere, place, onMeetHere, onBox}: {
    hut: Hut | null; onClose: () => void;
    /** When to leave from there for home. */
    home?: ReactNode;
    /** Absent on a map without routes. */
    onRouteHere?: () => void;
    /** While a route is planned. */
    place?: RoutePlaceActions;
    /** Sets the place as the group's meeting point; absent when there is no group to tell. */
    onMeetHere?: () => void;
    onBox?: (box: SheetBox | null) => void;
}) {
    const {t, lang} = useLang();
    useBackClose(hut !== null, onClose);
    const hours = hut?.h ? hoursText(hut.h, lang) : null;
    const label = hut ? t(HUT_LABEL[hut.kind]) : '';
    return (
        <BottomSheet open={hut !== null} onClose={onClose} onBox={onBox} title={hut?.name ?? label}
                     footer={hut && (onRouteHere || onMeetHere) ? (
                         <div className="flex flex-col gap-2">
                             {onRouteHere && <Button full onClick={onRouteHere}>{t('pin.routeHere')}</Button>}
                             <RoutePlaceButtons place={place}/>
                             {onMeetHere && <Button variant="secondary" full onClick={onMeetHere}>{t('meet.here')}</Button>}
                         </div>) : undefined}>
            {hut && <div className="flex flex-col gap-1" data-testid="hut-sheet">
                {hut.name && <p className="m-0 text-body text-ink">{label}</p>}
                {hours && <div data-testid="hut-hours">
                    <p className="m-0 text-footnote text-ink-2">{t('hut.hours')}</p>
                    {hours.map(line => <p key={line} className="m-0 text-callout font-semibold text-ink tabular-nums">{line}</p>)}
                </div>}
                <p className="m-0 text-subhead text-ink-2">{t(hours ? 'hut.hoursNote' : 'hut.note')}</p>
                {home}
                {(hut.w || hut.p) && <div className="flex flex-wrap gap-x-6">
                    {hut.w && <a href={hut.w} target="_blank" rel="noopener" className={LINK}>{t('hut.site')}</a>}
                    {hut.p && <a href={`tel:${hut.p.replace(/[^+\d]/g, '')}`} className={LINK}>{format(t('hut.call'), {phone: hut.p})}</a>}
                </div>}
            </div>}
        </BottomSheet>
    );
}
