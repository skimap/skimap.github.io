import type {MyUpload} from '../day/client'
import type {MyArea, MyAreas} from '../day/myAreas'
import {countKey, format, useLang} from '../i18n'
import {Button} from '../ui/Button'
import {ListGroup, ListRow} from '../ui/List'
import BottomSheet from './BottomSheet'
import {useBackClose} from './useBackClose'

/** The way from the list of days to the map of all ski areas; only once a day has a known one. */
export function MyAreasButton({days, onClick}: {days: MyUpload[]; onClick: () => void}) {
    const {t} = useLang();
    const n = new Set(days.map(d => d.resort).filter(Boolean)).size;
    if (n === 0) return null;
    return <ListGroup><ListRow title={t('areas.title')} value={String(n)} chevron onClick={onClick} testId="my-areas-open"/></ListGroup>;
}

/** The totals and the list; a row flies to its area. */
export function MyAreasBody({mine, onArea}: {mine: MyAreas; onArea: (area: MyArea) => void}) {
    const {t, lang} = useLang();
    const num = (n: number) => Math.round(n).toLocaleString(lang === 'hu' ? 'hu-HU' : 'en-GB');
    const n = mine.areas.length;
    return <>
        <p className="m-0 text-callout font-semibold" data-testid="my-areas-totals">
            {num(n)} {t(countKey(n, 'areas.wordOne', 'areas.word'))} · {num(mine.days)} {t(countKey(mine.days, 'areas.dayWordOne', 'areas.dayWord'))} · {format(t('day.km'), {km: num(mine.km)})}
        </p>
        <ListGroup>
            {mine.areas.map(a => <ListRow key={a.name} title={a.name} value={`${format(t(countKey(a.days, 'areas.daysOne', 'areas.days')), {n: a.days})} · ${format(t('day.km'), {km: num(a.km)})}`}
                                          onClick={a.at ? () => onArea(a) : undefined}/>)}
        </ListGroup>
        {mine.unnamed > 0 && <p className="m-0 text-footnote text-ink-2">{format(t(countKey(mine.unnamed, 'areas.unnamedOne', 'areas.unnamed')), {n: mine.unnamed})}</p>}
    </>;
}

/** All the ski areas a person has skied in: the map behind shows them as dots, and the card can make a picture of it. */
export default function MyAreasSheet({mine, open, onClose, onArea, onShare, busy}: {
    mine: MyAreas | null; open: boolean; onClose: () => void; onArea: (area: MyArea) => void; onShare: () => void;
    /** The picture is being made. */
    busy: boolean;
}) {
    const {t} = useLang();
    useBackClose(open, onClose);
    return (
        <BottomSheet open={open} onClose={onClose} title={t('areas.title')} size="resizable" memory="areas"
                     footer={<Button full disabled={busy || !mine} onClick={onShare}>{t(busy ? 'areas.making' : 'areas.share')}</Button>}>
            <div className="flex flex-col gap-3 pb-3" data-testid="my-areas">
                {mine && <MyAreasBody mine={mine} onArea={onArea}/>}
            </div>
        </BottomSheet>
    );
}
