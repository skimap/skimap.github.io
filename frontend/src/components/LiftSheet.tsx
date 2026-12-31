import type {ReactNode} from 'react'
import {format, useLang} from '../i18n'
import type {SheetBox} from '../map/keepInView'
import type {Lift} from '../map/lifts'
import {ID_LENGTH, liftFacts, stateOf} from '../status/status'
import BottomSheet from './BottomSheet'
import {type CardStatus, LIFT, StatusNote} from './ResortStatus'
import {cardFooter, type RoutePlaceActions} from './RouteHereButton'
import {useBackClose} from './useBackClose'

/** What is reported about a lift. `waiting`: the reports of its area are on their way. `faint`: the beginnings of the ids
 *  of the lines that the map draws faint now. */
export interface LiftStatus extends CardStatus { waiting: boolean; faint: readonly string[] }

/** A tapped lift: whether it is open, and why the map draws it faint. */
export default function LiftSheet({home, lift, onClose, onRouteHere, place, onBox, status}: {
    lift: Lift | null; onClose: () => void;
    /** When to leave from there for home. */
    home?: ReactNode;
    /** Absent on a map without routes. */
    onRouteHere?: () => void;
    /** While a route is planned. */
    place?: RoutePlaceActions;
    onBox?: (box: SheetBox | null) => void;
    /** Absent where nobody can be asked what is open. */
    status?: LiftStatus;
}) {
    const {t} = useLang();
    useBackClose(lift !== null, onClose);
    const {kind, hours} = lift && status ? liftFacts(lift.id, status.all, status.now) : {kind: '', hours: null};
    const known = lift && status && stateOf([lift.id], status.all, status.now);
    return (
        <BottomSheet open={lift !== null} onClose={onClose} onBox={onBox} title={lift?.name ?? ''} footer={cardFooter(lift !== null, onRouteHere, place)}>
            {lift && <div className="flex flex-col gap-1" data-testid="lift-sheet">
                <p className="m-0 text-body text-ink">{t(LIFT[kind] ?? 'route.lift')}</p>
                {status && known && <StatusNote lines={[lift.id]} status={status.all} now={status.now} own={status.own}/>}
                {status?.faint.includes(lift.id.slice(0, ID_LENGTH)) && <p className="m-0 text-subhead text-ink-2">{t('lift.faint')}</p>}
                {status && !known && !status.waiting && <p className="m-0 text-subhead text-ink-2">{t('lift.noReport')}</p>}
                {hours && <p className="m-0 text-subhead text-ink-2 tabular-nums">{format(t('lift.today'), {hours})}</p>}
                {home}
            </div>}
        </BottomSheet>
    );
}
