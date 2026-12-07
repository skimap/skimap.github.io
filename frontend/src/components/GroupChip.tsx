import {useEffect, useState} from 'react'
import {format, useLang} from '../i18n'
import {isOffline, subscribeOffline} from '../offline/status'

/** Shown while a group is shared: how many friends are on the map, or that the group is offline.
 * It sits under the offline chip when that shows, so the two never overlap. A tap opens the group sheet. */
export default function GroupChip({status, count, onClick}: { status: 'sharing' | 'offline'; count: number; onClick: () => void }) {
    const {t} = useLang();
    const [offline, setOffline] = useState(isOffline);
    useEffect(() => {
        setOffline(isOffline());
        return subscribeOffline(setOffline);
    }, []);
    const top = offline ? 'top-[152px] sm:top-[100px]' : 'top-[112px] sm:top-[60px]';
    return (
        <button type="button" onClick={onClick} data-testid="group-chip"
                className={`absolute ${top} left-2 z-[1000] h-8 px-3 rounded-full text-white text-[13px] border-none cursor-pointer shadow-md ${status === 'sharing' ? 'bg-[#1d73d8]' : 'bg-gray-800'}`}>
            {status === 'sharing' ? format(t('live.sharingWith'), {n: count}) : t('live.offline')}
        </button>
    );
}
