// A touch held in place drops a pin: 500 ms without moving more than 10 px.
const HOLD_MS = 500;
const SLOP_PX = 10;

export function createLongPress<T>(onFire: (payload: T) => void) {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let origin = {x: 0, y: 0};
    const cancel = () => { if (timer !== null) { clearTimeout(timer); timer = null; } };
    return {
        /** Begins waiting; a start while one is pending replaces it. */
        start(x: number, y: number, payload: T) {
            cancel();
            origin = {x, y};
            timer = setTimeout(() => { timer = null; onFire(payload); }, HOLD_MS);
        },
        /** A finger that strays further than the slop is scrolling or panning, not holding. */
        move(x: number, y: number) {
            if (Math.hypot(x - origin.x, y - origin.y) > SLOP_PX) cancel();
        },
        cancel,
    };
}
