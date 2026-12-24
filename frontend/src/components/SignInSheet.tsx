import {useEffect, useRef, useState} from 'react'
import {googleClientId, googleSignIn, loadGoogle, passkeyLogin, passkeyRegister, setToken, type AuthResult} from '../day/auth'
import {useLang} from '../i18n'
import {Button} from '../ui/Button'
import {PasskeyIcon} from '../ui/icons'
import BottomSheet from './BottomSheet'
import InAppNote from './InAppNote'
import {useBackClose} from './useBackClose'

type Problem = 'unsupported' | 'offline' | 'failed' | 'noKey' | null

const PROBLEM_TEXT = {
    unsupported: 'day.signIn.unsupported', offline: 'day.signIn.offline', failed: 'day.signIn.failed', noKey: 'day.signIn.noKey',
} as const;

/** What to say for a failed sign-in, and the short code shown under "did not work" so it can be looked up. */
export function signInProblem(code: string): {problem: Problem; detail: string | null} {
    if (code === 'unsupported' || code === 'offline') return {problem: code, detail: null};
    return {problem: 'failed', detail: code};
}

/** The sign-in buttons and notes, for a sheet or a window to hold. */
export function SignInBody({onSignedIn}: {onSignedIn: (token: string) => void}) {
    const {t, lang} = useLang();
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<Problem>(null);
    const [detail, setDetail] = useState<string | null>(null);
    const [offerCreate, setOfferCreate] = useState(false);
    const slot = useRef<HTMLDivElement>(null);
    const clientId = googleClientId();
    const done = useRef(onSignedIn);
    done.current = onSignedIn;

    const accept = (r: AuthResult) => {
        if (r.ok) { setToken(r.token); done.current(r.token); return; }
        const p = signInProblem(r.code);
        setProblem(p.problem);
        setDetail(p.detail);
    };
    const noCredential = (r: AuthResult) => !r.ok && (r.code === 'cancelled' || r.code === 'unknown_credential');

    const signIn = async () => {
        setBusy(true); setProblem(null);
        const r = await passkeyLogin();
        if (noCredential(r)) {
            setOfferCreate(true);
            if (!r.ok && r.code === 'unknown_credential') { setProblem('noKey'); setDetail(null); }
        } else accept(r);
        setBusy(false);
    };
    const create = async () => {
        setBusy(true); setProblem(null);
        const r = await passkeyRegister();
        if (!noCredential(r)) accept(r); // a dismissed prompt is not an error
        setBusy(false);
    };

    useEffect(() => {
        const el = slot.current;
        if (!clientId || !el) return;
        let live = true;
        void loadGoogle(clientId, async credential => {
            if (!live) return;
            setProblem(null);
            accept(await googleSignIn(credential));
        }, el, {lang, dark: window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false});
        return () => { live = false; };
    }, [clientId, lang]);

    return (
        <>
            <InAppNote/>
            <Button full className="mt-3 py-3" disabled={busy} onClick={offerCreate ? create : signIn}>
                <span className="inline-flex items-center justify-center gap-2"><PasskeyIcon size={20}/>{offerCreate ? t('day.signIn.create') : t('day.signIn.passkey')}</span>
            </Button>
            {offerCreate && <Button variant="plain" full className="mt-2 py-3" disabled={busy} onClick={signIn}>{t('day.signIn.passkey')}</Button>}
            {/* Light colour scheme on the frame's element, as inside Google's frame: otherwise a dark page gives it a white backdrop. */}
            {clientId && <div id="google-slot" ref={slot} className="mt-3 flex min-h-[44px] justify-center [color-scheme:light]"/>}
            <p className="m-0 mt-3 text-subhead text-ink-2">{t('day.signIn.kept')}</p>
            {problem && <p role="alert" className="m-0 mt-2 text-subhead text-danger">{t(PROBLEM_TEXT[problem])}
                {problem === 'failed' && detail && <span className="block text-footnote text-ink-2">{t('day.signIn.code')} {detail}</span>}</p>}
        </>
    );
}

/** Sign in with a passkey (or Google, when configured). Not wired into any screen yet. */
/** `plain` asks just to sign in (from More → Account), not to add tracks. */
export default function SignInSheet({open, onClose, onSignedIn, plain = false}: {open: boolean; onClose: () => void; onSignedIn: (token: string) => void; plain?: boolean}) {
    const {t} = useLang();
    useBackClose(open, onClose);
    return (
        <BottomSheet open={open} onClose={onClose} kind="task" title={t(plain ? 'account.signIn' : 'day.signIn.title')}>
            <SignInBody onSignedIn={onSignedIn}/>
        </BottomSheet>
    );
}
