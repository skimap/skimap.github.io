import {useEffect, useState} from 'react'
import {useLang} from '../i18n'
import {isOffline, subscribeOffline} from '../offline/status'
import type {AreaRecord} from '../offline/store'

export type OfflineView = 'saved' | 'unsaved' | 'far';

/** What the phone has of the place on the screen: `far` when the map shows countries, not a ski area. A save from before
 *  the boxes were kept could be anywhere, so nothing is said to be missing beside one. */
export function offlineView(records: AreaRecord[], lat: number, lon: number, zoom: number): OfflineView {
    if (zoom < 10) return 'far';
    const whole = records.filter(r => r.complete || r.previousManifest);
    if (whole.some(r => !r.bbox)) return 'saved';
    return whole.some(({bbox: [w, s, e, n] = [0, 0, 0, 0]}) => lon >= w && lon <= e && lat >= s && lat <= n) ? 'saved' : 'unsaved';
}

/** True while the app has no network. */
export function useOffline(): boolean {
    const [offline, setOffline] = useState(isOffline);
    useEffect(() => {
        setOffline(isOffline());
        return subscribeOffline(setOffline);
    }, []);
    return offline;
}

/** The status line's offline body; a tap opens the offline maps sheet. */
export default function OfflineChip({onClick, view = 'saved'}: { onClick: () => void; view?: OfflineView }) {
    const {t} = useLang();
    return (
        <button type="button" onClick={onClick} data-testid="offline-chip"
                className="w-full min-h-[44px] px-3 flex items-center gap-2 text-left text-subhead font-semibold text-ink active:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
            <span aria-hidden="true" className="shrink-0 w-2 h-2 rounded-full bg-ink-3"/>
            <span className="min-w-0 line-clamp-2 break-words">{t(view === 'unsaved' ? 'offline.chipUnsaved' : view === 'far' ? 'offline.chipPlain' : 'offline.chip')}</span>
        </button>
    );
}
