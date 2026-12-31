import {useEffect, useId, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {format, LANG_NAME, useLang} from '../i18n'
import {cardPlace, tourSteps, type Box, type TourParts} from '../tour'
import {Button} from '../ui/Button'
import {LanguageIcon} from '../ui/icons'
import {useWindowFocus} from '../ui/useWindowFocus'
import {useBackClose} from './useBackClose'

interface TourProps {
    /** Begin with the card that says what the map is; without it, at the first step (opened from the menu). */
    intro: boolean;
    parts: TourParts;
    /** The phone or the laptop layout is on: other buttons to point at. */
    wide: boolean;
    /** Skipped, finished or closed with Back or Esc. */
    onEnd: () => void;
    /** Left out when signed in, or when the site has no accounts. */
    onSignIn?: () => void;
}

/** How far the bright spot reaches round what it shows. */
const ROUND = 4;

const onScreen = (selector: string) => Array.from(document.querySelectorAll(selector)).find(e => e.getBoundingClientRect().width > 0);

/** Where the step's target is, kept up to date; null when it is not on the screen. */
function useTarget(selector: string | null, wide: boolean): {target: Box | null; screen: {width: number; height: number}} {
    const read = () => {
        const r = selector ? onScreen(selector)?.getBoundingClientRect() : undefined;
        return {target: r ? {left: r.left, top: r.top, right: r.right, bottom: r.bottom} : null, screen: {width: window.innerWidth, height: window.innerHeight}};
    };
    const [at, setAt] = useState(read);
    useLayoutEffect(() => {
        const again = () => setAt(read());
        again();
        window.addEventListener('resize', again);
        const el = selector ? onScreen(selector) : undefined;
        const ro = el && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(again) : null;
        if (el) ro?.observe(el);
        return () => { window.removeEventListener('resize', again); ro?.disconnect(); };
    }, [selector, wide]); // eslint-disable-line react-hooks/exhaustive-deps
    return at;
}

/** The tour: the screen dims, one thing stays bright, and a card says what it is for. Mounted only while it runs. */
export default function Tour({intro, parts, wide, onEnd, onSignIn}: TourProps) {
    const {t, lang, setLang} = useLang();
    const other = lang === 'hu' ? 'en' : 'hu';
    const {routes, live, day} = parts;
    const steps = useMemo(() => tourSteps({routes, live, day}), [routes, live, day]);
    const [at, setAt] = useState(intro ? -1 : 0);
    const step = at < 0 ? null : steps[at];
    const last = at === steps.length - 1;
    const card = useRef<HTMLDivElement>(null);
    const heading = useId();
    useBackClose(true, onEnd);
    useWindowFocus(true, card, onEnd, true);
    // The first card's button goes with it: the keyboard stays in the tour.
    useEffect(() => { if (!card.current?.contains(document.activeElement)) card.current?.focus({preventScroll: true}); }, [at]);
    const {target, screen} = useTarget(step?.target ?? null, wide);
    const place = cardPlace(target, screen);
    const signIn = onSignIn && <Button data-testid="tour-sign-in" onClick={onSignIn}>{t('account.signIn')}</Button>;

    return (
        <div data-testid="tour" className="fixed inset-0 z-[1300] overflow-hidden">
            {target
                ? <div data-testid="tour-spot" aria-hidden="true"
                       className="absolute rounded-btn shadow-spot transition-all duration-200 motion-reduce:transition-none"
                       style={{left: target.left - ROUND, top: target.top - ROUND, width: target.right - target.left + 2 * ROUND, height: target.bottom - target.top + 2 * ROUND}}/>
                : <div aria-hidden="true" className="absolute inset-0 bg-tour-scrim"/>}
            <div role="dialog" aria-modal="true" aria-labelledby={heading} ref={card} tabIndex={-1} data-testid="tour-card" data-step={step?.id ?? 'intro'}
                 // Pointing at nothing: in the middle of a laptop's screen, by the thumb on a phone.
                 style={target ? place : wide ? {...place, bottom: undefined, top: '50%', transform: 'translateY(-50%)'} : {...place, bottom: `calc(${place.bottom}px + env(safe-area-inset-bottom))`}}
                 className="absolute flex flex-col bg-surface text-ink rounded-sheet shadow-control outline-none overflow-y-auto overscroll-contain p-4">
                {!step && <Button small variant="secondary" data-testid="tour-language" lang={other} onClick={() => setLang(other)}
                                  className="self-end mb-2 inline-flex items-center gap-2"><LanguageIcon size={20}/>{LANG_NAME[other]}</Button>}
                <div aria-live="polite">
                    <h2 id={heading} className="m-0 text-title font-bold break-words">{t(step?.title ?? 'tour.welcome')}</h2>
                    <p className="m-0 mt-1 text-body text-ink-2 break-words">{t(step?.text ?? 'tour.welcomeText')}</p>
                    {step && <span className="sr-only">{format(t('tour.count'), {n: at + 1, of: steps.length})}</span>}
                </div>
                {step
                    ? <div className="mt-3 flex flex-wrap items-center justify-end gap-x-1 gap-y-2">
                        <span aria-hidden="true" className="mr-auto flex gap-1.5">
                            {steps.map((s, i) => <span key={s.id} className={`w-[7px] h-[7px] rounded-full ${i === at ? 'bg-accent' : 'bg-separator'}`}/>)}
                        </span>
                        {last
                            ? <><Button variant={signIn ? 'plain' : 'primary'} onClick={onEnd}>{t('tour.done')}</Button>{signIn}</>
                            : <><Button variant="plain" onClick={onEnd}>{t('tour.skip')}</Button><Button onClick={() => setAt(at + 1)}>{t('tour.next')}</Button></>}
                    </div>
                    : <div className="mt-4 flex flex-col gap-1">
                        <Button full onClick={() => setAt(0)}>{t('tour.start')}</Button>
                        <Button full variant="plain" onClick={onEnd}>{t('tour.skip')}</Button>
                        {onSignIn && <div className="border-t border-separator pt-1"><Button full variant="plain" data-testid="tour-sign-in" onClick={onSignIn}>{t('tour.haveAccount')}</Button></div>}
                    </div>}
            </div>
        </div>
    );
}
