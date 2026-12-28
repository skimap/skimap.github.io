import {useLang} from '../i18n'
import {VerifiedIcon} from '../ui/icons'

/**
 * The mark of a forecast that our own weather server made; a tap explains it. The finger-sized area is laid over it
 * without taking room, and hangs on the nearest `relative` box around the text.
 */
export function OwnWeatherCheck({onTap}: { onTap?: () => void }) {
    const {t} = useLang();
    return <button type="button" data-testid="own-weather" onClick={onTap}
                   aria-label={t('sun.weather.own')} title={t('sun.weather.own')}
                   className="shrink-0 inline-block align-[-3px] text-ok before:block before:absolute before:w-11 before:h-11 before:-ml-3.5 before:-mt-3.5">
        <VerifiedIcon size={16}/>
    </button>;
}

/** A text with the mark right after its last word: a line never ends between the two. */
export function WithOwnWeather({text, onTap}: { text: string; onTap?: () => void }) {
    const last = text.lastIndexOf(' ') + 1;
    return <>{text.slice(0, last)}<span className="whitespace-nowrap">{text.slice(last)} <OwnWeatherCheck onTap={onTap}/></span></>;
}
