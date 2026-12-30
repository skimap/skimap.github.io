import {useRef, type ReactNode, type RefObject} from 'react'
import {format, useLang} from '../i18n'
import {IconButton} from '../ui/Button'
import {GroupIcon, MoreIcon, UploadIcon} from '../ui/icons'
import AccountButton from './AccountButton'
import {useGlide} from './useGlide'

interface ToolbarProps {
    /** Left out when the site has no day server, no live group or no account. */
    onDay?: () => void;
    onGroup?: () => void;
    /** Set to the Friends button, where its popover is anchored. */
    groupRef?: RefObject<HTMLButtonElement>;
    onAccount?: () => void;
    onMore: () => void;
    /** The location control. */
    locate: ReactNode;
    /** Hangs just under the location button. */
    compass?: ReactNode;
    /** Under them: when to leave for home. */
    home?: ReactNode;
    signedIn: boolean;
    initial: string | null;
    /** Set while sharing: the green dot and how many friends are on the map. */
    sharing: {count: number} | null;
    /** Push the toolbar left by this many px (a right-hand panel is there). */
    offset?: number;
    /** Icons only, whatever the width (a right-hand panel leaves little room). */
    compact?: boolean;
    /** The search is not there: the toolbar may take the room it would have kept for it. */
    searchHidden?: boolean;
}

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text';

/** From 640 px: the row at the top right. Below 1024 px its buttons are icons only, so it fits beside the search. */
export default function Toolbar({onDay, onGroup, onAccount, onMore, locate, compass, home, signedIn, initial, sharing, offset = 0, groupRef, compact = false, searchHidden = false}: ToolbarProps) {
    const {t} = useLang();
    const label = (text: string, icon: ReactNode, onClick: () => void, testId: string, extra?: ReactNode, aria = text, ref?: RefObject<HTMLButtonElement>) => (
        <button type="button" aria-label={aria} title={aria} data-testid={testId} onClick={onClick} ref={ref} data-popover-anchor={ref ? '' : undefined}
                className={`press relative h-9 min-w-9 shrink-0 px-2 rounded-btn flex items-center justify-center gap-2 text-subhead font-semibold text-ink active:bg-surface-2 ${FOCUS}`}>
            {icon}
            <span className={`hidden ${compact ? '' : 'lg:inline '}whitespace-nowrap`}>{text}</span>
            {extra}
        </button>
    );
    const dot = sharing && (
        <span className="flex items-center gap-1 text-footnote font-semibold text-ink-2">
            <span data-testid="toolbar-sharing-dot" aria-hidden="true" className="inline-block w-2 h-2 rounded-full bg-live"/>
            <span>{sharing.count}</span>
        </span>
    );
    const row = useRef<HTMLDivElement>(null);
    useGlide(row, 'right');
    return (
        <div ref={row} data-testid="toolbar" data-popover-bar="" style={{...(offset > 0 ? {right: offset} : {}), maxWidth: `calc(100% - ${offset + (searchHidden ? 16 : 316)}px)`}}
             className="pointer-events-auto absolute z-[1000] top-[calc(0.5rem+env(safe-area-inset-top))] right-2 glass rounded-btn shadow-control flex items-center gap-1 p-1">
            {onDay && label(t('more.day'), <UploadIcon size={20}/>, () => onDay(), 'toolbar-day')}
            {onGroup && label(t('live.title'), <GroupIcon size={20}/>, onGroup, 'toolbar-group', dot,
                sharing ? `${t('live.title')} · ${format(t('live.sharingWith'), {n: sharing.count})}` : t('live.title'), groupRef)}
            <div className="relative flex">
                {locate}
                {(compass || home) && <div className="absolute left-0 top-full mt-3 flex flex-col items-start gap-2 empty:hidden">
                    <div className="glass rounded-btn shadow-control empty:hidden">{compass}</div>
                    {home}
                </div>}
            </div>
            <IconButton variant="map" label={t('more.title')} onClick={onMore} testId="more"><MoreIcon/></IconButton>
            {onAccount && <AccountButton signedIn={signedIn} initial={initial} onClick={onAccount}/>}
        </div>
    );
}
