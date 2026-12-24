import {dayOk, MIN_DAY} from '../day/dayDate'
import {format, useLang} from '../i18n'
import {formatDate} from '../map/descents'
import {Button} from '../ui/Button'
import {fieldClass} from '../ui/field'

/** The date of a ski day before it is added: what the file says, to correct where the file is wrong. */
export default function DayDateField({day, detected, today, locked = false, name, onChange}: {
    /** The date as the field holds it: '' or a half-typed year while the person types. */
    day: string;
    /** The date read from the times in the file. */
    detected: string | null;
    today: string;
    /** The day is being sent. */
    locked?: boolean;
    /** In a list of files: the file's name, for a screen reader. The list says once where the dates come from. */
    name?: string;
    onChange: (day: string) => void;
}) {
    const {t, lang} = useLang();
    const ok = dayOk(day, today);
    const fileSays = detected ? formatDate(detected, lang) : null;
    const line = day !== detected ? (fileSays && format(t('day.dateFile'), {date: fileSays})) : name ? null : t('day.dateFrom');
    return (
        <div data-testid="day-date" className="flex flex-col gap-1.5">
            <label className="flex flex-col gap-1 text-subhead font-semibold">
                {t('day.date')}
                <input type="date" value={day} min={MIN_DAY} max={today} disabled={locked} required aria-invalid={!ok || undefined}
                       aria-label={name ? `${t('day.date')}, ${name}` : undefined} onChange={e => onChange(e.target.value)}
                       className={`${fieldClass} font-normal disabled:opacity-60`}/>
            </label>
            {!ok && <p role="alert" className="m-0 text-subhead font-semibold text-danger">{t('day.dateBad')}</p>}
            {line && <p className="m-0 text-subhead text-ink-2">{line}</p>}
            {!locked && detected && day !== detected && dayOk(detected, today) && (
                <Button variant="plain" small className="self-start -ml-4" onClick={() => onChange(detected)}>{t('day.dateReset')}</Button>
            )}
        </div>
    );
}
