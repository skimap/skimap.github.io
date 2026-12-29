import {useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode} from 'react'
import {frames, POP, spring, type Spring} from './spring'
import {moves} from './sheetStage'

/** Seen on its way out, but neither read nor used. */
const hushed = {inert: '', 'aria-hidden': true} as HTMLAttributes<HTMLElement>;

/** What unfolds in a list: what is below it goes along. Closed, there is nothing on the page; on the way there its last
 *  content is a picture. This is laid out on the way, so it is for what moves on its own and not while the map does. */
export function Fold({open, onOpen, children, id, className, testId}: {open: boolean; /** It has unfolded. */ onOpen?: () => void; children?: ReactNode; id?: string; className?: string; testId?: string}) {
    const box = useRef<HTMLDivElement>(null);
    const kept = useRef(children);
    if (open) kept.current = children;
    const [there, setThere] = useState(open);
    if (open && !there) setThere(true);
    const m = useRef({open, run: null as {s: Spring; anim: Animation} | null}).current;
    useLayoutEffect(() => {
        const el = box.current;
        if (m.open === open) return;
        m.open = open;
        const at = m.run ? m.run.s.at(Number(m.run.anim.currentTime ?? 0) / 1000) : null;
        m.run?.anim.cancel();
        m.run = null;
        const rest = () => { m.run = null; el?.removeAttribute('data-folding'); if (open) onOpen?.(); else setThere(false); };
        if (!el || !moves()) { rest(); return; }
        // What the screen cannot show takes no time.
        const h = Math.min(el.offsetHeight, window.innerHeight);
        const s = spring({from: at?.x ?? (open ? 0 : h), to: open ? h : 0, v: at?.v, r: POP.r, z: open ? POP.z : 1});
        if (s.end === 0) { rest(); return; }
        // The room between it and its neighbour comes and goes with it.
        const gap = parseFloat(getComputedStyle(el.parentElement!).rowGap) || 0, side = el.nextElementSibling ? 'marginBottom' : 'marginTop';
        el.setAttribute('data-folding', '');
        const anim = el.animate(frames(s, x => {
            const part = Math.min(1, Math.max(0, x / h));
            return {height: `${Math.max(0, x)}px`, opacity: String(part), [side]: `${-gap * (1 - part)}px`};
        }), {duration: s.end * 1000, fill: open ? 'none' : 'forwards'});
        m.run = {s, anim};
        anim.onfinish = rest;
    }, [open, m]); // eslint-disable-line react-hooks/exhaustive-deps
    if (!open && !there) return null;
    return <div ref={box} id={id} data-testid={testId} className={className} {...(open ? {} : hushed)}>{open ? children : kept.current}</div>;
}
