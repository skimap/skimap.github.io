import {useEffect, useState} from 'react'
import {useLang} from '../i18n'
import {isOffline, subscribeOffline} from '../offline/status'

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
export default function OfflineChip({onClick}: { onClick: () => void }) {
    const {t} = useLang();
    return (
        <button type="button" onClick={onClick} data-testid="offline-chip"
                className="w-full min-h-[44px] px-3 flex items-center gap-2 text-left text-subhead font-semibold text-ink active:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
            <span aria-hidden="true" className="shrink-0 w-2 h-2 rounded-full bg-ink-3"/>
            <span className="min-w-0 line-clamp-2 break-words">{t('offline.chip')}</span>
        </button>
    );
}
