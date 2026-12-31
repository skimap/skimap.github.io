import {useLang} from '../i18n'
import {buttonText, headline, urgent} from '../home/words'
import type {Answer} from '../home/useLeave'
import {HomeIcon} from '../ui/icons'

const LOOK = {soon: 'bg-warn text-surface', bad: 'bg-danger text-on-danger'}

/** Under the location button: when to leave for home from where the person is. Orange half an hour before, then red. */
export default function HomeButton({answer, onClick}: {answer: Answer | null; onClick: () => void}) {
    const {t} = useLang(), text = buttonText(answer, t), how = urgent(answer), says = headline(answer, t)
    return (
        <button type="button" data-testid="home-button" data-state={how ?? 'calm'} aria-label={says} title={says} onClick={onClick}
                className={`press pointer-events-auto shrink-0 min-w-11 h-11 rounded-btn shadow-control flex items-center justify-center gap-1 whitespace-nowrap text-subhead font-semibold tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text ${text ? 'px-2' : ''} ${how ? LOOK[how] : 'glass text-ink active:bg-surface-2'}`}>
            <HomeIcon size={20}/>{text && <span>{text}</span>}
        </button>
    )
}
