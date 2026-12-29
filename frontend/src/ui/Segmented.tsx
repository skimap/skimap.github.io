import {useRef} from 'react'
import {radioKeys, radioTab} from './radioKeys'
import {useMark} from './useMark'

type Props<T extends string> = {
    options: { value: T; label: string }[];
    value: T;
    onChange: (v: T) => void;
    label: string;
    /** Long labels get more room than short ones; columns never grow past the container, and labels are cut with an ellipsis instead of wrapping. */
    truncate?: boolean;
};

export function Segmented<T extends string>({ options, value, onChange, label, truncate }: Props<T>) {
    const group = useRef<HTMLDivElement>(null);
    useMark(group, value);
    return (
        <div ref={group} role="radiogroup" aria-label={label} onKeyDown={radioKeys} className={`relative isolate grid grid-flow-col ${truncate ? 'auto-cols-[minmax(0,auto)]' : 'auto-cols-[minmax(min-content,1fr)]'} w-full bg-surface-2 rounded-btn p-[2px]`}>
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
                        className={`press-in relative min-w-0 min-h-[44px] px-2 py-1 rounded-full text-callout font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text ${
                            on ? 'text-ink' : 'text-ink-2'
                        }`}
                    >
                        {on && <span data-mark="" aria-hidden="true" className="absolute inset-0 -z-10 rounded-full bg-segment-on shadow-control"/>}
                        <span className={`block ${truncate ? 'truncate' : '[overflow-wrap:break-word]'}`}>{o.label}</span>
                    </button>
                );
            })}
        </div>
    );
}
