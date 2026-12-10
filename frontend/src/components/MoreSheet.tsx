import type {ReactNode} from 'react'
import {StringKey, useLang} from '../i18n'
import {InfoIcon, GroupIcon, LanguageIcon, LinkIcon, OfflineIcon, RouteIcon} from '../ui/icons'
import {ListGroup, ListRow} from '../ui/List'
import BottomSheet from './BottomSheet'
import {useBackClose} from './useBackClose'

export type MoreRowId = 'route' | 'group' | 'offline' | 'link' | 'language' | 'about';

/** The rows More offers, in order: routing and the live group only where the site has them. */
export function moreRows(o: {routes: boolean; live: boolean}): MoreRowId[] {
    return [...(o.routes ? ['route' as const] : []), ...(o.live ? ['group' as const] : []), 'offline', 'link', 'language', 'about'];
}

const LABEL: Record<MoreRowId, StringKey> = {
    route: 'more.route', group: 'more.group', offline: 'more.offline', link: 'more.link', language: 'more.language', about: 'more.about',
};
const ICON: Record<MoreRowId, ReactNode> = {
    route: <RouteIcon/>, group: <GroupIcon/>, offline: <OfflineIcon/>, link: <LinkIcon/>, language: <LanguageIcon/>, about: <InfoIcon/>,
};

interface MoreSheetProps {
    open: boolean;
    onClose: () => void;
    rows: MoreRowId[];
    /** Shown beside Group, e.g. "Sharing". */
    groupValue?: string;
    /** Shown beside Offline maps, e.g. "Not saved". */
    offlineValue?: string;
    onRow: (id: MoreRowId) => void;
}

/** Everything that is not the map itself, one list. Choosing a row opens its sheet in More's place. */
export default function MoreSheet({open, onClose, rows, groupValue, offlineValue, onRow}: MoreSheetProps) {
    const {t, lang, setLang} = useLang();
    useBackClose(open, onClose);
    return (
        <BottomSheet open={open} onClose={onClose} title={t('more.title')}>
            <ListGroup>
                {rows.map(id => (
                    <ListRow key={id} testId={`more-${id}`} icon={ICON[id]} title={t(LABEL[id])}
                             value={id === 'language' ? (lang === 'hu' ? 'Magyar' : 'English') : id === 'group' ? groupValue : id === 'offline' ? offlineValue : undefined}
                             chevron={id !== 'language'}
                             onClick={id === 'language' ? () => setLang(lang === 'hu' ? 'en' : 'hu') : () => onRow(id)}/>
                ))}
            </ListGroup>
        </BottomSheet>
    );
}
