import {useEffect, useRef} from 'react'
import {DAY_END, DAY_START, STEP, hhmm} from '../sun/clock'
import {useSlot, type SlotStore} from '../sun/slot'

/** About the width of a phone's own slider knob: its centre stays half of this from the ends. */
const KNOB = 16;
/** A finger this close to the knob takes hold of it where it is; further away the knob comes to the finger. */
const GRAB = 24;

/** The minutes an arrow, page, Home or End key goes to from `minutes`; null for any other key. */
export function keyMinutes(key: string, minutes: number): number | null {
    // From a time between two steps the arrows go to the next one, not a whole step on.
    const up = Math.floor(minutes / STEP + 1e-6) * STEP + STEP;
    const down = Math.ceil(minutes / STEP - 1e-6) * STEP - STEP;
    const to = {ArrowRight: up, ArrowUp: up, ArrowLeft: down, ArrowDown: down, PageUp: minutes + 60, PageDown: minutes - 60,
        Home: DAY_START, End: DAY_END}[key];
    return to === undefined ? null : clamp(to);
}

const clamp = (minutes: number) => Math.min(DAY_END, Math.max(DAY_START, minutes));

/** What a finger does to the time: `down` takes hold, `move` goes on. `box` is the slider's place on the screen. */
export function dragTime(x: number, box: {left: number; width: number}, minutes: number) {
    const travel = Math.max(1, box.width - KNOB);
    const at = (px: number) => (px - box.left - KNOB / 2) / travel * (DAY_END - DAY_START) + DAY_START;
    const knob = (clamp(minutes) - DAY_START) / (DAY_END - DAY_START) * travel + box.left + KNOB / 2;
    const hold = Math.abs(x - knob) <= GRAB ? x - knob : 0;
    return (px: number) => clamp(at(px - hold));
}

/** The time of day as a slider that follows the finger without steps. The arrow keys go by ten minutes. */
export default function TimeSlider({slot, onChange, label}: {slot: SlotStore; onChange: (minutes: number) => void; label: string}) {
    const minutes = useSlot(slot, s => s.minutes);
    const input = useRef<HTMLInputElement>(null);
    const change = useRef(onChange);
    change.current = onChange;

    // Fingers are followed here and not by the browser: it holds back the first 15 pixels or so of a drag and then
    // jumps, and Safari only moves the knob when it was hit exactly. A mouse has neither trouble.
    useEffect(() => {
        const el = input.current;
        if (!el) return;
        let finger: number | null = null;
        let time: (px: number) => number = () => DAY_START;
        const own = (e: TouchEvent) => [...e.changedTouches].find(t => t.identifier === finger);
        const down = (e: TouchEvent) => {
            e.preventDefault(); // else the browser drags too; needs a listener that is not passive, which React's are
            if (finger !== null) return;
            const t = e.changedTouches[0];
            finger = t.identifier;
            time = dragTime(t.clientX, el.getBoundingClientRect(), slot.get().minutes);
            change.current(time(t.clientX));
        };
        const move = (e: TouchEvent) => { const t = own(e); if (t) change.current(time(t.clientX)); };
        const up = (e: TouchEvent) => { if (own(e)) finger = null; };
        el.addEventListener('touchstart', down, {passive: false});
        el.addEventListener('touchmove', move, {passive: true});
        el.addEventListener('touchend', up);
        el.addEventListener('touchcancel', up);
        return () => {
            el.removeEventListener('touchstart', down);
            el.removeEventListener('touchmove', move);
            el.removeEventListener('touchend', up);
            el.removeEventListener('touchcancel', up);
        };
    }, [slot]);

    return (
        <input ref={input} id="sun-time" data-testid="sun-slider" type="range" min={DAY_START} max={DAY_END} step="any" value={minutes}
               aria-label={label} aria-valuetext={hhmm(minutes)} onChange={e => onChange(Number(e.target.value))}
               onKeyDown={e => {
                   const to = e.altKey || e.ctrlKey || e.metaKey ? null : keyMinutes(e.key, minutes);
                   if (to === null) return;
                   e.preventDefault();
                   onChange(to);
               }}
               className="w-full h-11 m-0 min-h-11 cursor-pointer touch-none" style={{accentColor: 'var(--accent)'}}/>
    );
}
