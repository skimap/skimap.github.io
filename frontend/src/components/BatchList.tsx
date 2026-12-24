import {batchCounts, dayOf, type BatchItem} from '../day/batch'
import type {BatchSnapshot} from '../day/batchRun'
import {localToday} from '../day/dayDate'
import {format, StringKey, useLang} from '../i18n'
import {formatDate} from '../map/descents'
import {Button} from '../ui/Button'
import {ListGroup, ListRow} from '../ui/List'
import DayDateField from './DayDateField'
import {REJECT_KEY} from './rejectKey'

const STATUS_KEY: Record<Exclude<BatchItem['status'], 'left_out'>, StringKey> = {
    ready: 'day.batch.ready', sending: 'day.batch.sending', added: 'day.batch.added',
    duplicate: 'day.batch.duplicate', failed: 'day.batch.failed', limit: 'day.batch.limit',
};

/** The days of a batch, one row each, with what became of it. */
export default function BatchList({snapshot, onRetry, onDay}: {snapshot: BatchSnapshot; onRetry: (i: number) => void; onDay: (i: number, day: string) => void}) {
    const {t, lang} = useLang();
    const c = batchCounts(snapshot.items);
    const title = (it: BatchItem) => it.summary
        ? [formatDate(dayOf(it), lang) ?? it.name, it.summary.resort].filter(Boolean).join(' · ')
        : it.name;
    const value = (it: BatchItem) => t(it.status === 'left_out' ? 'day.batch.leftOut' : it.status === 'limit' && it.code === 'full' ? 'day.batch.notAdded' : STATUS_KEY[it.status]);
    // The second line: why a file was left out, or how many runs a day has.
    const note = (it: BatchItem) => it.status === 'left_out' || it.status === 'failed' || (it.status === 'limit' && it.code === 'full')
        ? (it.code ? t(REJECT_KEY[it.code]) : null)
        : it.summary ? (it.summary.descents === 1 ? t('day.batch.run') : format(t('day.batch.runs'), {n: it.summary.descents})) : null;
    // A day still waiting has its date to correct, until the sending starts.
    const dated = (it: BatchItem) => !snapshot.running && it.status === 'ready' && dayOf(it) !== null;
    const today = localToday();
    return (
        <div data-testid="batch-list" className="flex flex-col gap-3">
            {snapshot.cut && <p data-testid="batch-cut" className="m-0 text-subhead text-ink-2">{t('day.batch.cut')}</p>}
            {snapshot.stop === 'offline' && <p role="status" data-testid="batch-paused" className="m-0 text-subhead font-semibold text-warn">{t('day.batch.paused')}</p>}
            {snapshot.checking && <p role="status" className="m-0 text-subhead text-ink-2">{t('day.checking')}</p>}
            {snapshot.items.some(dated) && <p className="m-0 text-subhead text-ink-2">{t('day.dateFrom')}</p>}
            {snapshot.items.length > 0 && (
                <ListGroup>
                    {snapshot.items.map((it, i) => (
                        <div key={it.key} data-testid="batch-row" data-status={it.status}>
                            <ListRow title={title(it)} value={value(it)} tone={it.status === 'failed' ? 'danger' : 'default'}/>
                            {note(it) && <p data-testid="batch-note" className="m-0 px-4 pb-2 -mt-1 text-subhead text-ink-2 break-words">{note(it)}</p>}
                            {it.dateLost && <p role="alert" className="m-0 px-4 pb-2 text-subhead font-semibold text-warn">{t('day.dateLost')}</p>}
                            {dated(it) && <div className="px-4 pb-3"><DayDateField day={dayOf(it) ?? ''} detected={it.date ?? null} today={today} name={it.name} onChange={day => onDay(i, day)}/></div>}
                            {it.status === 'failed' && !it.final && (
                                <div className="px-4 pb-2">
                                    <Button variant="secondary" small onClick={() => onRetry(i)}>{t('day.batch.retry')}</Button>
                                </div>
                            )}
                        </div>
                    ))}
                </ListGroup>
            )}
            {!snapshot.running && snapshot.items.length > 0 && (
                <p data-testid="batch-summary" className="m-0 text-body font-semibold">
                    {format(t('day.batch.summary'), {added: c.added, dup: c.duplicate, out: c.leftOut})}
                </p>
            )}
        </div>
    );
}
