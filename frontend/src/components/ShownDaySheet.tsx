import {dayStats, type DayNumbers, type ShownDay} from '../day/dayPicture'
import type {DayStop} from '../day/client'
import {dayText} from '../day/daysModel'
import {useLang} from '../i18n'
import {Button} from '../ui/Button'
import {StatTile} from '../ui/StatTile'
import BottomSheet from './BottomSheet'
import DayStops from './DayStops'
import {useBackClose} from './useBackClose'

/** The four numbers; dashes in the same places until the track has arrived. */
export function ShownDayBody({day, numbers}: {day: ShownDay; numbers: DayNumbers | null}) {
    const {lang} = useLang();
    const stats = dayStats(day, numbers ?? {descents: 0, totalDrop: 0, steepest: 0}, lang);
    return (
        <div data-testid="shown-day" aria-busy={numbers === null} className="grid grid-cols-2 gap-2.5 pb-3">
            {stats.map(s => <StatTile key={s.label} label={s.label} value={numbers ? s.value : '–'} unit={numbers ? s.unit : undefined}/>)}
        </div>
    );
}

/** One of the person's own days, over the map that shows its track. Closing it leaves the track. */
export default function ShownDaySheet({day, numbers, stops, open, onClose, onShare, busy}: {
    day: ShownDay; numbers: DayNumbers | null; /** undefined: on their way, null: none to show. */ stops: DayStop[] | null | undefined; open: boolean; onClose: () => void; onShare: () => void;
    /** The picture is being made. */
    busy: boolean;
}) {
    const {t, lang} = useLang();
    useBackClose(open, onClose);
    return (
        <BottomSheet open={open} onClose={onClose} title={day.resort ?? t('day.preview')} subtitle={dayText(day, lang)}
                     footer={<Button full disabled={busy || !numbers} onClick={onShare}>{t(busy ? 'areas.making' : 'areas.share')}</Button>}>
            <ShownDayBody day={day} numbers={numbers}/>
            {stops !== null && <DayStops key={day.id} stops={stops}/>}
        </BottomSheet>
    );
}
