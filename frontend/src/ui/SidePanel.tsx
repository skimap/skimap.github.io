import {ReactNode, RefObject, useRef} from 'react'
import {useLang} from '../i18n'
import {useBackClose} from '../components/useBackClose'
import {IconButton} from './Button'
import {CloseIcon} from './icons'
import {useWindowFocus} from './useWindowFocus'
import {LEFT_PANEL, RIGHT_PANEL, useWindowMotion} from './windows'

interface SidePanelProps {
    open: boolean;
    side: 'left' | 'right';
    title: string;
    /** Back and Esc call it too; returning 'stay' keeps the panel open. */
    onClose: () => void | 'stay';
    children?: ReactNode;
    /** Pinned at the bottom, outside the scrolling body. */
    footer?: ReactNode;
    /** Width in px (default 420); narrower when two panels share a small screen. */
    width?: number;
    /** Whether the panel holds the back-button entry (default: while open). A panel with another window
     * beside it hands the entry over, and takes a fresh one when it is on top again. */
    back?: boolean;
    /** What Back and Esc do when it is not the same as the close button (e.g. dock back to a window first). */
    onBack?: () => void | 'stay';
    /** Extra buttons in the header, before the close button. */
    actions?: ReactNode;
}

/** A 420 px panel on the left or right edge (from 640 px), full height under the safe area. The
 * map stays usable beside it, so focus is not trapped. */
export default function SidePanel({open, back = open, ...p}: SidePanelProps) {
    const panel = useRef<HTMLElement>(null);
    const leave = p.onBack ?? p.onClose;
    useBackClose(open && back, leave);
    useWindowFocus(open, panel, leave as () => void);
    return open ? <Panel {...p} panel={panel}/> : null;
}

function Panel({panel, side, title, onClose, children, footer, width = 420, actions}: Omit<SidePanelProps, 'open' | 'back' | 'onBack'> & {panel: RefObject<HTMLElement>}) {
    const {t} = useLang();
    useWindowMotion(panel, side === 'left' ? LEFT_PANEL : RIGHT_PANEL);
    return (
        <aside role="dialog" aria-label={title} ref={panel} tabIndex={-1} style={{width}}
               className={`absolute z-[1100] top-[env(safe-area-inset-top)] bottom-0 ${side === 'left' ? 'left-0 border-r' : 'right-0 border-l'} max-w-full flex flex-col bg-surface text-ink border-separator shadow-sheet outline-none`}>
            <div className="shrink-0 flex items-center gap-2 pl-4 pr-2 py-2">
                <h2 className="flex-1 min-w-0 m-0 text-title font-bold break-words">{title}</h2>
                {actions}
                <IconButton label={t('sheet.close')} onClick={onClose}><CloseIcon/></IconButton>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-4">{children}</div>
            {footer && <div className="shrink-0 px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] border-t border-separator">{footer}</div>}
        </aside>
    );
}
