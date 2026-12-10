import {format, useLang} from '../i18n'
import type {Banner} from '../live/meetLogic'
import {Button, IconButton} from '../ui/Button'
import {CloseIcon} from '../ui/icons'

/** The status line's meeting-point body: a meeting point was set or moved. Names and labels are text nodes, never HTML. */
export default function MeetBanner({banner, onRoute, onDismiss}: { banner: Banner; onRoute?: () => void; onDismiss: () => void }) {
    const {t} = useLang();
    const label = banner.label || t('meet.untitled');
    const text = banner.kind === 'moved' ? t('meet.moved') : format(t('meet.banner'), {name: banner.name, label});
    return (
        <div role="status" data-testid="meet-banner" className="w-full min-w-0 flex items-center gap-1 pl-3">
            <span className="flex-1 min-w-0 text-subhead font-semibold text-ink line-clamp-2 break-words">{text}</span>
            {onRoute && <Button variant="plain" small onClick={onRoute} className="shrink-0 px-2">{t('meet.routeMe')}</Button>}
            <IconButton label={t('pin.close')} variant="map" onClick={onDismiss}><CloseIcon size={18}/></IconButton>
        </div>
    );
}
