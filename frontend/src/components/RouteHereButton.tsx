import type {ReactNode} from 'react'
import {useLang} from '../i18n'
import {Button} from '../ui/Button'
import {NoEntryIcon, PlusIcon} from '../ui/icons'

/** What a card offers while a route is planned: its place as a stop of that route, or as one to keep away from. */
export interface RoutePlaceActions {onStop: () => void; /** absent for a place that is no slope or lift */ onAvoid?: () => void}

/** The place of a card for the route that is planned: side by side, under "Route here". */
export function RoutePlaceButtons({place}: {place?: RoutePlaceActions}) {
    const {t} = useLang();
    if (!place) return null;
    const look = 'flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 !px-2';
    return (
        <div className="flex gap-2" data-testid="route-place">
            <Button variant="secondary" className={look} onClick={place.onStop}><PlusIcon size={18}/>{t('route.stopHere')}</Button>
            {place.onAvoid && <Button variant="secondary" className={look} onClick={place.onAvoid}><NoEntryIcon size={18}/>{t('route.avoidThis')}</Button>}
        </div>
    );
}

/** The main button of a slope card: plan the way to the tapped point. Nothing without a way to route. */
export default function RouteHereButton({onRouteHere, place}: {onRouteHere?: () => void; place?: RoutePlaceActions}) {
    const {t} = useLang();
    if (!onRouteHere) return null;
    const here = <Button full onClick={onRouteHere}>{t('pin.routeHere')}</Button>;
    return place ? <div className="flex flex-col gap-2">{here}<RoutePlaceButtons place={place}/></div> : here;
}

/** A slope card's footer: the buttons once the card has its numbers, and no footer at all without a way to route. */
export function cardFooter(ready: boolean, onRouteHere?: () => void, place?: RoutePlaceActions): ReactNode {
    return ready && onRouteHere ? <RouteHereButton onRouteHere={onRouteHere} place={place}/> : undefined;
}
