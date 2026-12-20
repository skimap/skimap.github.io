import {useLang} from '../i18n'
import {CloseIcon} from '../ui/icons'

/** The status line's body while a ski day or a reported track is drawn on the map: its date and resort, a way back to
 * where it came from ("Your days" or "Reports", 44 px high) and a way to clear it. */
export default function ShownDayChip({label, from = 'days', onBack, onClear}: {label: string; from?: 'days' | 'reports'; onBack?: () => void; onClear: () => void}) {
    const {t} = useLang();
    return (
        <div data-testid="shown-day-chip" className="w-full min-h-[44px] pl-3 flex items-center gap-2 text-subhead font-semibold text-ink">
            <span aria-hidden="true" className="shrink-0 w-2 h-2 rounded-full bg-accent"/>
            <span className="min-w-0 flex-1 line-clamp-2 break-words">{label}</span>
            {onBack && (
                <button type="button" data-testid="shown-day-back" onClick={onBack}
                        className="shrink-0 min-h-[44px] px-2 flex items-center bg-transparent border-none cursor-pointer text-subhead font-semibold text-accent-text active:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
                    {t(from === 'reports' ? 'day.backReports' : 'day.backDays')}
                </button>
            )}
            <button type="button" aria-label={t('day.shownClear')} title={t('day.shownClear')} onClick={onClear}
                    className="shrink-0 w-11 h-11 flex items-center justify-center bg-transparent border-none cursor-pointer text-ink-2 active:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
                <CloseIcon size={18}/>
            </button>
        </div>
    );
}
