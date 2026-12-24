type Props = { label: string; value: string; unit?: string; swatch?: string };

/** A thin ring around a colour sample, so that black shows on dark. */
export const SWATCH_RING = 'shadow-[0_0_0_1px_var(--field-border)]';

export function StatTile({ label, value, unit, swatch }: Props) {
    return (
        <div className="bg-surface-2 rounded-tile p-3 min-w-0 flex flex-col justify-between">
            <div className="flex items-center gap-1.5 text-subhead text-ink-2">
                {swatch && <span aria-hidden="true" className={`w-3 h-3 rounded-sm shrink-0 ${SWATCH_RING}`} style={{ background: swatch }} />}
                <span className="min-w-0 break-words">{label}</span>
            </div>
            <div className="text-metric tabular-nums text-ink">
                {value}
                {unit && <span className="text-subhead text-ink-2 ml-1">{unit}</span>}
            </div>
        </div>
    );
}
