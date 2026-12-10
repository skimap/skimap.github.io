import {useState} from 'react'
import {Lang, STRINGS, StringKey, useLang} from '../i18n'
import {parsePastedLink, type PastedLink} from '../route/links'
import BottomSheet from './BottomSheet'
import {useBackClose} from './useBackClose'

const BUTTON = 'min-h-11 px-4 rounded-xl border-none text-[15px] font-semibold cursor-pointer bg-[#1d73d8] text-white disabled:opacity-50 disabled:cursor-default';
const QUIET = 'min-h-11 px-4 rounded-xl border-none text-[15px] font-semibold cursor-pointer bg-[#eef1f6] text-[#141a26]';
const FIELD = 'min-h-11 px-3 rounded-xl border border-[#c9cfda] bg-white text-[16px] min-w-0 flex-1';

/** Hands a recognised pasted link to `onOpen`; false when the text is not a siterkep.hu link. */
export function openPasted(text: string, onOpen: (l: PastedLink) => void): boolean {
    const link = parsePastedLink(text);
    if (!link) return false;
    onOpen(link);
    return true;
}

const canPasteNow = () => typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function';

export interface LinkBodyProps {
    lang: Lang;
    text: string;
    /** The clipboard can be read (not everywhere: some browsers refuse). */
    canPaste: boolean;
    invalid: boolean;
    onText: (v: string) => void;
    onPaste: () => void;
    onGo: () => void;
    onShareView: () => void;
}

/** The contents of the links sheet, below its title. */
export function LinkBody(p: LinkBodyProps) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    return (
        <>
            <button type="button" className={QUIET + ' mt-3 w-full'} onClick={p.onShareView}>{t('link.shareView')}</button>
            <form className="mt-4" onSubmit={e => { e.preventDefault(); p.onGo(); }}>
                <label htmlFor="link-input" className="block text-[13px] font-semibold uppercase tracking-wide text-[#4a5263]">{t('link.open')}</label>
                <span className="mt-1 flex gap-2">
                        <input id="link-input" type="text" value={p.text} onChange={e => p.onText(e.target.value)} placeholder={t('link.placeholder')}
                               inputMode="url" autoComplete="off" autoCapitalize="off" spellCheck={false}
                               className={FIELD + ' text-[#141a26]'}/>
                        {p.canPaste && <button type="button" className={QUIET} onClick={p.onPaste}>{t('link.paste')}</button>}
                </span>
                {p.invalid && <p role="alert" className="m-0 mt-2 text-sm text-[#b3261e]">{t('link.invalid')}</p>}
                <button type="submit" className={BUTTON + ' mt-3 w-full'} disabled={p.text.trim() === ''}>{t('link.go')}</button>
            </form>
        </>
    );
}

export interface LinkSheetProps {
    open: boolean;
    onClose: () => void;
    onShareView: () => void;
    /** Called with a recognised link; the sheet closes after. */
    onOpen: (l: PastedLink) => void;
}

/** The sheet's own state. BottomSheet renders nothing while closed, so this mounts fresh on each
 * open: an empty field, no stale text. (Resetting in an effect after opening raced with the user's
 * first input: a value typed or filled during that gap equal to the old text raised no change event,
 * then the effect wiped it and left Open disabled.) */
function LinkContent(p: Pick<LinkSheetProps, 'onClose' | 'onShareView' | 'onOpen'>) {
    const {t, lang} = useLang();
    const [text, setText] = useState('');
    const [invalid, setInvalid] = useState(false);
    const paste = () => {
        navigator.clipboard.readText().then(v => { setText(v.trim()); setInvalid(false); }, () => { /* refused: type it instead */ });
    };
    const go = () => {
        if (openPasted(text, p.onOpen)) p.onClose();
        else setInvalid(true);
    };
    return (
        <>
            <h2 className="text-xl font-bold m-0 pr-12">{t('link.title')}</h2>
            <LinkBody lang={lang} text={text} canPaste={canPasteNow()} invalid={invalid}
                      onText={v => { setText(v); setInvalid(false); }} onPaste={paste} onGo={go} onShareView={p.onShareView}/>
        </>
    );
}

/** Share the current view, or open a siterkep.hu link someone sent (the installed app has no address bar). */
export default function LinkSheet(p: LinkSheetProps) {
    const {t} = useLang();
    useBackClose(p.open, p.onClose);
    return (
        <BottomSheet open={p.open} onClose={p.onClose} title={t('link.title')}>
            <LinkContent onClose={p.onClose} onShareView={p.onShareView} onOpen={p.onOpen}/>
        </BottomSheet>
    );
}
