import {useEffect, useState} from 'react'
import {useLang} from '../i18n'
import {isOffline, subscribeOffline} from '../offline/status'

/** Shown under the top bar while the app has no network; a tap opens the offline maps sheet. */
export default function OfflineChip({onClick}: { onClick: () => void }) {
    const {t} = useLang();
    const [offline, setOffline] = useState(isOffline);
    useEffect(() => {
        setOffline(isOffline());
        return subscribeOffline(setOffline);
    }, []);
    if (!offline) return null;
    return (
        <button type="button" onClick={onClick} data-testid="offline-chip"
                className="absolute top-[112px] sm:top-[60px] left-2 z-[1000] h-8 px-3 rounded-full bg-gray-800 text-white text-[13px] border-none cursor-pointer shadow-md">
            {t('offline.chip')}
        </button>
    );
}
