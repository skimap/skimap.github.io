import {useRef, type ReactNode} from 'react'
import {countKey, format, useLang, type StringKey} from '../i18n'
import {placeName} from '../resort/places'
import {knownRuns, type Resort} from '../resort/resorts'
import {shortName} from '../map/resortNames'
import {ChevronIcon, CloseIcon} from '../ui/icons'
import {useLine} from './lineMotion'

export type Toast = {key: StringKey; vars?: Record<string, string | number>};

export type StatusItem =
    | {kind: 'meet'} | {kind: 'invite'} | {kind: 'update'} | {kind: 'group'} | {kind: 'day'} | {kind: 'resort'} | {kind: 'offline'} | {kind: 'toast'; key: StringKey; vars?: Record<string, string | number>};

/** The one thing the status line says: a toast first, then a meeting point, a waiting invite, a new version, the group, a shown day,
 * the ski area that was asked for, offline, and last (`zoomed`) an area that only the zoom brought up. */
export function pickStatus(s: {toast: Toast | null; meet: boolean; invite: boolean; update?: boolean; group: boolean; day?: boolean; resort?: boolean; zoomed?: boolean; offline: boolean; unsaved?: boolean}): StatusItem | null {
    if (s.toast) return {kind: 'toast', ...s.toast};
    if (s.meet) return {kind: 'meet'};
    if (s.invite) return {kind: 'invite'};
    if (s.update) return {kind: 'update'};
    if (s.group) return {kind: 'group'};
    if (s.day) return {kind: 'day'};
    if (s.offline && s.unsaved) return {kind: 'offline'}; // the map is empty here: that comes before the area's name
    if (s.resort) return {kind: 'resort'};
    if (s.offline) return {kind: 'offline'};
    if (s.zoomed) return {kind: 'resort'};
    return null;
}

/** One strip in the top area's column, left of the map controls. It never runs under them: on phones it stops
 * 56 px short of the right edge. The caller passes the body that matches `item`. */
export default function StatusLine({item, children}: {item: StatusItem | null; children?: ReactNode}) {
    if (!item) return null;
    return <Line key={item.kind === 'toast' ? JSON.stringify(item) : item.kind} kind={item.kind}>{children}</Line>;
}

function Line({kind, children}: {kind: StatusItem['kind']; children?: ReactNode}) {
    const line = useRef<HTMLDivElement>(null);
    useLine(line, kind === 'toast');
    return (
        <div ref={line} data-testid="status-line" data-kind={kind}
             className="pointer-events-auto glass rounded-btn shadow-control min-h-[44px] min-w-0 max-w-[calc(100%-56px)] sm:max-w-[420px] flex items-center overflow-hidden">
            {children}
        </div>
    );
}

const BODY = 'w-full min-h-[44px] px-3 flex items-center gap-2 text-left text-subhead font-semibold text-ink';

/** The body for a waiting invite: a tap opens the join card. */
export function InviteChip({label, onClick}: {label: string; onClick: () => void}) {
    return (
        <button type="button" onClick={onClick} data-testid="invite-chip"
                className={`${BODY} active:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text`}>
            <span aria-hidden="true" className="shrink-0 w-2 h-2 rounded-full bg-accent"/>
            <span className="min-w-0 line-clamp-2 break-words">{label}</span>
        </button>
    );
}

/** The body for a new version of the app or the map: a tap loads it. */
export function UpdateChip({onClick}: {onClick: () => void}) {
    const {t} = useLang();
    return (
        <button type="button" onClick={onClick} data-testid="update-chip"
                className={`${BODY} active:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text`}>
            <span aria-hidden="true" className="shrink-0 w-2 h-2 rounded-full bg-accent"/>
            <span className="min-w-0 line-clamp-2 break-words">{t('app.newVersion')}</span>
            <span className="shrink-0 pl-1 text-accent-text">{t('app.update')}</span>
        </button>
    );
}

/** The body for the ski area that was picked or zoomed into: a tap opens its page, the X puts the line away. A long name is
 * cut short, so that the count under it always shows. */
export function ResortChip({resort, onClick, onClose}: {resort: Resort; onClick: () => void; onClose: () => void}) {
    const {t} = useLang();
    const n = knownRuns(resort);
    return (
        <div className="w-full min-w-0 flex items-stretch">
            <button type="button" onClick={onClick} data-testid="resort-chip"
                    className="flex-1 min-w-0 min-h-[44px] pl-3 pr-1 py-1 flex items-center gap-2 text-left text-ink active:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
                <span className="flex-1 min-w-0">
                    <span className="block truncate text-subhead font-semibold">{shortName(placeName(resort, t))}</span>
                    <span className="block text-footnote text-ink-2">{format(t(resort.estimated ? countKey(n, 'place.chipOne', 'place.chip') : countKey(n, 'resort.chipOne', 'resort.chip')), {n})}</span>
                </span>
                <span className="shrink-0 text-ink-3 flex items-center"><ChevronIcon size={18}/></span>
            </button>
            <button type="button" aria-label={t('sheet.close')} title={t('sheet.close')} onClick={onClose} data-testid="resort-chip-close"
                    className="shrink-0 w-11 min-h-[44px] flex items-center justify-center border-l border-separator text-ink-2 active:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
                <CloseIcon size={18}/>
            </button>
        </div>
    );
}

/** The body for a toast; a tap puts it away. Screen readers get the text from SpokenLine. */
export function ToastText({text, onClose}: {text: string; onClose?: () => void}) {
    return <button type="button" onClick={onClose} className={`${BODY} min-w-0`}><span className="min-w-0 line-clamp-3 break-words">{text}</span></button>;
}

/** Says messages to screen readers. It is always on the page: a region that comes with its text is often not read. */
export function SpokenLine({text}: {text: string}) {
    return <div role="status" data-live="" className="sr-only">{text}</div>;
}
