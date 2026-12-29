import type { ReactNode } from 'react';
import { ChevronIcon } from './icons';

/** `aside`: a few words at the other end of the label's line. */
export function ListGroup({ label, aside, children }: { label?: string; aside?: string; children: ReactNode }) {
    return (
        <section>
            {label && (
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 pb-1 text-footnote text-ink-2">
                    <h3 className="font-semibold uppercase">{label}</h3>
                    {aside && <span>{aside}</span>}
                </div>
            )}
            <div className="bg-surface-2 rounded-tile overflow-hidden divide-y divide-separator">{children}</div>
        </section>
    );
}

type RowProps = {
    icon?: ReactNode;
    title: string;
    value?: string;
    chevron?: boolean;
    onClick?: () => void;
    tone?: 'default' | 'accent' | 'danger';
    testId?: string;
};

const TONE = { default: 'text-ink', accent: 'text-accent-text', danger: 'text-danger' } as const;

export function ListRow({ icon, title, value, chevron, onClick, tone = 'default', testId }: RowProps) {
    const cls = `w-full min-h-[44px] flex items-center gap-3 px-4 py-2 text-left ${TONE[tone]}`;
    const inner = (
        <>
            {icon && <span className="shrink-0 flex items-center">{icon}</span>}
            <span className="flex-1 min-w-0 break-words text-body font-semibold">{title}</span>
            {value && <span className="shrink-0 max-w-[40%] break-words text-right text-body text-ink-2">{value}</span>}
            {chevron && (
                <span className="shrink-0 text-ink-3 flex items-center">
                    <ChevronIcon size={18} />
                </span>
            )}
        </>
    );
    if (onClick) {
        return (
            <button
                type="button"
                onClick={onClick}
                data-testid={testId}
                className={`${cls} active:bg-separator focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text`}
            >
                {inner}
            </button>
        );
    }
    return (
        <div data-testid={testId} className={cls}>
            {inner}
        </div>
    );
}

export type RowTone = 'near' | 'bad';
/** The colour of a value that warns; the rest are quiet. */
export const VALUE_TONE = { near: 'font-semibold text-near', bad: 'font-semibold text-danger', none: 'text-ink-2' } as const;

type NavProps = {
    icon: ReactNode;
    title: string;
    value?: string;
    tone?: RowTone;
    /** Opens in a new tab instead. */
    href?: string;
    onClick?: () => void;
    testId?: string;
};

const NAV =
    'w-full min-h-[50px] flex items-center gap-3 px-4 py-2 text-left text-ink no-underline active:bg-separator focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text';

/** A row that leads to a page of its own. */
export function NavRow({ icon, title, value, tone, href, onClick, testId }: NavProps) {
    const inner = (
        <>
            <span className="shrink-0 flex items-center text-accent-text">{icon}</span>
            <span className="flex-1 min-w-0 break-words text-body">{title}</span>
            {value && <span className={`shrink-0 max-w-[45%] break-words text-right text-body ${VALUE_TONE[tone ?? 'none']}`}>{value}</span>}
            {!href && (
                <span className="shrink-0 text-ink-3 flex items-center">
                    <ChevronIcon size={18} />
                </span>
            )}
        </>
    );
    return href ? (
        <a href={href} target="_blank" rel="noopener" data-testid={testId} className={NAV}>
            {inner}
        </a>
    ) : (
        <button type="button" onClick={onClick} data-testid={testId} className={NAV}>
            {inner}
        </button>
    );
}
