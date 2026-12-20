import {ReactNode, useRef} from 'react'
import {useLang} from '../i18n'
import {useBackClose} from '../components/useBackClose'
import {IconButton} from './Button'
import {CloseIcon} from './icons'
import {useWindowFocus} from './useWindowFocus'

export interface ModalTab { id: string; label: string; count?: number; href?: string }

interface ModalProps {
    open: boolean;
    onClose: () => void;
    title: string;
    /** A left tab column. A tab with an href is a link that opens in a new tab. */
    tabs?: ModalTab[];
    /** Under the tabs, in the same column (a Sign out button). */
    tabsFooter?: ReactNode;
    activeTab?: string;
    onTab?: (id: string) => void;
    children?: ReactNode;
    testId: string;
}

const TAB = 'w-full min-h-[44px] sm:min-h-[36px] px-3 flex items-center gap-2 rounded-btn text-left text-body font-semibold border-none cursor-pointer no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text';

/** A window over a dim scrim (from 640 px): 1200x800 clamped to the viewport. Focus is trapped
 * in it; Esc, Back, the X and a click on the scrim close it. */
export default function Modal({open, onClose, title, tabs, tabsFooter, activeTab, onTab, children, testId}: ModalProps) {
    const {t} = useLang();
    const win = useRef<HTMLDivElement>(null);
    useBackClose(open, onClose);
    useWindowFocus(open, win, onClose, true);
    if (!open) return null;
    return (
        <div className="absolute inset-0 z-[1200] grid place-items-center">
            <div data-testid={`${testId}-scrim`} onClick={onClose} className="absolute inset-0 bg-scrim" aria-hidden="true"/>
            <div role="dialog" aria-modal="true" aria-label={title} data-testid={testId} ref={win} tabIndex={-1}
                 style={{width: 'min(1200px, 100vw - 64px)', height: 'min(800px, 100dvh - 64px)'}}
                 className="relative flex flex-col overflow-hidden bg-surface text-ink rounded-sheet shadow-sheet outline-none">
                <div className="shrink-0 flex items-center gap-2 pl-5 pr-2 py-2 border-b border-separator">
                    <h2 className="flex-1 min-w-0 m-0 text-title font-bold break-words">{title}</h2>
                    <IconButton label={t('sheet.close')} onClick={onClose}><CloseIcon/></IconButton>
                </div>
                <div className="flex-1 min-h-0 flex">
                    {tabs && tabs.length > 0 && (
                        <div className="shrink-0 w-[220px] flex flex-col border-r border-separator">
                        <div role="tablist" aria-orientation="vertical" className="flex-1 min-h-0 p-2 flex flex-col gap-1 overflow-y-auto">
                            {tabs.map(tab => {
                                const chip = tab.count !== undefined && (
                                    <span data-testid={`${testId}-tab-${tab.id}-count`} className="ml-auto min-w-[22px] px-1.5 rounded-full bg-surface-2 text-ink-2 text-footnote text-center">{tab.count}</span>
                                );
                                if (tab.href) {
                                    return <a key={tab.id} href={tab.href} target="_blank" rel="noopener" className={`${TAB} bg-transparent text-accent-text active:bg-surface-2`}>{tab.label}{chip}</a>;
                                }
                                const on = tab.id === activeTab;
                                return (
                                    <button key={tab.id} type="button" role="tab" aria-selected={on} onClick={() => onTab?.(tab.id)}
                                            className={`${TAB} ${on ? 'bg-accent-tint text-accent-text' : 'bg-transparent text-ink active:bg-surface-2'}`}>
                                        {tab.label}{chip}
                                    </button>
                                );
                            })}
                        </div>
                        {tabsFooter && <div className="shrink-0 p-2 border-t border-separator">{tabsFooter}</div>}
                        </div>
                    )}
                    <div className="flex-1 min-w-0 overflow-y-auto overscroll-contain p-5">{children}</div>
                </div>
            </div>
        </div>
    );
}
