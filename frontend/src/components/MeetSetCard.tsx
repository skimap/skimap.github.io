import {STRINGS, useLang, type Lang, type StringKey} from '../i18n'
import {LABEL_MAX} from '../live/meetLogic'
import BottomSheet from './BottomSheet'
import {useBackClose} from './useBackClose'

const BUTTON = 'min-h-11 px-4 rounded-xl border-none text-[15px] font-semibold cursor-pointer bg-[#1d73d8] text-white';
const QUIET = 'min-h-11 px-4 rounded-xl border-none text-[15px] font-semibold cursor-pointer bg-[#eef1f6] text-[#141a26]';
const FIELD = 'min-h-11 px-3 rounded-xl border border-[#c9cfda] bg-white text-[16px] min-w-0';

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
export function MeetSetBody(p: MeetSetBodyProps) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    return (
        <>
            <h2 className="text-xl font-bold m-0 pr-12">{t('meet.here')}</h2>
            <input type="text" maxLength={LABEL_MAX} value={p.label} placeholder={t('meet.label')} aria-label={t('meet.label')}
                   onChange={e => p.onLabel(e.target.value)} className={FIELD + ' w-full mt-3'}/>
            <div className="flex gap-2 mt-3">
                <button type="button" className={BUTTON + ' flex-1 disabled:opacity-60 disabled:cursor-default'} disabled={p.busy} onClick={p.busy ? undefined : p.onSet}>{t(p.busy ? 'meet.setting' : 'meet.set')}</button>
                <button type="button" className={QUIET + ' flex-1'} onClick={p.onCancel}>{t('route.cancel')}</button>
            </div>
        </>
    );
}

export default function MeetSetCard({open, ...body}: {open: boolean} & Omit<MeetSetBodyProps, 'lang'>) {
    const {t, lang} = useLang();
    useBackClose(open, body.onCancel);
    return (
        <BottomSheet open={open} onClose={body.onCancel} label={t('meet.here')}>
            <MeetSetBody lang={lang} {...body}/>
        </BottomSheet>
    );
}
