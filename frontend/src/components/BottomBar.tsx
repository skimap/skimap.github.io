import {useRef, type ReactNode} from 'react'
import {StringKey, useLang} from '../i18n'
import {BOTTOM, usePiece} from './usePiece'
import {GroupIcon, MoreIcon, RouteIcon, UploadIcon} from '../ui/icons'

interface BottomBarProps {
    /** `chromeLayout(...).bottomBar`: false hides the bar (the route window is open). */
    visible: boolean;
    /** Left out when the site has no routing, no day server or no live group. */
    onRoute?: () => void;
    onDay?: () => void;
    onGroup?: () => void;
    onMore: () => void;
    /** How many friends are on the map while sharing; null when not sharing. */
    sharingCount: number | null;
}

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text';

/** Phones: four tabs along the bottom. Each is a share of the width with a 44 px target, text 13 px. */
export default function BottomBar({visible, onRoute, onDay, onGroup, onMore, sharingCount}: BottomBarProps) {
    const {t} = useLang();
    const bar = useRef<HTMLElement>(null);
    usePiece(bar, BOTTOM, visible);
    if (!visible) return null;
    const tab = (key: StringKey, icon: ReactNode, onClick: () => void, testId: string, badge?: ReactNode) => (
        <button key={testId} type="button" data-testid={testId} onClick={onClick}
                className={`press-in flex-1 min-w-0 min-h-[44px] px-1 py-1 flex flex-col items-center justify-center gap-0.5 text-footnote font-semibold text-ink active:bg-surface-2 ${FOCUS}`}>
            <span className="relative flex">{icon}{badge}</span>
            <span className="max-w-full truncate">{t(key)}</span>
        </button>
    );
    const badge = sharingCount !== null && (
        <span className="absolute -top-1 left-full ml-0.5 flex items-center gap-0.5 text-caption font-semibold text-ink-2">
            <span data-testid="bottom-sharing-dot" aria-hidden="true" className="inline-block w-2 h-2 rounded-full bg-live"/>
            <span>{sharingCount}</span>
        </span>
    );
    return (
        <nav ref={bar} data-testid="bottom-bar"
             className="absolute z-[1000] left-0 right-0 bottom-0 glass border-t border-separator pb-[env(safe-area-inset-bottom)]">
            <div className="flex h-14">
                {onRoute && tab('bar.route', <RouteIcon/>, onRoute, 'bottom-route')}
                {onDay && tab('bar.day', <UploadIcon/>, onDay, 'bottom-day')}
                {onGroup && tab('bar.friends', <GroupIcon/>, onGroup, 'bottom-group', badge)}
                {tab('more.title', <MoreIcon/>, onMore, 'bottom-more')}
            </div>
        </nav>
    );
}
