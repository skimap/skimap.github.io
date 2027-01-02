import {countKey, format, useLang} from '../i18n'
import type {Resort} from '../resort/resorts'
import {placeName} from '../resort/places'
import type {MissingPicture} from '../resort/useMissingPicture'
import type {Status} from '../status/useStatus'
import {Button} from '../ui/Button'
import BottomSheet from './BottomSheet'
import ResortSigns, {forgetBoards, type SignActions} from './ResortSigns'
import ResortWeather, {type WeatherUrls} from './ResortWeather'
import SuggestName from './SuggestName'
import {useBackClose} from './useBackClose'

/** The picture that asks for the slopes nobody has recorded: made with a tap, looked at, and then shared. */
function Picture({name, n, picture}: {name: string; n: number; picture: MissingPicture}) {
    const {t} = useLang()
    if (!picture.url) return <Button variant="plain" small className="!px-0 text-left" disabled={picture.busy} onClick={picture.onMake}>{t(picture.busy ? 'areas.making' : 'resort.makePicture')}</Button>
    return <div className="self-stretch mb-2">
        <img src={picture.url} alt={format(t('resort.pictureOf'), {name, title: format(t(countKey(n, 'resort.missingOne', 'resort.missing')), {n})})} className="block w-full mt-3 rounded-btn border border-separator"/>
        <Button variant="secondary" full className="mt-3" onClick={picture.onShare}>{t('areas.share')}</Button>
    </div>
}

/** For the names people suggest; absent while the day server is off. */
interface Suggest { token: string | null; onNeedSignIn: () => void }

/** What is known of one ski area: the weather, its lifts and slopes as signs, and where the reports are from. */
export function ResortBody({resort, onRun, onSpot, onLift, onEmbed, picture, suggest, weather, onOwnWeather, status}: {
    resort: Resort; onEmbed?: () => void; picture?: MissingPicture; suggest?: Suggest; weather?: WeatherUrls; onOwnWeather?: () => void; status?: Pick<Status, 'here' | 'now'>;
} & SignActions) {
    const {t} = useLang()
    const missing = resort.missing?.length ?? 0
    return <>
        {weather && <ResortWeather resort={resort} urls={weather} onOwnWeather={onOwnWeather}/>}
        <ResortSigns resort={resort} status={status} onRun={onRun} onSpot={onSpot} onLift={onLift}/>
        {resort.estimated && <div className="px-4" data-testid="resort-estimated">
            <p className="m-0 text-callout font-semibold">{format(t(countKey(resort.runs.length, 'place.countOne', 'place.count')), {n: resort.runs.length})}</p>
            <p className="m-0 mt-0.5 text-subhead text-ink-2">{t('place.note')}</p>
        </div>}
        {suggest && resort.unnamed && <SuggestName {...suggest} place={{area: resort.id, lat: resort.unnamed[0], lon: resort.unnamed[1],
            near: [resort.name || resort.near || t('offline.unnamed'), resort.country].filter(Boolean).join(', ')}}/>}
        <div className="flex flex-col items-start px-4">
            {missing > 0 && picture && <Picture name={resort.name} n={missing} picture={picture}/>}
            {onEmbed && <Button variant="plain" small className="!px-0" onClick={onEmbed}>{t('resort.embed')}</Button>}
        </div>
    </>
}

/** The page of a ski area. "Show on the map" opens a slope's or a lift's card over it, and Back returns here. */
export default function ResortSheet({resort, onClose, onRun, onSpot, onLift, onShare, onEmbed, onAddDay, picture, suggest, weather, onOwnWeather, status}: {
    resort: Resort | null; onClose: () => void; onShare: () => void;
    /** Opens the code that shows this area's map on another site. */
    onEmbed: () => void;
    /** Absent while the day server is off. */
    onAddDay?: () => void;
    picture?: MissingPicture;
    suggest?: Suggest;
    /** Absent where the map's files do not say where the areas are. */
    weather?: WeatherUrls;
    /** The check of our own weather server was tapped. */
    onOwnWeather?: () => void;
    /** What is open there (status/useStatus.ts). */
    status?: Pick<Status, 'here' | 'now'>;
} & SignActions) {
    const {t} = useLang()
    const close = () => { forgetBoards(); onClose() }
    useBackClose(resort !== null, close)
    return (
        <BottomSheet open={resort !== null} onClose={close} title={resort ? placeName(resort, t) : ''} size="resizable" memory={resort ? `resort:${resort.slug}` : undefined}
                     footer={<div className="flex gap-2 [&>button]:px-2">
                         <Button variant="secondary" onClick={onShare}>{t('resort.share')}</Button>
                         {onAddDay && <Button className="flex-1" onClick={onAddDay}>{t('resort.addDay')}</Button>}
                     </div>}>
            <div className="flex flex-col gap-3 pb-3" data-testid="resort-sheet">
                {resort && <ResortBody key={resort.slug} resort={resort} onRun={onRun} onSpot={onSpot} onLift={onLift} onEmbed={onEmbed} picture={picture} suggest={suggest} weather={weather} onOwnWeather={onOwnWeather} status={status}/>}
            </div>
        </BottomSheet>
    )
}
