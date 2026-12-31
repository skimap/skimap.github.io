import {format, useLang} from '../i18n'

/** The status line's group body: how many friends are on the map, or that the group is offline.
 * A tap opens the group sheet. */
export default function GroupChip({status, count, noPosition, meet, onClick}: { status: 'sharing' | 'offline'; count: number; noPosition: boolean; meet?: { min: number | null; /** A time of day instead, where the group splits up. */ time?: string } | null; onClick: () => void }) {
    const {t} = useLang();
    const dot = status !== 'sharing' ? 'bg-ink-3' : noPosition ? 'bg-warn' : 'bg-accent';
    return (
        <button type="button" onClick={onClick} data-testid="group-chip"
                className="w-full min-h-[44px] px-3 flex items-center gap-2 text-left text-subhead font-semibold text-ink active:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
            <span aria-hidden="true" className={`shrink-0 w-2 h-2 rounded-full ${dot}`}/>
            <span className="min-w-0 line-clamp-2 break-words">
                {status !== 'sharing' ? t('live.offline') : noPosition ? t('live.noPosition') : meet ? meet.time ? format(t('split.chip'), {time: meet.time}) : (meet.min === null ? t('meet.untitled') : format(t('meet.chip'), {min: meet.min})) : count === 0 ? t('live.aloneChip') : format(t('live.sharingWith'), {n: count})}
            </span>
        </button>
    );
}
