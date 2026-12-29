import {CSSProperties, ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react'
import {useLang} from '../i18n'
import {buttonClass, IconButton} from '../ui/Button'
import {BackIcon, CloseIcon} from '../ui/icons'
import {Detent, detentAfterDrag, dragBegins, inField, releaseCloses} from '../ui/sheetDrag'
import {restoreTarget} from '../ui/sheetFocus'
import {inertBehind, keepFocusIn} from '../ui/keepFocus'
import {endPageZoom} from '../ui/pageZoom'
import {recall, remember} from '../ui/sheetMemory'
import type {SheetBox} from '../map/keepInView'

interface BottomSheetProps {
    open: boolean;
    onClose: () => void;
    /** The visible heading and the dialog's accessible name. */
    title: string;
    subtitle?: ReactNode;
    /** info (default): an X at the trailing edge. task: a Cancel button at the leading edge. */
    kind?: 'info' | 'task';
    cancelLabel?: string;
    /** card (default): up to 60% of the screen. resizable: a grabber and two detents, medium and large. full: the whole screen on phones, with a Done button. */
    size?: 'card' | 'resizable' | 'full';
    /** A resizable sheet's smallest size on a phone: this line and its button, nothing else. It comes with a pull down from
     *  medium, or by itself when `shrink` becomes another text. Without it medium is the smallest. */
    small?: {text: string; note?: string | null; action?: ReactNode; /** Above the line: what can be chosen without pulling the sheet up. */ above?: ReactNode};
    shrink?: string;
    /** Pinned at the bottom, outside the scrolling body. */
    footer?: ReactNode;
    /** Sit this many px above the bottom edge (a panel is there); on phones the sheet lies directly on it. */
    lift?: number;
    /** The sheet's id: its size and scroll position are kept for the session and come back on reopening. Omitted: no memory. */
    memory?: string;
    /** Where the open sheet lies, on opening and whenever that changes; null once it closes. Keep it stable. */
    onBox?: (box: SheetBox | null) => void;
    /** full only: a page inside the sheet. The arrow and Escape go back instead of closing. */
    onBack?: () => void;
    /** Which page shows. One reached with an arrow starts at its top; the one it leads back to is where it was left. */
    page?: string;
    children?: ReactNode;
}

/** A sheet at the bottom of the screen on phones, a floating card bottom-right from 640 px
 * (the legend panel holds the bottom-left corner). */
export default function BottomSheet({open, onClose, title, subtitle, kind = 'info', cancelLabel, size = 'card', small, shrink, footer, lift, memory, onBox, onBack, page, children}: BottomSheetProps) {
    const {t} = useLang();
    const sheet = useRef<HTMLElement>(null);
    const head = useRef<HTMLDivElement>(null);
    const body = useRef<HTMLDivElement>(null);
    const titleEl = useRef<HTMLHeadingElement>(null);
    const [chosen, setDetent] = useState<Detent>('medium');
    const hasSmall = small !== undefined;
    const detent = chosen === 'small' && !hasSmall ? 'medium' : chosen;
    const detentRef = useRef<Detent>(detent);
    detentRef.current = detent;
    const resizable = size === 'resizable';
    const full = size === 'full';
    const still = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const setBoth = useCallback((d: Detent) => { setDetent(d); remember(memory, {detent: d}); }, [memory]);
    useEffect(() => { if (open) setBoth(recall(memory).detent); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (shrink !== undefined) setBoth('small'); }, [shrink, setBoth]);

    // Take focus on open (the heading, so a screen reader announces the sheet) and give it back to
    // the opener on close. Every cleanup of a commit runs before the next effects, so a reopened
    // previous sheet takes focus after this one has restored.
    useEffect(() => {
        if (!open) return;
        const a = document.activeElement;
        const opener = a && a !== document.body && typeof (a as HTMLElement).focus === 'function' ? a as HTMLElement : null;
        const el = sheet.current;
        // A sheet over the whole screen hides the rest of the page from the keyboard too.
        const free = el && full && window.matchMedia('(max-width: 639.98px)').matches ? inertBehind(el) : null;
        titleEl.current?.focus({preventScroll: true});
        const stopKeeping = el ? keepFocusIn(el, () => titleEl.current) : null;
        return () => {
            stopKeeping?.();
            free?.();
            endPageZoom();
            restoreTarget(opener, document.activeElement, document.body, el)?.focus({preventScroll: true});
        };
    }, [open, full]);
    // The heading is another element in the small size: keep the focus in the sheet. After the one above, which remembers the opener.
    useEffect(() => {
        if (open && document.activeElement === document.body) titleEl.current?.focus({preventScroll: true});
    }, [open, detent, page]);

    // offsetTop, not getBoundingClientRect: the opening animation and a drag move the sheet with a transform.
    useEffect(() => {
        const el = sheet.current;
        if (!open || !el || !onBox) return;
        const report = () => onBox({left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth});
        report();
        if (typeof ResizeObserver === 'undefined') return () => onBox(null);
        const ro = new ResizeObserver(report);
        ro.observe(el);
        if (el.offsetParent) ro.observe(el.offsetParent); // a turned phone moves a sheet that keeps its size
        return () => { ro.disconnect(); onBox(null); };
    }, [open, onBox]);

    const leftAt = useRef(new Map<string | undefined, number>());
    useLayoutEffect(() => {
        if (body.current) body.current.scrollTop = onBack ? 0 : leftAt.current.get(page) ?? 0;
    }, [page]); // eslint-disable-line react-hooks/exhaustive-deps
    // Scroll back to where the person left it.
    useLayoutEffect(() => {
        if (open && body.current) body.current.scrollTop = recall(memory).scroll;
    }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) (onBack ?? onClose)(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose, onBack]);

    // Drag (phones). It starts on the grabber and header always, and on the body only when that is
    // scrolled to the top, so a pull inside a scrolled card scrolls it back first.
    useEffect(() => {
        const el = sheet.current;
        if (!open || !el) return;
        let start: { y: number; t: number } | null = null;
        let handle = false;
        let dragging = false;
        let last = {y: 0, t: 0};
        let prev = {y: 0, t: 0};
        const move = (dy: number) => {
            el.style.transition = 'none';
            el.style.transform = dy > 0 ? `translateY(${dy}px)` : '';
        };
        const onStart = (e: TouchEvent) => {
            if (full || e.touches.length !== 1 || window.matchMedia('(min-width: 640px)').matches || inField(e.target)) return;
            handle = !(body.current?.contains(e.target as Node) ?? false);
            if (!handle && (body.current?.scrollTop ?? 0) > 0) return;
            start = {y: e.touches[0].clientY, t: e.timeStamp};
            last = prev = start;
            dragging = false;
        };
        const onMove = (e: TouchEvent) => {
            if (!start) return;
            const dy = e.touches[0].clientY - start.y;
            if (!dragging && !dragBegins(dy)) return; // still a tap
            dragging = true;
            if (dy < 0 && el.style.transform === '' && !handle) {
                start = null; // an upward move on the body: let the content scroll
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
            const h = el.offsetHeight;
            const result = resizable ? detentAfterDrag(detentRef.current, dy, h, velocity, hasSmall)
                : releaseCloses(dy, h, velocity) ? 'close' : 'stay';
            if (result === 'close') {
                el.style.transition = still() ? 'none' : 'transform 160ms ease-in';
                el.style.transform = `translateY(${h}px)`;
                window.setTimeout(onClose, still() ? 0 : 160);
                return;
            }
            el.style.transition = still() ? 'none' : 'transform 200ms ease-out';
            el.style.transform = '';
            if (result !== 'stay') setBoth(result);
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
    }, [open, onClose, resizable, full, hasSmall, setBoth]);

    if (!open) return null;
    const lifted = lift !== undefined;
    const height = full
        ? 'sm:max-h-[min(85vh,calc(100vh-10rem))] sm:supports-[height:1dvh]:max-h-[min(85dvh,calc(100dvh-10rem))]'
        : resizable
        ? (detent === 'large'
            ? 'max-h-[85vh] supports-[height:1dvh]:max-h-[85dvh]'
            : 'max-h-[50vh] supports-[height:1dvh]:max-h-[50dvh]')
          + ' sm:max-h-[min(85vh,calc(100vh-10rem))] sm:supports-[height:1dvh]:max-h-[min(85dvh,calc(100dvh-10rem))] transition-[max-height] duration-200 motion-reduce:transition-none'
        : lifted ? 'max-h-[calc(60vh-var(--sheet-lift))] supports-[height:1dvh]:max-h-[calc(60dvh-var(--sheet-lift))]'
            // a phone held sideways: 60 % is too little for one row of numbers above the button
            : 'max-h-[60vh] supports-[height:1dvh]:max-h-[60dvh] sm:[@media(max-height:480px)]:max-h-[calc(100dvh-104px)]';
    const heading = (
        <div className="flex-1 min-w-0">
            <h2 ref={titleEl} tabIndex={-1} className="m-0 text-title font-bold break-words outline-none">{title}</h2>
            {subtitle && <p className="m-0 mt-0.5 text-subhead text-ink-2">{subtitle}</p>}
        </div>
    );
    return (
        <section role="dialog" aria-label={title} ref={sheet}
                 style={lifted ? {'--sheet-lift': `${lift}px`, '--sheet-lift-sm': `${lift + 40}px`} as CSSProperties : undefined}
                 className={`sheet-enter absolute z-[1100] ${full ? 'inset-0 sm:inset-auto sm:bottom-8 pt-[env(safe-area-inset-top)] sm:pt-0' : 'left-0 right-0'} ${full ? '' : lifted ? 'bottom-[var(--sheet-lift)] sm:bottom-[var(--sheet-lift-sm)]' : 'bottom-0 sm:bottom-8'} ${height} flex flex-col overflow-hidden bg-surface text-ink
                            ${full ? '' : 'rounded-t-sheet'} shadow-sheet px-4 ${lifted && !full ? 'pb-4' : 'pb-[calc(16px+env(safe-area-inset-bottom))]'}
                            sm:left-auto sm:right-2 sm:w-[380px] sm:rounded-sheet`}>
            {small && detent === 'small' ? (
                <div ref={head} className="shrink-0 relative pt-4">
                    <span className="absolute left-1/2 -translate-x-1/2 top-1.5 block w-9 h-[5px] rounded-full bg-separator" aria-hidden="true"/>
                    {small.above}
                    <div className="flex items-center gap-3">
                    <h2 ref={titleEl} tabIndex={-1} className="m-0 flex-1 min-w-0 outline-none">
                        <button type="button" aria-expanded={false} onClick={() => setBoth('medium')}
                                className="w-full min-h-[44px] bg-transparent border-none p-0 text-left text-ink text-headline font-bold leading-tight cursor-pointer rounded-btn active:opacity-70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text">
                            {small.text}
                            {small.note && <span className="block text-subhead font-normal text-ink-2">{small.note}</span>}
                        </button>
                    </h2>
                    {small.action}
                    </div>
                </div>
            ) : (<>
            <div ref={head} className="shrink-0">
                {resizable && (
                    <button type="button" aria-label={t('sheet.resize')} onClick={() => setBoth(detent === 'large' ? 'medium' : 'large')}
                            className="w-full h-11 grid place-items-center bg-transparent border-none p-0 cursor-pointer sm:hidden group rounded-btn focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text">
                        <span className="block w-9 h-[5px] rounded-full bg-separator group-active:bg-ink-2" aria-hidden="true"/>
                    </button>
                )}
                <div className={`flex ${kind === 'task' ? 'items-center' : 'items-start'} gap-2 min-h-[44px] pb-2 ${resizable ? 'sm:pt-3' : 'pt-3'}`}>
                    {kind === 'task' ? (
                        <>
                            <button type="button" onClick={onClose} className={`${buttonClass('plain', {small: true})} shrink-0 -ml-3`}>
                                {cancelLabel ?? t('sheet.cancel')}
                            </button>
                            {heading}
                        </>
                    ) : full ? (
                        <>
                            {onBack && <button type="button" aria-label={t('sheet.back')} onClick={onBack}
                                               className="shrink-0 w-11 h-11 -ml-3 grid place-items-center rounded-btn bg-transparent text-accent-text active:opacity-70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"><BackIcon/></button>}
                            <div className="flex-1 min-w-0 pt-2">{heading}</div>
                            <button type="button" onClick={onClose} className={`${buttonClass('plain', {small: true})} shrink-0 -mr-3`}>
                                {t('sheet.done')}
                            </button>
                        </>
                    ) : (
                        <>
                            <div className="flex-1 min-w-0 pt-2">{heading}</div>
                            <IconButton label={t('sheet.close')} onClick={onClose}><CloseIcon/></IconButton>
                        </>
                    )}
                </div>
            </div>
            {/* The side padding is this box's own: what scrolls down also clips and slides sideways, so a row that reaches the
                screen edges (-mx-4) would otherwise make the whole body slide. */}
            <div ref={body} onScroll={e => { leftAt.current.set(page, e.currentTarget.scrollTop); remember(memory, {scroll: e.currentTarget.scrollTop}); }} className="flex-1 min-h-0 -mx-4 px-4 overflow-y-auto overscroll-contain">
                {children}
            </div>
            {footer && <div className="shrink-0 pt-3 border-t border-separator">{footer}</div>}
            </>)}
        </section>
    );
}
