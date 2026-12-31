import type {ReactNode} from 'react'
import type {Lang} from '../i18n'
import {STRINGS, StringKey, useLang} from '../i18n'
import type {LatLon, Mode} from '../route/graph'
import type {SheetBox} from '../map/keepInView'
import type {Avoided} from '../route/ways'
import type {SharedLink} from '../route/share'
import {Button} from '../ui/Button'
import {fieldClass} from '../ui/field'
import BottomSheet from './BottomSheet'
import {RoutePlaceButtons, type RoutePlaceActions} from './RouteHereButton'
import {useBackClose} from './useBackClose'

export const MAX_LABEL = 60;

/** What a shared link asks the app to open at start. */
export interface InitialOpen {
    pin?: {at: LatLon; label: string | null; time: string | null};
    route?: {from: LatLon; to: LatLon; mode: Mode; noLifts: boolean; sunny?: boolean; stops?: LatLon[]; pauses?: number[]; avoided?: Avoided[]};
}

export function initialFromLink(link: SharedLink | null): InitialOpen {
    if (!link) return {};
    if (link.kind === 'pin') return {pin: {at: link.at, label: link.label, time: link.time}};
    return {route: {from: link.from, to: link.to, mode: link.mode, noLifts: link.noLifts, ...(link.sunny ? {sunny: true} : {}),
        ...(link.stops ? {stops: link.stops} : {}), ...(link.pauses ? {pauses: link.pauses} : {}), ...(link.avoided ? {avoided: link.avoided} : {})}};
}

export interface PinBodyProps {
    lang: Lang;
    /** A pin the person dropped (label and time can be typed) as opposed to one a friend shared. */
    editable: boolean;
    label: string | null;
    time: string | null;
    onLabel: (v: string) => void;
    onTime: (v: string) => void;
    onRouteHere: () => void;
    /** While a route is planned. */
    place?: RoutePlaceActions;
    onShare: () => void;
    /** Set this pin as the group's meeting point. Absent when there is no group to tell. */
    onMeetHere?: () => void;
    onClose: () => void;
}

/** The contents of the pin card. Labels are always text nodes, never HTML. */
export function PinBody(p: PinBodyProps) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    return p.editable ? (
        <div className="flex flex-col gap-3 mt-3">
            <label className="flex flex-col gap-1">
                <span className="text-footnote font-semibold uppercase text-ink-2">{t('pin.label')}</span>
                <input type="text" maxLength={MAX_LABEL} value={p.label ?? ''} onChange={e => p.onLabel(e.target.value)} className={fieldClass}/>
            </label>
            <label className="flex flex-col gap-1">
                <span className="text-footnote font-semibold uppercase text-ink-2">{t('pin.time')}</span>
                <input type="time" value={p.time ?? ''} onChange={e => p.onTime(e.target.value)} className={fieldClass}/>
            </label>
        </div>
    ) : (
        <div className="mt-2">
            {p.label && <p className="m-0 text-headline font-bold break-words">{p.label}</p>}
            {p.time && <p className="m-0 text-body text-ink-2 tabular-nums">{p.time}</p>}
        </div>
    );
}

/** The pin card's actions, pinned at the bottom of the sheet. Closing is the sheet's own (header Cancel or X). */
export function PinActions(p: Omit<PinBodyProps, 'label' | 'time' | 'onLabel' | 'onTime' | 'onClose'>) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    return (
        <div className="flex flex-col gap-2">
            {p.editable && <Button full onClick={p.onShare}>{t('pin.share')}</Button>}
            <Button variant={p.editable ? 'secondary' : 'primary'} full onClick={p.onRouteHere}>{t('pin.routeHere')}</Button>
            <RoutePlaceButtons place={p.place}/>
            {p.onMeetHere && <Button variant="secondary" full onClick={p.onMeetHere}>{t('meet.here')}</Button>}
        </div>
    );
}

interface PinCardProps extends Omit<PinBodyProps, 'lang'> {
    /** When to leave from there for home. */
    home?: ReactNode;
    open: boolean;
    onBox?: (box: SheetBox | null) => void;
}

export default function PinCard({open, onBox, home, ...body}: PinCardProps) {
    const {t, lang} = useLang();
    useBackClose(open, body.onClose);
    return (
        <BottomSheet open={open} onBox={onBox} onClose={body.onClose} kind={body.editable ? 'task' : 'info'} title={t('pin.title')}
                     footer={<PinActions lang={lang} editable={body.editable} onRouteHere={body.onRouteHere} place={body.place} onShare={body.onShare} onMeetHere={body.onMeetHere}/>}>
            <PinBody lang={lang} {...body}/>
            {home && <div className="mt-2">{home}</div>}
        </BottomSheet>
    );
}
