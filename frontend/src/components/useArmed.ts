import {useEffect, useState} from 'react'
import {CLEAR_CONFIRM_MS, armed, expire, tapClear} from '../live/clearConfirm'

/** A button that ends something: the first tap asks, the second does it, and it goes back by itself after 4 s.
 *  `key` says what would end: when that changes, the question is over. */
export function useArmed(key: string, end: () => void): {asking: boolean; tap: () => void} {
    const [state, setState] = useState<string | null>(null);
    const asking = armed(state, key);
    useEffect(() => {
        if (!asking) return;
        const id = setTimeout(() => setState(expire()), CLEAR_CONFIRM_MS);
        return () => clearTimeout(id);
    }, [asking, key]);
    const tap = () => {
        const r = tapClear(asking ? state : null, key);
        setState(r.state);
        if (r.clear) end();
    };
    return {asking, tap};
}
