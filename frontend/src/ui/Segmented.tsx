type Props<T extends string> = {
    options: { value: T; label: string }[];
    value: T;
    onChange: (v: T) => void;
    label: string;
};

export function Segmented<T extends string>({ options, value, onChange, label }: Props<T>) {
    return (
        <div role="radiogroup" aria-label={label} className="flex w-full bg-surface-2 rounded-btn p-[2px]">
            {options.map((o) => {
                const on = o.value === value;
                return (
                    <button
                        key={o.value}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => onChange(o.value)}
                        className={`flex-auto min-w-0 min-h-[44px] px-2 py-1 rounded-full text-callout font-semibold [overflow-wrap:anywhere] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                            on ? 'bg-surface text-ink shadow-control' : 'text-ink-2 active:bg-separator'
                        }`}
                    >
                        {o.label}
                    </button>
                );
            })}
        </div>
    );
}
