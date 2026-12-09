import {useEffect, useState} from 'react'
import {format, useLang} from '../i18n'
import {isOffline, subscribeOffline} from '../offline/status'
import type {Banner} from '../live/meetLogic'

/** One row below the group chip, which itself sits under the offline chip when that shows. */
export function bannerTop(offline: boolean): string {
    return offline
        ? 'top-[calc(192px+env(safe-area-inset-top))] sm:top-[calc(140px+env(safe-area-inset-top))]'
        : 'top-[calc(152px+env(safe-area-inset-top))] sm:top-[calc(100px+env(safe-area-inset-top))]';
}

/** Tells the group a meeting point was set or moved. Names and labels are text nodes, never HTML. */
export default function MeetBanner({banner, onRoute, onDismiss}: { banner: Banner; onRoute?: () => void; onDismiss: () => void }) {
    const {t} = useLang();
    const [offline, setOffline] = useState(isOffline);
    useEffect(() => {
        setOffline(isOffline());
        return subscribeOffline(setOffline);
    }, []);
    const label = banner.label || t('meet.untitled');
    const text = banner.kind === 'moved' ? t('meet.moved') : format(t('meet.banner'), {name: banner.name, label});
    return (
        <div role="status" data-testid="meet-banner"
             className={`absolute ${bannerTop(offline)} left-2 right-2 sm:right-auto sm:w-[380px] z-[1000] flex items-center gap-2 pl-3 pr-1 py-1 rounded-xl bg-white shadow-md text-[#141a26]`}>
            <span className="flex-1 min-w-0 text-sm font-semibold line-clamp-2 break-words">{text}</span>
            {onRoute && (
                <button type="button" onClick={onRoute}
                        className="shrink-0 min-h-11 px-3 rounded-xl border-none text-[15px] font-semibold cursor-pointer bg-[#1d73d8] text-white">
                    {t('meet.routeMe')}
                </button>
            )}
            <button type="button" onClick={onDismiss} aria-label={t('pin.close')}
                    className="shrink-0 w-11 h-11 rounded-xl border-none bg-transparent text-xl cursor-pointer text-[#4a5263]">
                ×
            </button>
        </div>
    );
}
