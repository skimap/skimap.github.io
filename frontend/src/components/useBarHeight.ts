import {useEffect, useRef, type RefObject} from 'react'

/** Reports the height of the bar in `ref` (plus `gap`) while `show` is true, and 0 when it is not. */
export function useBarHeight(show: boolean, onHeight: (px: number) => void, gap = 16): RefObject<HTMLDivElement> {
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const el = box.current;
        if (!show || !el) { onHeight(0); return; }
        const report = () => onHeight(el.offsetHeight + gap);
        report();
        if (typeof ResizeObserver === 'undefined') return () => onHeight(0);
        const ro = new ResizeObserver(report);
        ro.observe(el);
        return () => { ro.disconnect(); onHeight(0); };
    }, [show, onHeight, gap]);
    return box;
}
