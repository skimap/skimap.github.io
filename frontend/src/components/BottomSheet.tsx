import {CSSProperties, ReactNode, useEffect, useRef} from 'react'
import {useLang} from '../i18n'
import {releaseCloses} from '../ui/sheetDrag'

interface BottomSheetProps {
    open: boolean;
    onClose: () => void;
    children: ReactNode;
    /** Accessible name of the sheet. */
    label?: string;
    /** Up to 85% of the visible screen instead of 60%, for long text. */
    tall?: boolean;
    /** Sit this many px above the bottom edge (a panel is there); on phones the sheet lies directly on it. */
    lift?: number;
}

/** A sheet at the bottom of the screen on phones, a floating card bottom-right from 640 px
 * (the legend panel holds the bottom-left corner). */
export default function BottomSheet({open, onClose, children, label, tall, lift}: BottomSheetProps) {
    const {t} = useLang();
    const sheet = useRef<HTMLElement>(null);
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    // Pull down to close (phones). A drag starts only when the content is scrolled to the top,
    // so a pull inside a scrolled card scrolls it back first; an upward move scrolls as usual.
    useEffect(() => {
        const el = sheet.current;
        if (!open || !el) return;
        let start: { y: number; t: number } | null = null;
        let last = {y: 0, t: 0};
        let prev = {y: 0, t: 0};
        const move = (dy: number) => {
            el.style.transition = 'none';
            el.style.transform = dy > 0 ? `translateY(${dy}px)` : '';
        };
        const onStart = (e: TouchEvent) => {
            if (e.touches.length !== 1 || el.scrollTop > 0 || window.matchMedia('(min-width: 640px)').matches) return;
            start = {y: e.touches[0].clientY, t: e.timeStamp};
            last = prev = start;
        };
        const onMove = (e: TouchEvent) => {
            if (!start) return;
            const dy = e.touches[0].clientY - start.y;
            if (dy < 0 && el.style.transform === '') {
                start = null; // an upward move: let the content scroll
                return;
            }
            prev = last;
            last = {y: e.touches[0].clientY, t: e.timeStamp};
            if (e.cancelable) e.preventDefault();
            move(dy);
        };
        const onEnd = () => {
            if (!start) return;
            const dy = last.y - start.y;
            const dt = last.t - prev.t;
            const velocity = dt > 0 ? (last.y - prev.y) / dt : 0;
            start = null;
            if (releaseCloses(dy, el.offsetHeight, velocity)) {
                el.style.transition = 'transform 160ms ease-in';
                el.style.transform = `translateY(${el.offsetHeight}px)`;
                window.setTimeout(onClose, 160);
            } else {
                el.style.transition = 'transform 200ms ease-out';
                el.style.transform = '';
            }
        };
        el.addEventListener('touchstart', onStart, {passive: true});
        el.addEventListener('touchmove', onMove, {passive: false});
        el.addEventListener('touchend', onEnd);
        el.addEventListener('touchcancel', onEnd);
        return () => {
            el.removeEventListener('touchstart', onStart);
            el.removeEventListener('touchmove', onMove);
            el.removeEventListener('touchend', onEnd);
            el.removeEventListener('touchcancel', onEnd);
            el.style.transform = '';
            el.style.transition = '';
        };
    }, [open, onClose]);

    if (!open) return null;
    const lifted = lift !== undefined;
    return (
        <section role="dialog" aria-label={label} ref={sheet}
                 style={lifted ? {'--sheet-lift': `${lift}px`, '--sheet-lift-sm': `${lift + 40}px`} as CSSProperties : undefined}
                 className={`absolute z-[1100] left-0 right-0 ${lifted ? 'bottom-[var(--sheet-lift)] sm:bottom-[var(--sheet-lift-sm)]' : 'bottom-0 sm:bottom-8'} ${tall ? 'max-h-[85vh] supports-[height:1dvh]:max-h-[85dvh]' : lifted ? 'max-h-[calc(60vh-var(--sheet-lift))] supports-[height:1dvh]:max-h-[calc(60dvh-var(--sheet-lift))]' : 'max-h-[60vh] supports-[height:1dvh]:max-h-[60dvh]'} overflow-y-auto overscroll-contain bg-white text-[#141a26]
                            rounded-t-[20px] shadow-[0_-2px_12px_rgba(20,26,38,.16)] px-[18px] pt-[10px] ${lifted ? 'pb-[18px]' : 'pb-[calc(18px+env(safe-area-inset-bottom))]'}
                            sm:left-auto sm:right-2 sm:w-[380px] sm:rounded-[20px] sm:shadow-lg`}>
            <div className="w-10 h-[5px] rounded bg-[#c9cfda] mx-auto mb-1 sm:hidden" aria-hidden="true"/>
            <button type="button" onClick={onClose} aria-label={t('sheet.close')} title={t('sheet.close')}
                    className="absolute top-3 right-[18px] w-11 h-11 shrink-0 rounded-full bg-[#eef1f6] border-none cursor-pointer grid place-items-center">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#141a26" strokeWidth="2.4"
                     strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
            </button>
            {children}
        </section>
    );
}
