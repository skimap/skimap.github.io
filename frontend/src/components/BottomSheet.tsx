import {CSSProperties, HTMLAttributes, ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react'
import {useLang} from '../i18n'
import {buttonClass, IconButton} from '../ui/Button'
import {Rolling} from '../ui/Rolling'
import {BackIcon, CloseIcon} from '../ui/icons'
import type {Detent} from '../ui/sheetDrag'
import {restoreTarget} from '../ui/sheetFocus'
import {inertBehind, keepFocusIn} from '../ui/keepFocus'
import {endPageZoom} from '../ui/pageZoom'
import {recall, remember} from '../ui/sheetMemory'
import {moves} from '../ui/sheetStage'
import type {SheetBox} from '../map/keepInView'
import {useSheetMotion} from './useSheetMotion'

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
    /** CSS `bottom` that puts the sheet above a panel at the bottom edge. */
    lift?: string;
    /** The sheet's id: its size and scroll position are kept for the session and come back on reopening. Omitted: no memory. */
    memory?: string;
    /** Where the open sheet lies, on opening and whenever that changes; null once it closes. Keep it stable. */
    onBox?: (box: SheetBox | null) => void;
    /** full only: a page inside the sheet. The arrow and Escape go back instead of closing. */
    onBack?: () => void;
    /** Which page shows. One reached with an arrow starts at its top; the one it leads back to is where it was left. */
    page?: string;
    /** Phones: closed, it turns into the bar that comes for it (useBarMotion), and opens out of it. */
    folds?: boolean;
    /** What that bar will look like and its place (px above the bottom), when the finger may pull the sheet into it. */
    bar?: {face: ReactNode; height: number; bottom: number};
    children?: ReactNode;
}

/** The phone's own strip at the bottom of the screen, in px. */
const safeBottom = () => typeof window === 'undefined' ? 0 : parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-bottom')) || 0;

/** Seen on its way out, but neither read nor used. */
const hushed = {inert: '', 'aria-hidden': true} as HTMLAttributes<HTMLElement>;

/** A phone held sideways has no room above the panel: a lifted card stands left of it (360 px wide, 8 px from the edge), above the layer switch. */
const BESIDE = 'sm:[@media(max-height:480px)]:right-[376px] sm:[@media(max-height:480px)]:bottom-[92px] sm:[@media(max-height:480px)]:w-[min(380px,calc(100vw-384px))] sm:[@media(max-height:480px)]:max-h-[calc(100dvh-162px)]';

/** A sheet at the bottom of the screen on phones, a floating card bottom-right from 640 px
 * (the legend panel holds the bottom-left corner). */
