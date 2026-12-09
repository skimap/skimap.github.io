import type {Lang} from '../i18n'
import {STRINGS, StringKey, useLang} from '../i18n'
import type {LatLon, Mode} from '../route/graph'
import type {SharedLink} from '../route/share'
import BottomSheet from './BottomSheet'
import {useBackClose} from './useBackClose'

const BUTTON = 'min-h-11 px-4 rounded-xl border-none text-[15px] font-semibold cursor-pointer bg-[#1d73d8] text-white';
const QUIET = 'min-h-11 px-4 rounded-xl border-none text-[15px] font-semibold cursor-pointer bg-[#eef1f6] text-[#141a26]';
const FIELD = 'min-h-11 px-3 rounded-xl border border-[#c9cfda] bg-white text-[16px] min-w-0';
export const MAX_LABEL = 60;

/** What a shared link asks the app to open at start. */
export interface InitialOpen {
    pin?: {at: LatLon; label: string | null; time: string | null};
    route?: {from: LatLon; to: LatLon; mode: Mode; noLifts: boolean};
}

export function initialFromLink(link: SharedLink | null): InitialOpen {
    if (!link) return {};
    if (link.kind === 'pin') return {pin: {at: link.at, label: link.label, time: link.time}};
    return {route: {from: link.from, to: link.to, mode: link.mode, noLifts: link.noLifts}};
}

export interface PinBodyProps {
    lang: Lang;
    /** A pin the person dropped (label and time can be typed) as opposed to one a friend shared. */
    editable: boolean;
    label: string | null;
    time: string | null;
    onLabel: (v: string) => void;
    onTime: (v: string) => void;
    onRouteFromMe: () => void;
    onShare: () => void;
    /** Set this pin as the group's meeting point. Absent when there is no group to tell. */
    onMeetHere?: () => void;
    onClose: () => void;
}

/** The contents of the pin card. Labels are always text nodes, never HTML. */
export function PinBody(p: PinBodyProps) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    return (
        <>
            {p.editable ? (
                <div className="flex flex-col gap-2 mt-3">
                    <label className="flex items-center gap-2 text-[15px]">
                        <span className="w-16 shrink-0 text-[13px] font-semibold uppercase tracking-wide text-[#4a5263]">{t('pin.label')}</span>
                        <input type="text" maxLength={MAX_LABEL} value={p.label ?? ''} onChange={e => p.onLabel(e.target.value)}
                               className={FIELD + ' flex-1'}/>
                    </label>
                    <label className="flex items-center gap-2 text-[15px]">
                        <span className="w-16 shrink-0 text-[13px] font-semibold uppercase tracking-wide text-[#4a5263]">{t('pin.time')}</span>
                        <input type="time" value={p.time ?? ''} onChange={e => p.onTime(e.target.value)} className={FIELD}/>
                    </label>
                </div>
            ) : (
                <div className="mt-2">
                    {p.label && <p className="m-0 text-[17px] font-bold break-words">{p.label}</p>}
                    {p.time && <p className="m-0 text-[15px] text-[#4a5263] tabular-nums">{p.time}</p>}
                </div>
            )}
            <div className="flex flex-wrap gap-2 mt-3">
                {p.editable && <button type="button" className={BUTTON} onClick={p.onShare}>{t('pin.share')}</button>}
                <button type="button" className={p.editable ? QUIET : BUTTON} onClick={p.onRouteFromMe}>{t('pin.routeFromMe')}</button>
                {p.onMeetHere && <button type="button" className={QUIET} onClick={p.onMeetHere}>{t('meet.here')}</button>}
                {!p.editable && <button type="button" className={QUIET} onClick={p.onClose}>{t('pin.close')}</button>}
            </div>
        </>
    );
}

interface PinCardProps extends Omit<PinBodyProps, 'lang'> {
    open: boolean;
}

export default function PinCard({open, ...body}: PinCardProps) {
    const {t, lang} = useLang();
    useBackClose(open, body.onClose);
    return (
        <BottomSheet open={open} onClose={body.onClose} label={t('pin.title')}>
            <h2 className="text-xl font-bold m-0 pr-12">{t('pin.title')}</h2>
            <PinBody lang={lang} {...body}/>
        </BottomSheet>
    );
}
