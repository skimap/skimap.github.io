import type {ReactNode} from 'react'
import {useLang} from '../i18n'
import {Button} from '../ui/Button'

/** The main button of a slope card: plan the way to the tapped point. Nothing without a way to route. */
export default function RouteHereButton({onRouteHere}: {onRouteHere?: () => void}) {
    const {t} = useLang();
    return onRouteHere ? <Button full onClick={onRouteHere}>{t('pin.routeHere')}</Button> : null;
}

/** A slope card's footer: the button once the card has its numbers, and no footer at all without it. */
export function cardFooter(ready: boolean, onRouteHere?: () => void): ReactNode {
    return ready && onRouteHere ? <RouteHereButton onRouteHere={onRouteHere}/> : undefined;
}
