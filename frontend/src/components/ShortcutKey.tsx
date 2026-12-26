import {useEffect, useRef, useState} from 'react'
import {setToken} from '../day/auth'
import {createGuard} from '../day/dayState'
import {addKey, dropAddKey, makeAddKey, shortcutUrl, showsShortcut, type AddKey} from '../day/shortcut'
import {format, useLang} from '../i18n'
import {formatDate} from '../map/descents'
import {isIos} from '../offline/install'
import {Button} from '../ui/Button'
import {ListGroup} from '../ui/List'

export interface ShortcutProps {
    /** null: no key yet. */
    info: AddKey | null;
    /** The key, right after it was made: the only time it can be shown. */
    secret: string | null;
    url: string;
    busy: boolean;
    problem: boolean;
    onMake: () => void;
    onDrop: () => void;
}

const STEP = 'flex flex-col items-start gap-2';

/** "From the iPhone's Share menu": the key, the shortcut, and switching it off. */
export function ShortcutKeyView({info, secret, url, busy, problem, onMake, onDrop}: ShortcutProps) {
    const {t, lang} = useLang();
    const [copied, setCopied] = useState(false);
    useEffect(() => { setCopied(false); }, [secret]);
    const copy = () => { if (secret) void navigator.clipboard?.writeText(secret).then(() => setCopied(true), () => {}); };
    return (
        <section data-testid="account-shortcut">
            <ListGroup label={t('shortcut.title')}>
                <div className="flex flex-col gap-3 px-4 py-3">
                    <p className="m-0 text-body text-ink">{t('shortcut.what')}</p>
                    {info && !secret && (
                        <p data-testid="shortcut-used" className="m-0 text-subhead text-ink-2">
                            {info.used ? format(t('shortcut.used'), {n: info.days, date: formatDate(info.used.slice(0, 10), lang) ?? ''})
                                : format(t('shortcut.unused'), {date: formatDate(info.made, lang) ?? ''})}
                        </p>
                    )}
                    {secret && (
                        <ol className="list-none m-0 p-0 flex flex-col gap-3 text-body text-ink">
                            <li className={STEP}>
                                <span>1. {t('shortcut.step1')}</span>
                                <span data-testid="shortcut-secret" className="w-full break-all font-mono text-callout select-all">{secret}</span>
                                <Button full data-testid="shortcut-copy" onClick={copy}>{t(copied ? 'account.copied' : 'shortcut.copy')}</Button>
                            </li>
                            {url && <li className={STEP}>
                                <span>2. {t('shortcut.step2')}</span>
                                <a href={url} target="_blank" rel="noreferrer" className="min-h-[44px] flex items-center font-semibold text-accent-text">{t('shortcut.get')}</a>
                            </li>}
                            {url && <li>3. {t('shortcut.step3')}</li>}
                        </ol>
                    )}
                    {!secret && <Button variant="secondary" full disabled={busy} data-testid="shortcut-make" onClick={onMake}>{t(info ? 'shortcut.again' : 'shortcut.make')}</Button>}
                    {info && !secret && <p className="m-0 text-footnote text-ink-2">{t('shortcut.againNote')}</p>}
                    {(info || secret) && <Button variant="plain" full disabled={busy} data-testid="shortcut-off" onClick={onDrop}>{t('shortcut.off')}</Button>}
                    {problem && <p role="alert" className="m-0 text-subhead font-semibold text-danger">{t('shortcut.failed')}</p>}
                </div>
            </ListGroup>
            <p className="m-0 mt-2 px-4 text-footnote text-ink-2">{t('shortcut.safe')}</p>
        </section>
    );
}

/** Loads the key's state and shows the part when it is of use here; an older day server knows no such key, and then nothing shows. */
export default function ShortcutKey({token, owner}: {token: string; owner: boolean}) {
    const [info, setInfo] = useState<AddKey | null | undefined>(undefined);
    const [secret, setSecret] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState(false);
    const guard = useRef(createGuard());
    const live = useRef(true);
    useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
    useEffect(() => {
        let now = true;
        setInfo(undefined); setSecret(null); setProblem(false);
        void addKey(token).then(r => { if (now && r.ok) setInfo(r.data.key); });
        return () => { now = false; };
    }, [token]);
    const url = shortcutUrl();
    if (info === undefined || !showsShortcut({ios: isIos(navigator), owner, url, key: info})) return null;

    const act = (what: () => Promise<{ok: boolean; status?: number | 'offline'}>) => void guard.current.run(async () => {
        setBusy(true); setProblem(false);
        const r = await what();
        if (!live.current) return;
        setBusy(false);
        if (!r.ok && r.status === 401) setToken(null);
        else if (!r.ok) setProblem(true);
    });
    const make = () => act(async () => {
        const r = await makeAddKey(token);
        if (r.ok && live.current) { setSecret(r.data.secret); setInfo({made: new Date().toISOString().slice(0, 10), used: null, days: 0}); }
        return r;
    });
    const drop = () => act(async () => {
        const r = await dropAddKey(token);
        if (r.ok && live.current) { setSecret(null); setInfo(null); }
        return r;
    });
    return <ShortcutKeyView info={info} secret={secret} url={url} busy={busy} problem={problem} onMake={make} onDrop={drop}/>;
}