export default function BottomSheet({open, onClose, title, subtitle, kind = 'info', cancelLabel, size = 'card', small, shrink, footer, lift, memory, onBox, onBack, page, folds = false, bar, children}: BottomSheetProps) {
    const {t} = useLang();
    const sheet = useRef<HTMLElement>(null);
    const line = useRef<HTMLDivElement>(null);
    const rest = useRef<HTMLDivElement>(null);
    const foot = useRef<HTMLDivElement>(null);
    const body = useRef<HTMLDivElement>(null);
    const black = useRef<HTMLDivElement>(null);
    const titleEl = useRef<HTMLHeadingElement>(null);
    const hasSmall = small !== undefined;
    const shrunk = useRef(shrink);
    const [chosen, setDetent] = useState<Detent>(() => shrink !== undefined ? 'small' : recall(memory).detent);
    const detent = chosen === 'small' && !hasSmall ? 'medium' : chosen;
    const resizable = size === 'resizable';
    const full = size === 'full';
    const lifted = lift !== undefined;
    const setBoth = useCallback((d: Detent) => { setDetent(d); remember(memory, {detent: d}); }, [memory]);
    const {moving, go, still} = useSheetMotion({open, onClose, sheet, line, rest, body, footer: foot, detent, setDetent: setBoth, resizable, full, lifted, onBox,
        folds, black, bar: bar && {height: bar.height, bottom: bar.bottom + safeBottom(), side: 8}});
    // While rendering, so that the sheet comes up at its size.
    const [was, setWas] = useState(open);
    if (was !== open) {
        setWas(open);
        still();
        if (open) setDetent(shrink !== undefined && shrink !== shrunk.current ? 'small' : recall(memory).detent);
    }
    useEffect(() => {
        const last = shrunk.current;
        shrunk.current = shrink;
        if (shrink === undefined) return;
        if (shrink === last || detent === 'small' || !hasSmall) setBoth('small'); else go('small');
    }, [shrink]); // eslint-disable-line react-hooks/exhaustive-deps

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
        const a = document.activeElement, gone = detent === 'small' ? rest.current : line.current;
        if (open && (a === document.body || gone?.contains(a))) titleEl.current?.focus({preventScroll: true});
    }, [open, detent, page]);

    const seen = useRef<string>();
    const leftAt = useRef(new Map<string | undefined, number>());
    useLayoutEffect(() => {
        const b = body.current;
        if (!b) return;
        b.scrollTop = onBack ? 0 : leftAt.current.get(page) ?? 0;
        const from = seen.current;
        seen.current = page;
        if (from === undefined || from === page || !moves()) return;
        // Further in comes from the right, back from the left.
        for (const el of [b, titleEl.current]) el?.animate([{transform: `translateX(${onBack ? 32 : -32}px)`, opacity: 0}, {transform: 'none', opacity: 1}], {duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)'});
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

    if (!open) return null;
    const isSmall = detent === 'small';
    // On the last thing before the edge, so that the content runs to it.
    const pad = lifted && !full ? 'pb-4' : 'pb-[calc(16px+env(safe-area-inset-bottom))]';
    const height = full
        ? 'sm:max-h-[min(85vh,calc(100vh-10rem))] sm:supports-[height:1dvh]:max-h-[min(85dvh,calc(100dvh-10rem))]'
        : resizable
        ? (moving || detent === 'large'
            ? 'max-h-[85vh] supports-[height:1dvh]:max-h-[85dvh]'
            : 'max-h-[50vh] supports-[height:1dvh]:max-h-[50dvh]')
          + ' sm:max-h-[min(85vh,calc(100vh-10rem))] sm:supports-[height:1dvh]:max-h-[min(85dvh,calc(100dvh-10rem))]'
        // The home indicator's room is in the lift and not in the card's share of the screen.
        : lifted ? 'max-h-[calc(68vh+env(safe-area-inset-bottom)-var(--sheet-lift))] supports-[height:1dvh]:max-h-[calc(68dvh+env(safe-area-inset-bottom)-var(--sheet-lift))]'
            + ' sm:max-h-[calc(100vh-80px-var(--sheet-lift))] sm:supports-[height:1dvh]:max-h-[calc(100dvh-80px-var(--sheet-lift))]'
            // a phone held sideways: 60 % is too little for one row of numbers above the button
            : 'max-h-[60vh] supports-[height:1dvh]:max-h-[60dvh] sm:[@media(max-height:480px)]:max-h-[calc(100dvh-104px)]';
    const heading = (
        <div className="flex-1 min-w-0">
            <h2 ref={isSmall ? undefined : titleEl} tabIndex={-1} className="m-0 text-title font-bold break-words outline-none">{title}</h2>
            {subtitle && <p className="m-0 mt-0.5 text-subhead text-ink-2">{subtitle}</p>}
        </div>
    );
    return (
        <>
        <section role="dialog" aria-label={title} ref={sheet}
                 style={lifted ? {'--sheet-lift': lift} as CSSProperties : undefined}
                 className={`bottom-sheet ${lifted ? '' : 'sheet-tail'} absolute z-[1100] ${full ? 'inset-0 sm:inset-auto sm:bottom-8 pt-[env(safe-area-inset-top)] sm:pt-0' : 'left-0 right-0'} ${full ? '' : lifted ? 'bottom-[var(--sheet-lift)]' : 'bottom-0 sm:bottom-8'} ${height} flex flex-col overflow-hidden bg-surface text-ink
                            ${full ? '' : 'rounded-t-sheet'} shadow-sheet px-4
                            sm:left-auto sm:right-2 sm:w-[380px] sm:rounded-sheet ${lifted && !full ? BESIDE : ''}`}>
            {small && (isSmall || moving) && (
                <div key="line" ref={line} {...(isSmall ? {} : hushed)} className={`shrink-0 pt-4 ${pad} ${moving ? 'absolute z-[2] inset-x-0 top-0 px-4' : 'relative'}`}>
                    <span className="absolute left-1/2 -translate-x-1/2 top-1.5 block w-9 h-[5px] rounded-full bg-separator" aria-hidden="true"/>
                    {small.above}
                    <div className="flex items-center gap-3">
                    <h2 ref={isSmall ? titleEl : undefined} tabIndex={-1} className="m-0 flex-1 min-w-0 outline-none">
                        <button type="button" aria-expanded={false} onClick={() => go('medium')}
                                className="w-full min-h-[44px] bg-transparent border-none p-0 text-left text-ink text-headline font-bold leading-tight cursor-pointer rounded-btn active:opacity-70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text">
                            <Rolling text={small.text}/>
                            {small.note && <span className="block text-subhead font-normal text-ink-2">{small.note}</span>}
                        </button>
                    </h2>
                    {small.action}
                    </div>
                </div>
            )}
            {(!isSmall || moving) && <div key="rest" ref={rest} {...(isSmall ? hushed : {})} className="flex-auto min-h-0 flex flex-col">
            <div className="shrink-0">
                {resizable && (
                    <button type="button" aria-label={t('sheet.resize')} onClick={() => go(detent === 'large' ? 'medium' : 'large')}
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
                                               className="press shrink-0 w-11 h-11 -ml-3 grid place-items-center rounded-btn bg-transparent text-accent-text active:opacity-70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"><BackIcon/></button>}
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
            <div ref={body} onScroll={e => { leftAt.current.set(page, e.currentTarget.scrollTop); remember(memory, {scroll: e.currentTarget.scrollTop}); }} className={`flex-1 min-h-0 -mx-4 px-4 ${footer ? '' : pad} overflow-y-auto overscroll-contain`}>
                {children}
            </div>
            {footer && <div ref={foot} className={`shrink-0 relative z-[1] -mx-4 px-4 bg-surface ${pad}`}><div className="pt-3 border-t border-separator">{footer}</div></div>}
            </div>}
        </section>
        {bar && moving && (
            <div ref={black} {...hushed} className="fold-black sm:hidden">
                <div data-fold="black"><div data-fold="top"/><div data-fold="mid"/><div data-fold="low"/></div>
                <div data-fold="face" className="left-2 right-2">{bar.face}</div>
            </div>
        )}
        </>
    );
}
