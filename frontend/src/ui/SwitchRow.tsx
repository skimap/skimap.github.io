type Props = { label: string; checked: boolean; onChange: (v: boolean) => void; detail?: string; disabled?: boolean };

export function SwitchRow({ label, checked, onChange, detail, disabled }: Props) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            disabled={disabled}
            onClick={() => onChange(!checked)}
            className="w-full min-h-[44px] active:opacity-70 disabled:opacity-40 disabled:active:opacity-40 flex items-center gap-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text"
        >
            <span className="flex-1 min-w-0">
                <span className="block text-body text-ink">{label}</span>
                {detail && <span className="block text-subhead text-ink-2">{detail}</span>}
            </span>
            <span
                aria-hidden="true"
                className={`shrink-0 w-[51px] h-[31px] rounded-full p-[2px] flex transition-colors ${
                    checked ? 'bg-accent justify-end' : 'bg-field-border justify-start'
                }`}
            >
                <span className="w-[27px] h-[27px] rounded-full bg-surface shadow-control" />
            </span>
        </button>
    );
}
