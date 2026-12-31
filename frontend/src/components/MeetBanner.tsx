import {format, useLang} from '../i18n'
import type {Banner} from '../live/meetLogic'
import {Button, IconButton} from '../ui/Button'
import {CloseIcon} from '../ui/icons'

/** The status line's meeting-point body: a meeting point was set or moved. Names and labels are text nodes, never HTML. */
export default function MeetBanner({banner, onRoute, onChoose, onDismiss}: { banner: Banner; onRoute?: () => void; /** The group splits up: choose a way. */ onChoose?: () => void; onDismiss: () => void }) {
    const {t} = useLang();
    const label = banner.label || t('meet.untitled');
    const text = banner.kind === 'split' ? format(t('split.from'), {name: banner.name, place: label}) : banner.kind === 'moved' ? t('meet.moved') : format(t('meet.banner'), {name: banner.name, label});
    return (
        <div role="status" data-testid="meet-banner" className="w-full min-w-0 flex flex-col pl-3">
            <span data-testid="meet-banner-text" className="w-full min-w-0 pt-2 pr-3 text-subhead font-semibold text-ink line-clamp-3 break-words">{text}</span>
            <div className="flex items-center justify-between gap-1">
                {banner.kind === 'split' && onChoose ? <Button variant="plain" small onClick={onChoose} className="shrink-0">{t('split.choose')}</Button>
                    : onRoute ? <Button variant="plain" small onClick={onRoute} className="shrink-0">{t('meet.routeMe')}</Button> : <span/>}
                <IconButton label={t('pin.close')} variant="map" onClick={onDismiss}><CloseIcon size={18}/></IconButton>
            </div>
        </div>
    );
}
