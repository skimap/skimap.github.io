import {useLang} from '../i18n'
import {fromHere, urgent} from '../home/words'
import type {Answer} from '../home/useLeave'
import {Button} from '../ui/Button'
import {HomeIcon} from '../ui/icons'

/** On the card of a place: when to leave from there for home, and, with `onHere`, that they are staying there. */
export default function HomeRow({answer, onHere, onRemove}: {answer: Answer | null; onHere?: () => void; onRemove?: () => void}) {
    const {t} = useLang(), at = answer?.kind === 'home', text = at ? t('home.isHome') : fromHere(answer, t), how = urgent(answer)
    const act = at ? onRemove : onHere
    if (!text && !act) return null
    return (
        <div data-testid="home-row" className="flex flex-wrap items-center gap-x-3 gap-y-1 min-h-[44px] py-1">
            {text && <p className={`m-0 flex-1 basis-[160px] min-w-0 flex items-center gap-2 text-callout font-semibold tabular-nums ${how === 'bad' ? 'text-danger' : how === 'soon' ? 'text-warn' : 'text-ink'}`}>
                <span className="shrink-0"><HomeIcon size={20}/></span>{text}</p>}
            {act && <Button variant="secondary" small className={`shrink-0 inline-flex items-center gap-2 ${text ? '' : 'w-full justify-center'}`} onClick={act}>
                {!text && <HomeIcon size={20}/>}{t(at ? 'home.remove' : 'home.here')}</Button>}
        </div>
    )
}
