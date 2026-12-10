import {STRINGS, useLang, type Lang, type StringKey} from '../i18n'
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
}

/** The contents of the label card: a name for the meeting point. The label is always a text node, never HTML. */
export function MeetSetBody(p: Pick<MeetSetBodyProps, 'lang' | 'label' | 'onLabel'>) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    return (
        <input type="text" maxLength={LABEL_MAX} value={p.label} placeholder={t('meet.label')} aria-label={t('meet.label')}
               onChange={e => p.onLabel(e.target.value)} className={`${fieldClass} mt-3`}/>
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
            <MeetSetBody lang={lang} label={body.label} onLabel={body.onLabel}/>
        </BottomSheet>
    );
}
