import {batchCounts, type BatchItem} from '../day/batch'
import type {BatchSnapshot} from '../day/batchRun'
import {format, StringKey, useLang} from '../i18n'
import {Button} from '../ui/Button'
import {ListGroup, ListRow} from '../ui/List'
import {REJECT_KEY} from './rejectKey'

const STATUS_KEY: Record<Exclude<BatchItem['status'], 'left_out'>, StringKey> = {
    ready: 'day.batch.ready', sending: 'day.batch.sending', added: 'day.batch.added',
    duplicate: 'day.batch.duplicate', failed: 'day.batch.failed', limit: 'day.batch.limit',
};

/** The days of a batch, one row each, with what became of it. */
export default function BatchList({snapshot, onRetry}: {snapshot: BatchSnapshot; onRetry: (i: number) => void}) {
    const {t} = useLang();
    const c = batchCounts(snapshot.items);
    const title = (it: BatchItem) => it.summary ? `${it.summary.resort ?? t('day.preview')} · ${it.name}` : it.name;
    const value = (it: BatchItem) => it.status === 'left_out'
        ? format(t('day.batch.leftOut'), {why: it.code ? t(REJECT_KEY[it.code]) : ''})
        : t(STATUS_KEY[it.status]);
    return (
        <div data-testid="batch-list" className="flex flex-col gap-3">
            {snapshot.cut && <p data-testid="batch-cut" className="m-0 text-subhead text-ink-2">{t('day.batch.cut')}</p>}
            {snapshot.checking && <p role="status" className="m-0 text-subhead text-ink-2">{t('day.checking')}</p>}
            {snapshot.items.length > 0 && (
                <ListGroup>
                    {snapshot.items.map((it, i) => (
                        <div key={it.key} data-testid="batch-row" data-status={it.status}>
                            <ListRow title={title(it)} value={value(it)} tone={it.status === 'failed' ? 'danger' : 'default'}/>
                            {it.status === 'failed' && (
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
