import type {ReactNode} from 'react'
import {Rolling} from '../ui/Rolling'
import {CloseIcon} from '../ui/icons'
import {useLang} from '../i18n'
import type {RouteOk} from '../route/follow'
import {routeBarSummary} from './RouteSheet'
import {useBarHeight} from './useBarHeight'
import {useBarMotion} from './useBarMotion'

interface RouteBarProps {
    route: RouteOk;
    onOpen: () => void;
    onClear: () => void;
    /** Pixels at the bottom the bar covers (0 when it goes). */
    onHeight: (px: number) => void;
    /** CSS bottom when the bar must clear the sun panel; unset keeps its own place. */
    bottom?: string;
    /** Stands over the bar and counts in its height. */
    above?: ReactNode;
}

const RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-on-live';
const BUTTON = `press shrink-0 min-h-[44px] rounded-full bg-[color-mix(in_srgb,var(--on-live)_15%,transparent)] border-none text-on-live text-body font-semibold cursor-pointer active:bg-[color-mix(in_srgb,var(--on-live)_30%,transparent)] ${RING}`;
const FACE = 'flex items-center gap-2 rounded-sheet bg-live text-on-live pl-4 pr-1 py-1';
/** Its height in px, for the sheet that turns into it before it is there: a button and the padding. */
export const ROUTE_BAR_PX = 52;

/** What the bar looks like, on the sheet that turns into it. */
export function RouteBarFace({route}: Pick<RouteBarProps, 'route'>) {
    const {t} = useLang();
    return (
        <div className={FACE}>
            <span className="flex-1 min-w-0 truncate text-body font-bold">{routeBarSummary(route, t)}</span>
            <span className={`${BUTTON} px-3 grid place-items-center`}>{t('route.bar.open')}</span>
            <span className={`${BUTTON} min-w-[44px] grid place-items-center`}><CloseIcon size={20}/></span>
        </div>
    );
}

/** The planned route after its sheet is closed: one line with the summary, Open and Clear. */
export default function RouteBar({route, onOpen, onClear, onHeight, bottom, above}: RouteBarProps) {
    const {t} = useLang();
    const box = useBarHeight(true, onHeight);
    useBarMotion(box, true, onOpen);
    const summary = routeBarSummary(route, t);
    return (
        <div ref={box} data-testid="route-bar" className="absolute z-[1050] left-2 right-2 bottom-[calc(8px+env(safe-area-inset-bottom))] sm:left-auto sm:right-2 sm:bottom-8 sm:w-[380px]" style={bottom ? {bottom} : undefined}>
            {above && <div className="mb-2">{above}</div>}
            <div className={`${FACE} shadow-control`}>
                <span className="flex-1 min-w-0 truncate text-body font-bold" title={summary}><Rolling text={summary}/></span>
                <button type="button" data-testid="route-bar-open" onClick={onOpen} className={`${BUTTON} px-3`}>{t('route.bar.open')}</button>
                <button type="button" data-testid="route-bar-clear" onClick={onClear} aria-label={t('route.bar.clear')} title={t('route.bar.clear')}
                        className={`${BUTTON} min-w-[44px] grid place-items-center`}><CloseIcon size={20}/></button>
            </div>
        </div>
    );
}
