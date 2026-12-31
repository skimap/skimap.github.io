import {format, STRINGS, type Lang, type StringKey} from '../i18n'
import type {WayKind} from '../live/client'
import type {RouteOk} from '../route/follow'
import {SteepIcon} from '../ui/icons'
import {Strip} from './WayBoxes'

export const minutes = (seconds: number) => Math.max(1, Math.round(seconds / 60));
export const KINDS = ['easy', 'hard'] as const;
export const kindKey: Record<WayKind, StringKey> = {easy: 'split.easy', hard: 'split.hard'};

/** Who gets there earlier, in one sentence. */
export function gapText(ways: Record<WayKind, RouteOk | null>, t: (k: StringKey) => string): string | null {
    if (!ways.easy || !ways.hard) return null;
    const n = minutes(ways.easy.total) - minutes(ways.hard.total);
    return Math.abs(n) <= 2 ? t('split.same') : format(t(n > 0 ? 'split.hardFirst' : 'split.easyFirst'), {n: Math.abs(n)});
}

/** The two ways side by side. A tap brings one of them out on the map, another tap both again. `who`: who has chosen it. */
export default function SplitWays({lang, ways, look, onLook, who}: {
    lang: Lang; ways: Record<WayKind, RouteOk | null>; look: WayKind | null; onLook: (way: WayKind | null) => void; who?: Record<WayKind, string>;
}) {
    const t = (k: StringKey) => STRINGS[lang][k];
    return (
        <div className="flex gap-2" data-testid="split-ways">
            {KINDS.map(kind => {
                const way = ways[kind], on = look === kind;
                return (
                    <button key={kind} type="button" aria-pressed={on} disabled={!way} data-way={kind} onClick={() => onLook(on ? null : kind)}
                            className={`press-in flex-1 min-w-0 min-h-[72px] flex flex-col gap-1.5 px-3 py-2.5 rounded-btn text-left text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text ${on ? 'bg-accent-tint shadow-[inset_0_0_0_2px_var(--accent)]' : 'bg-surface shadow-[inset_0_0_0_1px_var(--field-border)]'}`}>
                        <span className="text-subhead font-semibold text-ink-2">{t(kindKey[kind])}</span>
                        {way ? <>
                            <span className="text-headline font-bold tabular-nums">{format(t('meet.reach'), {min: minutes(way.total)})}</span>
                            <Strip steps={way.steps}/>
                            <span className="flex items-center gap-1 text-footnote text-ink-2 tabular-nums">
                                {way.steepest !== null && <><SteepIcon size={12}/>{way.steepestEst ? '≈' : ''}{Math.round(way.steepest)}%</>}
                                {way.lifts > 0 && `${way.steepest !== null ? ' · ' : ''}${format(t('split.lifts'), {n: way.lifts})}`}
                            </span>
                        </> : <span className="text-subhead text-ink-2">{who ? t('split.noWay') : '…'}</span>}
                        {who && <span className="text-subhead font-semibold break-words">{who[kind] || t('split.nobody')}</span>}
                    </button>
                );
            })}
        </div>
    );
}
