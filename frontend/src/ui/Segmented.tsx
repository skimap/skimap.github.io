import {radioKeys, radioTab} from './radioKeys'

type Props<T extends string> = {
    options: { value: T; label: string }[];
    value: T;
    onChange: (v: T) => void;
    label: string;
    /** Long labels get more room than short ones; columns never grow past the container, and labels are cut with an ellipsis instead of wrapping. */
    truncate?: boolean;
};

export function Segmented<T extends string>({ options, value, onChange, label, truncate }: Props<T>) {
    return (
        <div role="radiogroup" aria-label={label} onKeyDown={radioKeys} className={`grid grid-flow-col ${truncate ? 'auto-cols-[minmax(0,auto)]' : 'auto-cols-[minmax(min-content,1fr)]'} w-full bg-surface-2 rounded-btn p-[2px]`}>
            {options.map((o, i) => {
                const on = o.value === value;
                return (
                    <button
                        key={o.value}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        tabIndex={radioTab(on, i === 0, options.some(x => x.value === value))}
                        onClick={() => onChange(o.value)}
                        className={`min-h-[44px] px-2 py-1 rounded-full text-callout font-semibold ${truncate ? 'truncate' : '[overflow-wrap:break-word]'} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text ${
                            on ? 'bg-segment-on text-ink shadow-control' : 'text-ink-2 active:bg-separator'
                        }`}
                    >
                        {o.label}
                    </button>
                );
            })}
        </div>
    );
}
