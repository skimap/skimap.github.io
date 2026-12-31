import {STRINGS, useLang, type Lang, type StringKey} from '../i18n'
import type {WayKind} from '../live/client'
import type {OwnWays} from '../live/split'
import type {SplitNews} from '../live/splitNews'
import type {SheetBox} from '../map/keepInView'
import {Button} from '../ui/Button'
import BottomSheet from './BottomSheet'
import SplitWays, {gapText, KINDS} from './SplitWays'
import {useBackClose} from './useBackClose'

/** "Anna, you" of one way. */
export function whoText(news: SplitNews, way: WayKind, t: (k: StringKey) => string): string {
    const g = news.groups.find(g => g.way === way);
    return g ? [...(g.mine ? [t('split.you')] : []), ...g.names].join(', ') : '';
}

export interface SplitPickBodyProps {
    lang: Lang;
    /** From where this phone is, at its owner's speed; null while that is not known. */
    ways: OwnWays | null;
    news: SplitNews;
    look: WayKind | null;
    onLook: (way: WayKind | null) => void;
}

export function SplitPickBody({lang, ways, news, look, onLook}: SplitPickBodyProps) {
    const t = (k: StringKey) => STRINGS[lang][k];
    const gap = ways && gapText(ways, t);
    return (
        <>
            <div className="mt-2"><SplitWays lang={lang} ways={ways ?? {easy: null, hard: null}} look={look} onLook={onLook} who={{easy: whoText(news, 'easy', t), hard: whoText(news, 'hard', t)}}/></div>
            {gap && <p className="m-0 mt-2 text-subhead">{gap}</p>}
            <p className="m-0 mt-2 text-footnote text-ink-2">{t('split.pocket')}</p>
        </>
    );
}

/** "Which way do you go?" `title`: the place, and whose idea it was. */
export default function SplitPickSheet(p: Omit<SplitPickBodyProps, 'lang'> & {open: boolean; onClose: () => void; title: string; onPick: (way: WayKind) => void; onBox: (box: SheetBox | null) => void}) {
    const {t, lang} = useLang();
    useBackClose(p.open, p.onClose);
    return (
        <BottomSheet open={p.open} onClose={p.onClose} title={t('split.which')} subtitle={p.title} onBox={p.onBox} footer={(
            <div className="flex gap-2">
                {KINDS.map(way => <Button key={way} data-testid={`split-go-${way}`} className="flex-1 min-w-0 min-h-[50px] !px-2" disabled={p.ways !== null && !p.ways[way]}
                                          onClick={() => p.onPick(way)}>{t(way === 'easy' ? 'split.goEasy' : 'split.goHard')}</Button>)}
            </div>
        )}>
            <SplitPickBody {...p} lang={lang}/>
        </BottomSheet>
    );
}
