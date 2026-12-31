import type {ReactNode} from 'react'
import {format, StringKey, useLang} from '../i18n'
import {HelpIcon, HomeIcon, InfoIcon, LanguageIcon, LinkIcon, MailIcon, OfflineIcon, UpdateIcon} from '../ui/icons'
import {ListGroup, ListRow} from '../ui/List'
import BottomSheet from './BottomSheet'
import {useBackClose} from './useBackClose'

export type MoreRowId = 'home' | 'offline' | 'link' | 'update' | 'language' | 'tour' | 'contact' | 'about';

/** The rows More offers, in order. Route, day, friends and account have their own buttons now. */
export function moreRows({routes}: {routes: boolean; live: boolean; day?: boolean; owner?: boolean}): MoreRowId[] {
    return [...routes ? ['home' as const] : [], 'link', 'offline', 'update', 'language', 'tour', 'contact', 'about'];
}

/** What the Offline row shows: the size of everything saved on this phone, or that nothing is. */
export function offlineRowValue(records: {bytes: number}[], t: (k: 'more.notSaved' | 'more.savedMb') => string): string {
    if (records.length === 0) return t('more.notSaved');
    const bytes = records.reduce((n, r) => n + r.bytes, 0);
    return format(t('more.savedMb'), {mb: Math.max(1, Math.round(bytes / 1e6))});
}

const LABEL: Record<MoreRowId, StringKey> = {
    home: 'home.more', offline: 'more.offline', link: 'more.link', update: 'more.update', language: 'more.language', tour: 'more.tour', contact: 'more.contact', about: 'more.about',
};
const ICON: Record<MoreRowId, ReactNode> = {
    home: <HomeIcon/>, offline: <OfflineIcon/>, link: <LinkIcon/>, update: <UpdateIcon/>, language: <LanguageIcon/>, tour: <HelpIcon/>, contact: <MailIcon/>, about: <InfoIcon/>,
};

interface MoreSheetProps {
    open: boolean;
    onClose: () => void;
    rows: MoreRowId[];
    /** Shown beside Offline maps, e.g. "Not saved". */
    offlineValue?: string;
    onRow: (id: MoreRowId) => void;
}

/** Everything that is not the map itself, one list. Choosing a row opens its sheet in More's place. */
export default function MoreSheet({open, onClose, rows, offlineValue, onRow}: MoreSheetProps) {
    const {t, lang, setLang} = useLang();
    useBackClose(open, onClose);
    return (
        <BottomSheet open={open} onClose={onClose} title={t('more.title')}>
            <ListGroup>
                {rows.map(id => (
                    <ListRow key={id} testId={`more-${id}`} icon={ICON[id]} title={t(LABEL[id])}
                             value={id === 'language' ? (lang === 'hu' ? 'Magyar' : 'English') : id === 'offline' ? offlineValue : undefined}
                             chevron={id !== 'language' && id !== 'update' && id !== 'tour'}
                             onClick={id === 'language' ? () => setLang(lang === 'hu' ? 'en' : 'hu') : () => onRow(id)}/>
                ))}
            </ListGroup>
        </BottomSheet>
    );
}
