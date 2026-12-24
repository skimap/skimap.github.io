import {format, STRINGS, useLang, type Lang, type StringKey} from '../i18n'
import type {Suggestion} from '../live/suggest'
import {LABEL_MAX} from '../live/meetLogic'
import {Button} from '../ui/Button'
import {fieldClass} from '../ui/field'
import BottomSheet from './BottomSheet'
import {useBackClose} from './useBackClose'

export interface MeetSetBodyProps {
    lang: Lang;
    label: string;
    onLabel: (v: string) => void;
    onSet: () => void;
    onCancel: () => void;
    /** A set is pending: Set is disabled and says so. */
    busy?: boolean;
    /** The place was looked for: who could be there when. */
    suggestion?: Pick<Suggestion, 'reach' | 'without'>;
}

const minutes = (seconds: number) => Math.max(1, Math.round(seconds / 60));

/** When everybody could be at the suggested place, the last one first. */
function ReachList({lang, suggestion: {reach, without}}: {lang: Lang; suggestion: Pick<Suggestion, 'reach' | 'without'>}) {
    const t = (k: StringKey) => STRINGS[lang][k];
    return (
        <>
            <p className="m-0 mt-2 text-body font-semibold">{format(t(without.length ? 'meet.some' : 'meet.all'), {n: reach.length, min: minutes(reach[0].seconds)})}</p>
            <ul className="list-none m-0 mt-1 p-0 text-subhead text-ink-2">
                {reach.map(r => (
                    <li key={r.id} className="flex gap-2 py-0.5">
                        <span className="flex-1 min-w-0 truncate">{r.name}</span>
                        <span className="shrink-0 tabular-nums">{format(t('meet.reach'), {min: minutes(r.seconds)})}</span>
                    </li>
                ))}
            </ul>
            {without.length > 0 && <p className="m-0 mt-1 text-subhead text-ink-2">{format(t('meet.without'), {names: without.join(', ')})}</p>}
        </>
    );
}

/** The contents of the label card: a name for the meeting point. The label is always a text node, never HTML. */
export function MeetSetBody(p: Pick<MeetSetBodyProps, 'lang' | 'label' | 'onLabel' | 'suggestion'>) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    return (
        <>
            <input type="text" maxLength={LABEL_MAX} value={p.label} placeholder={t('meet.label')} aria-label={t('meet.label')}
                   onChange={e => p.onLabel(e.target.value)} className={`${fieldClass} mt-3`}/>
            {p.suggestion && <ReachList lang={p.lang} suggestion={p.suggestion}/>}
        </>
    );
}

/** Set, pinned at the bottom of the sheet; cancelling is the header Cancel. */
export function MeetSetAction(p: Pick<MeetSetBodyProps, 'lang' | 'onSet' | 'busy'>) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    return <Button full disabled={p.busy} onClick={p.busy ? undefined : p.onSet}>{t(p.busy ? 'meet.setting' : 'meet.set')}</Button>;
}

export default function MeetSetCard({open, ...body}: {open: boolean} & Omit<MeetSetBodyProps, 'lang'>) {
    const {t, lang} = useLang();
    useBackClose(open, body.onCancel);
    return (
        <BottomSheet open={open} onClose={body.onCancel} kind="task" title={t('meet.here')}
                     footer={<MeetSetAction lang={lang} onSet={body.onSet} busy={body.busy}/>}>
            <MeetSetBody lang={lang} label={body.label} onLabel={body.onLabel} suggestion={body.suggestion}/>
        </BottomSheet>
    );
}
