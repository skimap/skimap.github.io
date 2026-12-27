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
