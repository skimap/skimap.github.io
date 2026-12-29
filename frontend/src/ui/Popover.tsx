import {ReactNode, RefObject, useEffect, useRef} from 'react'
import {useLang} from '../i18n'
import {useBackClose} from '../components/useBackClose'
import {IconButton} from './Button'
import {CloseIcon} from './icons'
import {useWindowFocus} from './useWindowFocus'
import {SMALL_WINDOW, useWindowMotion} from './windows'

const WIDTH = 420;
const MARGIN = 8;

interface Box { left: number; top: number; right: number; bottom: number }

/** Top-left of a popover of `width` placed under `anchor` (left edges aligned), kept inside the viewport. */
export function popoverPosition(anchor: Box, viewport: {width: number; height: number}, width: number): {left: number; top: number} {
    const left = Math.max(MARGIN, Math.min(anchor.left, viewport.width - width - MARGIN));
    const below = anchor.bottom + MARGIN;
    // No room under the anchor: pin to the top edge of the viewport.
    const top = below > viewport.height - 2 * MARGIN ? MARGIN : below;
    return {left, top};
}

/** A press outside the card closes it, except on the button that opened it (marked data-popover-anchor):
 * that button's own click toggles, so the popover does not close on press and reopen on click. */
export function pressIsOutside(target: Node | null, card: {contains(n: Node | null): boolean}): boolean {
    if (card.contains(target)) return false;
    const el = target as Element | null;
    return !(el && typeof el.closest === 'function' && el.closest('[data-popover-anchor]'));
}

interface PopoverProps {
    open: boolean;
    anchor: DOMRect | null;
    onClose: () => void;
    title: string;
    children?: ReactNode;
}

/** A 420 px card under its anchor (from 640 px). Esc or a click outside closes it. */
export default function Popover({open, anchor, onClose, title, children}: PopoverProps) {
    const card = useRef<HTMLDivElement>(null);
    const shown = open && anchor !== null;
    useBackClose(shown, onClose);
    useWindowFocus(shown, card, onClose);
    useEffect(() => {
        if (!shown) return;
        const down = (e: PointerEvent) => { if (card.current && pressIsOutside(e.target as Node, card.current)) onClose(); };
        document.addEventListener('pointerdown', down);
        return () => document.removeEventListener('pointerdown', down);
    }, [shown, onClose]);
    return shown ? <Card card={card} anchor={anchor} onClose={onClose} title={title}>{children}</Card> : null;
}

function Card({card, anchor, onClose, title, children}: {card: RefObject<HTMLDivElement>; anchor: DOMRect; onClose: () => void; title: string; children?: ReactNode}) {
    const {t} = useLang();
    useWindowMotion(card, SMALL_WINDOW);
    const vw = typeof window === 'undefined' ? {width: 1280, height: 800} : {width: window.innerWidth, height: window.innerHeight};
    const {left, top} = popoverPosition(anchor, vw, WIDTH);
    return (
        <div role="dialog" aria-label={title} ref={card} tabIndex={-1}
             style={{position: 'fixed', left, top, width: WIDTH, maxWidth: `calc(100vw - ${2 * MARGIN}px)`, maxHeight: `calc(100dvh - ${top + MARGIN}px)`, transformOrigin: `${(anchor.left + anchor.right) / 2 - left}px 0`}}
             className="z-[1150] flex flex-col bg-surface text-ink rounded-sheet shadow-sheet outline-none">
            <div className="shrink-0 flex items-center gap-2 pl-4 pr-2 py-2">
                <h2 className="flex-1 min-w-0 m-0 text-headline font-bold break-words">{title}</h2>
                <IconButton label={t('sheet.close')} onClick={onClose}><CloseIcon/></IconButton>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-4">{children}</div>
        </div>
    );
}
