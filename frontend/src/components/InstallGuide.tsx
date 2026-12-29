import {useRef, useState, type ReactNode} from 'react'
import type {StringKey} from '../i18n'
import {Fold} from '../ui/Fold'
import {AddSquareIcon, ChevronIcon, MoreIcon, ShareIcon} from '../ui/icons'
import {ListGroup} from '../ui/List'
import {reducedMotion} from '../ui/motion'

/** What to tap, in order, with the buttons as the iPhone draws them. */
const STEPS: {text: StringKey; icons?: ReactNode}[] = [
    {text: 'install.open'},
    {text: 'install.share', icons: <><MoreIcon size={20}/><ShareIcon size={20}/></>},
    {text: 'install.add', icons: <AddSquareIcon size={20}/>},
    {text: 'install.confirm'},
    {text: 'install.save'},
];

interface RowProps { open: boolean; onOpen: (open: boolean) => void; onOpened?: () => void; t: (k: StringKey) => string }

/** How to put the site on the Home Screen of an iPhone or iPad: closed, it is the reason and the row's title. */
export function InstallGuideRow({open, onOpen, onOpened, t}: RowProps) {
    return (
        <div data-testid="install-guide">
            <p className="m-0 mb-2 text-subhead text-ink-2">{t('install.why')}</p>
            <ListGroup>
                <button type="button" aria-expanded={open} onClick={() => onOpen(!open)}
                        className="w-full min-h-[44px] flex items-center gap-3 px-4 py-2 text-left text-ink active:bg-separator focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
                    <span className="flex-1 min-w-0 break-words text-body font-semibold">{t('install.title')}</span>
                    <span className={`shrink-0 text-ink-3 turns flex items-center ${open ? 'rotate-90' : ''}`}><ChevronIcon size={18}/></span>
                </button>
                <Fold open={open} onOpen={onOpened} className="divide-y divide-separator">
                    <ol className="list-none m-0 px-4 py-3 flex flex-col gap-3 text-body text-ink">
                        {STEPS.map(({text, icons}, i) => (
                            <li key={text} className="flex items-start gap-3">
                                <span className="shrink-0 w-4 font-semibold tabular-nums">{i + 1}.</span>
                                <span className="flex-1 min-w-0 break-words">{t(text)}</span>
                                {icons && <span className="shrink-0 flex gap-2 pt-px text-accent-text">{icons}</span>}
                            </li>
                        ))}
                    </ol>
                    <p className="m-0 px-4 py-3 text-body text-ink">{t('install.again')}</p>
                </Fold>
            </ListGroup>
        </div>
    );
}

export default function InstallGuide({t}: Pick<RowProps, 't'>) {
    const [open, setOpen] = useState(false);
    const box = useRef<HTMLDivElement>(null);
    // The guide is the last thing in the sheet: without this its steps would open below the edge of the screen.
    const show = () => box.current?.scrollIntoView?.({block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth'});
    return <div ref={box}><InstallGuideRow open={open} onOpen={setOpen} onOpened={show} t={t}/></div>;
}
