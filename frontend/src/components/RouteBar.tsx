import {CloseIcon} from '../ui/icons'
import {useLang} from '../i18n'
import type {RouteOk} from '../route/follow'
import {routeBarSummary} from './RouteSheet'
import {useBarHeight} from './useBarHeight'

interface RouteBarProps {
    route: RouteOk;
    onOpen: () => void;
    onClear: () => void;
    /** Pixels at the bottom the bar covers (0 when it goes). */
    onHeight: (px: number) => void;
    /** CSS bottom when the bar must clear the sun panel; unset keeps its own place. */
    bottom?: string;
}

/** The planned route after its sheet is closed: one line with the summary, Open and Clear. */
export default function RouteBar({route, onOpen, onClear, onHeight, bottom}: RouteBarProps) {
    const {t} = useLang();
    const box = useBarHeight(true, onHeight);
    const ring = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-on-live';
    const button = `shrink-0 min-h-[44px] rounded-full bg-[color-mix(in_srgb,var(--on-live)_15%,transparent)] border-none text-on-live text-body font-semibold cursor-pointer active:bg-[color-mix(in_srgb,var(--on-live)_30%,transparent)] ${ring}`;
    const summary = routeBarSummary(route, t);
    return (
        <div ref={box} data-testid="route-bar" className="absolute z-[1050] left-2 right-2 bottom-[calc(8px+env(safe-area-inset-bottom))] sm:left-auto sm:right-2 sm:bottom-8 sm:w-[380px]" style={bottom ? {bottom} : undefined}>
            <div className="flex items-center gap-2 rounded-sheet bg-live text-on-live shadow-control pl-4 pr-1 py-1">
                <span className="flex-1 min-w-0 truncate text-body font-bold" title={summary}>{summary}</span>
                <button type="button" data-testid="route-bar-open" onClick={onOpen} className={`${button} px-3`}>{t('route.bar.open')}</button>
                <button type="button" data-testid="route-bar-clear" onClick={onClear} aria-label={t('route.bar.clear')} title={t('route.bar.clear')}
                        className={`${button} min-w-[44px] grid place-items-center`}><CloseIcon size={20}/></button>
            </div>
        </div>
    );
}
