import {useState} from 'react'
import {GPX_APPS} from '../day/gpxApps'
import {shortcutUrl} from '../day/shortcut'
import {format, useLang} from '../i18n'
import {isIos} from '../offline/install'
import {Fold} from '../ui/Fold'
import {ChevronIcon} from '../ui/icons'
import {ListGroup} from '../ui/List'

/** The row that says where a GPX file comes from: closed, it is only the question. */
export function GpxHelpRow({open, onOpen, menu = null}: {
    open: boolean; onOpen: (open: boolean) => void;
    /** Whose Share menu can hand a day over here. */
    menu?: 'android' | 'ios' | null;
}) {
    const {t} = useLang();
    return (
        <div data-testid="gpx-help">
            <ListGroup>
                <button type="button" aria-expanded={open} onClick={() => onOpen(!open)}
                        className="w-full min-h-[44px] flex items-center gap-3 px-4 py-2 text-left text-ink active:bg-separator focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
                    <span className="flex-1 min-w-0 break-words text-body font-semibold">{t('gpx.how')}</span>
                    <span className={`shrink-0 text-ink-3 turns flex items-center ${open ? 'rotate-90' : ''}`}><ChevronIcon size={18}/></span>
                </button>
                <Fold open={open} className="divide-y divide-separator">
                <p className="m-0 px-4 py-3 text-body text-ink">{t('gpx.need')}</p>
                {menu && (
                    <div className="flex flex-col px-4 py-3">
                        <h3 className="m-0 text-body font-semibold">{t(menu === 'ios' ? 'gpx.iosMenu' : 'gpx.shareMenu')}</h3>
                        <p className="m-0 mt-1 text-body text-ink-2">{t(menu === 'ios' ? 'gpx.iosMenuHow' : 'gpx.shareMenuHow')}</p>
                    </div>
                )}
                {GPX_APPS.map(app => (
                    <div key={app.name} className="flex flex-col px-4 pt-3 pb-1">
                        <h3 className="m-0 text-body font-semibold">{app.name}</h3>
                        <p className="m-0 mt-1 text-body text-ink-2">{t(app.steps)}</p>
                        <a href={app.help} target="_blank" rel="noreferrer" className="self-start min-h-[44px] flex items-center text-body font-semibold text-accent-text">{format(t('gpx.page'), {app: app.name})}</a>
                    </div>
                ))}
                <p className="m-0 px-4 py-3 text-body text-ink-2">{t('gpx.other')}</p>
                </Fold>
            </ListGroup>
        </div>
    );
}

export default function GpxHelp() {
    const [open, setOpen] = useState(false);
    const menu = /Android/.test(navigator.userAgent) ? 'android' : shortcutUrl() && isIos(navigator) ? 'ios' : null;
    return <GpxHelpRow open={open} onOpen={setOpen} menu={menu}/>;
}
