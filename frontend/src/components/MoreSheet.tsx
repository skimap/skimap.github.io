import type {ReactNode} from 'react'
import {format, StringKey, useLang} from '../i18n'
import {FlagIcon, InfoIcon, GroupIcon, LanguageIcon, LinkIcon, OfflineIcon, PersonIcon, RouteIcon, UploadIcon} from '../ui/icons'
import {ListGroup, ListRow} from '../ui/List'
import BottomSheet from './BottomSheet'
import {useBackClose} from './useBackClose'

export type MoreRowId = 'route' | 'day' | 'account' | 'reports' | 'group' | 'offline' | 'link' | 'language' | 'about';

/** The rows More offers, in order: routing, adding a day and the live group only where the site has them. */
export function moreRows(o: {routes: boolean; live: boolean; day?: boolean; owner?: boolean}): MoreRowId[] {
    return [...(o.routes ? ['route' as const] : []), ...(o.day ? ['day' as const, 'account' as const] : []), ...(o.day && o.owner ? ['reports' as const] : []), ...(o.live ? ['group' as const] : []), 'offline', 'link', 'language', 'about'];
}

/** What the Offline row shows: the size of everything saved on this phone, or that nothing is. */
export function offlineRowValue(records: {bytes: number}[], t: (k: 'more.notSaved' | 'more.savedMb') => string): string {
    if (records.length === 0) return t('more.notSaved');
    const bytes = records.reduce((n, r) => n + r.bytes, 0);
    return format(t('more.savedMb'), {mb: Math.max(1, Math.round(bytes / 1e6))});
}

const LABEL: Record<MoreRowId, StringKey> = {
    route: 'more.route', day: 'more.day', account: 'more.account', reports: 'more.reports', group: 'more.group', offline: 'more.offline', link: 'more.link', language: 'more.language', about: 'more.about',
};
const ICON: Record<MoreRowId, ReactNode> = {
    route: <RouteIcon/>, day: <UploadIcon/>, account: <PersonIcon/>, reports: <FlagIcon/>, group: <GroupIcon/>, offline: <OfflineIcon/>, link: <LinkIcon/>, language: <LanguageIcon/>, about: <InfoIcon/>,
};

interface MoreSheetProps {
    open: boolean;
    onClose: () => void;
    rows: MoreRowId[];
    /** Shown beside Group, e.g. "Sharing". */
    groupValue?: string;
    /** Shown beside Offline maps, e.g. "Not saved". */
    offlineValue?: string;
    /** Shown beside Reports (owner only): how many reported items wait. */
    reportsValue?: string;
    /** Shown beside Account: "Owner", "Signed in" or "Sign in". */
    accountValue?: string;
    onRow: (id: MoreRowId) => void;
}

/** Everything that is not the map itself, one list. Choosing a row opens its sheet in More's place. */
export default function MoreSheet({open, onClose, rows, groupValue, offlineValue, reportsValue, accountValue, onRow}: MoreSheetProps) {
    const {t, lang, setLang} = useLang();
    useBackClose(open, onClose);
    return (
        <BottomSheet open={open} onClose={onClose} title={t('more.title')}>
            <ListGroup>
                {rows.map(id => (
                    <ListRow key={id} testId={`more-${id}`} icon={ICON[id]} title={t(LABEL[id])}
                             value={id === 'language' ? (lang === 'hu' ? 'Magyar' : 'English') : id === 'group' ? groupValue : id === 'offline' ? offlineValue : id === 'reports' ? reportsValue : id === 'account' ? accountValue : undefined}
                             chevron={id !== 'language'}
                             onClick={id === 'language' ? () => setLang(lang === 'hu' ? 'en' : 'hu') : () => onRow(id)}/>
                ))}
            </ListGroup>
        </BottomSheet>
    );
}
