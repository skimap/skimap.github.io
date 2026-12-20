import type {ReactNode} from 'react'
import {format, StringKey, useLang} from '../i18n'
import {InfoIcon, LanguageIcon, LinkIcon, OfflineIcon} from '../ui/icons'
import {ListGroup, ListRow} from '../ui/List'
import BottomSheet from './BottomSheet'
import {useBackClose} from './useBackClose'

export type MoreRowId = 'offline' | 'link' | 'language' | 'about';

/** The rows More offers, in order. Route, day, friends and account have their own buttons now. */
export function moreRows(_: {routes: boolean; live: boolean; day?: boolean; owner?: boolean}): MoreRowId[] {
    return ['link', 'offline', 'language', 'about'];
}

/** What the Offline row shows: the size of everything saved on this phone, or that nothing is. */
export function offlineRowValue(records: {bytes: number}[], t: (k: 'more.notSaved' | 'more.savedMb') => string): string {
    if (records.length === 0) return t('more.notSaved');
    const bytes = records.reduce((n, r) => n + r.bytes, 0);
    return format(t('more.savedMb'), {mb: Math.max(1, Math.round(bytes / 1e6))});
}

const LABEL: Record<MoreRowId, StringKey> = {
    offline: 'more.offline', link: 'more.link', language: 'more.language', about: 'more.about',
};
const ICON: Record<MoreRowId, ReactNode> = {
    offline: <OfflineIcon/>, link: <LinkIcon/>, language: <LanguageIcon/>, about: <InfoIcon/>,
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
                             chevron={id !== 'language'}
                             onClick={id === 'language' ? () => setLang(lang === 'hu' ? 'en' : 'hu') : () => onRow(id)}/>
                ))}
            </ListGroup>
        </BottomSheet>
    );
}
