// Keeps the screen on while following. At most one lock is held; failures are ignored.
interface Lock { release(): Promise<void> }
interface Nav { wakeLock?: { request(type: 'screen'): Promise<Lock> } }

export function createWakeLock(nav: Nav) {
    let held: Lock | null = null
    let pending = false
    let ended = false
    return {
        /** Ask for the lock unless one is held or on its way. */
        acquire() {
            if (ended || held || pending || !nav.wakeLock) return
            pending = true
            nav.wakeLock.request('screen').then(l => {
                pending = false
                if (ended) void l.release().catch(() => {})
                else held = l
            }, () => { pending = false })
        },
        /** The page came back: the system drops the lock while hidden, so forget it and ask again. */
        released() { held = null },
        release() {
            ended = true
            const l = held
            held = null
            void l?.release().catch(() => {})
        },
    }
}
