import type {ReactNode} from 'react'
import {countKey, format, useLang, type StringKey} from '../i18n'
import {knownRuns, type Resort} from '../resort/resorts'
import {IconButton} from '../ui/Button'
import {ChevronIcon, CloseIcon} from '../ui/icons'

export type Toast = {key: StringKey; vars?: Record<string, string | number>};

export type StatusItem =
    | {kind: 'meet'} | {kind: 'invite'} | {kind: 'group'} | {kind: 'day'} | {kind: 'resort'} | {kind: 'offline'} | {kind: 'welcome'} | {kind: 'toast'; key: StringKey; vars?: Record<string, string | number>};

/** The one thing the status line says: a toast first, then a meeting point, a waiting invite, the group, a shown day,
 * the ski area that was picked, offline, and last the sentence that greets a newcomer. */
export function pickStatus(s: {toast: Toast | null; meet: boolean; invite: boolean; group: boolean; day?: boolean; resort?: boolean; offline: boolean; unsaved?: boolean; welcome?: boolean}): StatusItem | null {
    if (s.toast) return {kind: 'toast', ...s.toast};
    if (s.meet) return {kind: 'meet'};
    if (s.invite) return {kind: 'invite'};
    if (s.group) return {kind: 'group'};
    if (s.day) return {kind: 'day'};
    if (s.offline && s.unsaved) return {kind: 'offline'}; // the map is empty here: that comes before the area's name
    if (s.resort) return {kind: 'resort'};
    if (s.offline) return {kind: 'offline'};
    if (s.welcome) return {kind: 'welcome'};
    return null;
}

/** One strip in the top area's column, left of the map controls. It never runs under them: on phones it stops
 * 56 px short of the right edge. The caller passes the body that matches `item`. */
export default function StatusLine({item, children}: {item: StatusItem | null; children?: ReactNode}) {
    if (!item) return null;
    return (
        <div data-testid="status-line" data-kind={item.kind}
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

/** The body for the ski area that was picked in the search: a tap opens its page. */
export function ResortChip({resort, onClick}: {resort: Resort; onClick: () => void}) {
    const {t} = useLang();
    const n = knownRuns(resort);
    return (
        <button type="button" onClick={onClick} data-testid="resort-chip"
                className={`${BODY} active:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text`}>
            <span className="min-w-0 line-clamp-2 break-words">{format(t(countKey(n, 'resort.chipOne', 'resort.chip')), {name: resort.name, n})}</span>
            <span className="shrink-0 text-ink-3 flex items-center"><ChevronIcon size={18}/></span>
        </button>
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

/** The body that greets a newcomer. The sentence is never cut: with large text it takes more lines. */
export function WelcomeLine({text, onClose}: {text: string; onClose: () => void}) {
    const {t} = useLang();
    return (
        <div data-testid="welcome" className="w-full px-3 text-subhead text-ink">
            {/* The text runs on under the button, so the Hungarian sentence stays at three lines on a 375 px phone. */}
            <span className="float-right -mr-3"><IconButton variant="map" label={t('sheet.close')} onClick={onClose}><CloseIcon size={18}/></IconButton></span>
            <p className="m-0 py-2.5 break-words">{text}</p>
        </div>
    );
}
