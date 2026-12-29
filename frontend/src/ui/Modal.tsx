import {Fragment, ReactNode, RefObject, useLayoutEffect, useRef} from 'react'
import {useLang} from '../i18n'
import {useBackClose} from '../components/useBackClose'
import {IconButton} from './Button'
import {CloseIcon} from './icons'
import {VALUE_TONE, type RowTone} from './List'
import {moves} from './sheetStage'
import {useMark} from './useMark'
import {useWindowFocus} from './useWindowFocus'
import {BIG_WINDOW, useWindowMotion} from './windows'

export interface ModalTab {
    id: string;
    label: string;
    icon?: ReactNode;
    /** Tabs with the same group stand together under its name; those without come first. */
    group?: string;
    /** At the end of the tab. With `dot` a dot stands for the text. */
    note?: { text: string; tone?: RowTone; dot?: boolean };
    href?: string;
}

interface ModalProps {
    open: boolean;
    onClose: () => void;
    title: string;
    /** A left column with the window's title and the tabs; the open tab's name then heads the rest. A tab with an href is a link that opens in a new tab. */
    tabs?: ModalTab[];
    /** Under the tabs, in the same column (a Sign out button). */
    tabsFooter?: ReactNode;
    activeTab?: string;
    onTab?: (id: string) => void;
    children?: ReactNode;
    testId: string;
}

const TAB = 'w-full min-h-[44px] px-3 py-1 flex items-center gap-3 rounded-btn text-left text-callout border-none cursor-pointer no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text';

/** A window over a dim scrim (from 640 px): 1200x800 clamped to the viewport. Focus is trapped
 * in it; Esc, Back, the X and a click on the scrim close it. */
export default function Modal({open, ...p}: ModalProps) {
    const win = useRef<HTMLDivElement>(null);
    useBackClose(open, p.onClose);
    useWindowFocus(open, win, p.onClose, true);
    return open ? <Window {...p} win={win}/> : null;
}

/** Another tab's content comes up a little as it fades in. */
function useNewPane(pane: RefObject<HTMLElement>, tab: string | undefined): void {
    const last = useRef(tab);
    useLayoutEffect(() => {
        if (last.current === tab) return;
        last.current = tab;
        if (moves()) pane.current?.animate([{opacity: 0, transform: 'translateY(8px)'}, {opacity: 1, transform: 'none'}], {duration: 260, easing: 'ease-out'});
    }, [pane, tab]);
}

function Window({win, onClose, title, tabs, tabsFooter, activeTab, onTab, children, testId}: Omit<ModalProps, 'open'> & {win: RefObject<HTMLDivElement>}) {
    const {t} = useLang();
    const all = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null), pane = useRef<HTMLDivElement>(null);
    useWindowMotion(all, BIG_WINDOW);
    useMark(list, activeTab ?? null);
    useNewPane(pane, activeTab);
    const shown = tabs?.find(tab => tab.id === activeTab);
    const tabRow = (tab: ModalTab) => {
        const on = tab.id === activeTab;
        const inner = (
            <>
                {tab.icon && <span className={`shrink-0 flex items-center ${on ? '' : 'text-ink-2'}`}>{tab.icon}</span>}
                <span className="flex-1 min-w-0 break-words">{tab.label}</span>
                {tab.note && <span data-testid={`${testId}-tab-${tab.id}-note`} className={`shrink-0 text-footnote ${VALUE_TONE[tab.note.tone ?? 'none']}`}>
                    {tab.note.dot ? <span role="img" aria-label={tab.note.text} title={tab.note.text} className="block w-2.5 h-2.5 rounded-full bg-current"/> : tab.note.text}
                </span>}
            </>
        );
        return tab.href
            ? <a href={tab.href} target="_blank" rel="noopener" className={`${TAB} bg-transparent text-ink active:bg-surface-2`}>{inner}</a>
            : (
                <button type="button" role="tab" aria-selected={on} onClick={() => onTab?.(tab.id)}
                        className={`relative ${TAB} bg-transparent ${on ? 'text-accent-text font-semibold' : 'text-ink active:bg-surface-2'}`}>
                    {on && <span data-mark="" aria-hidden="true" className="absolute inset-0 -z-10 rounded-btn bg-accent-tint"/>}
                    {inner}
                </button>
            );
    };
    return (
        <div ref={all} className="absolute inset-0 z-[1200] grid place-items-center">
            <div data-testid={`${testId}-scrim`} onClick={onClose} className="absolute inset-0 bg-scrim" aria-hidden="true"/>
            <div role="dialog" aria-modal="true" aria-label={title} data-testid={testId} ref={win} tabIndex={-1}
                 style={{width: 'min(1200px, 100vw - 64px)', height: 'min(800px, 100dvh - 64px)'}}
                 className="relative flex overflow-hidden bg-surface text-ink rounded-sheet shadow-sheet outline-none">
                {tabs && tabs.length > 0 && (
                    <div className="shrink-0 w-[220px] lg:w-[288px] flex flex-col border-r border-separator">
                        <h2 className="shrink-0 m-0 px-5 pt-4 pb-3 text-title font-bold break-words">{title}</h2>
                        <div ref={list} role="tablist" aria-label={title} aria-orientation="vertical" className="relative isolate flex-1 min-h-0 px-2 pb-2 flex flex-col gap-1 overflow-y-auto">
                            {tabs.map((tab, i) => (
                                <Fragment key={tab.id}>
                                    {tab.group && tab.group !== tabs[i - 1]?.group && <div role="presentation" className="px-3 pt-4 pb-1 text-footnote font-semibold text-ink-2">{tab.group}</div>}
                                    {tabRow(tab)}
                                </Fragment>
                            ))}
                        </div>
                        {tabsFooter && <div className="shrink-0 p-2">{tabsFooter}</div>}
                    </div>
                )}
                <div className="flex-1 min-w-0 flex flex-col">
                    <div className={`shrink-0 flex items-center gap-2 pr-2 py-2 ${shown ? 'pl-5 lg:pl-8' : 'pl-5 border-b border-separator'}`}>
                        {shown ? <h3 className="flex-1 min-w-0 m-0 text-title font-bold break-words">{shown.label}</h3> : <h2 className="flex-1 min-w-0 m-0 text-title font-bold break-words">{title}</h2>}
                        <IconButton label={t('sheet.close')} onClick={onClose}><CloseIcon/></IconButton>
                    </div>
                    <div key={activeTab} ref={pane} className={`flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 ${shown ? 'pt-2 lg:px-8' : ''}`}>{children}</div>
                </div>
            </div>
        </div>
    );
}
