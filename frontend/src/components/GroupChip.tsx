import {useEffect, useState} from 'react'
import {format, useLang} from '../i18n'
import {isOffline, subscribeOffline} from '../offline/status'

/** Shown while a group is shared: how many friends are on the map, or that the group is offline.
 * It sits under the offline chip when that shows, so the two never overlap. A tap opens the group sheet. */
export default function GroupChip({status, count, noPosition, meet, onClick}: { status: 'sharing' | 'offline'; count: number; noPosition: boolean; meet?: { min: number | null } | null; onClick: () => void }) {
    const {t} = useLang();
    const [offline, setOffline] = useState(isOffline);
    useEffect(() => {
        setOffline(isOffline());
        return subscribeOffline(setOffline);
    }, []);
    const top = offline ? 'top-[calc(152px+env(safe-area-inset-top))] sm:top-[calc(100px+env(safe-area-inset-top))]' : 'top-[calc(112px+env(safe-area-inset-top))] sm:top-[calc(60px+env(safe-area-inset-top))]';
    return (
        <button type="button" onClick={onClick} data-testid="group-chip"
                className={`absolute ${top} left-2 z-[1000] h-8 px-3 rounded-full text-white text-[13px] border-none cursor-pointer shadow-md ${status !== 'sharing' ? 'bg-gray-800' : noPosition ? 'bg-[#8a5a00]' : 'bg-[#1d73d8]'}`}>
            {status !== 'sharing' ? t('live.offline') : noPosition ? t('live.noPosition') : meet ? (meet.min === null ? t('meet.untitled') : format(t('meet.chip'), {min: meet.min})) : format(t('live.sharingWith'), {n: count})}
        </button>
    );
}
