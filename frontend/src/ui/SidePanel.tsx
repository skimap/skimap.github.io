import {ReactNode, useRef} from 'react'
import {useLang} from '../i18n'
import {useBackClose} from '../components/useBackClose'
import {IconButton} from './Button'
import {CloseIcon} from './icons'
import {useWindowFocus} from './useWindowFocus'

interface SidePanelProps {
    open: boolean;
    side: 'left' | 'right';
    title: string;
    onClose: () => void;
    children?: ReactNode;
    /** Pinned at the bottom, outside the scrolling body. */
    footer?: ReactNode;
}

/** A 420 px panel on the left or right edge (from 640 px), full height under the safe area. The
 * map stays usable beside it, so focus is not trapped. */
export default function SidePanel({open, side, title, onClose, children, footer}: SidePanelProps) {
    const {t} = useLang();
    const panel = useRef<HTMLElement>(null);
    useBackClose(open, onClose);
    useWindowFocus(open, panel, onClose);
    if (!open) return null;
    return (
        <aside role="dialog" aria-label={title} ref={panel} tabIndex={-1}
               className={`absolute z-[1100] top-[env(safe-area-inset-top)] bottom-0 ${side === 'left' ? 'left-0 border-r' : 'right-0 border-l'} w-[420px] max-w-full flex flex-col bg-surface text-ink border-separator shadow-sheet outline-none`}>
            <div className="shrink-0 flex items-center gap-2 pl-4 pr-2 py-2">
                <h2 className="flex-1 min-w-0 m-0 text-title font-bold break-words">{title}</h2>
                <IconButton label={t('sheet.close')} onClick={onClose}><CloseIcon/></IconButton>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-4">{children}</div>
            {footer && <div className="shrink-0 px-4 py-3 border-t border-separator">{footer}</div>}
        </aside>
    );
}
