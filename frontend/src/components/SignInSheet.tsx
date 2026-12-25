import {useEffect, useRef, useState} from 'react'
import {googleClientId, googleSignIn, loadGoogle, passkeyLogin, passkeyRegister, setToken, type AuthResult} from '../day/auth'
import {useLang} from '../i18n'
import {Button} from '../ui/Button'
import {PasskeyIcon} from '../ui/icons'
import {PrivacyLink} from '../ui/PrivacyLink'
import BottomSheet from './BottomSheet'
import InAppNote from './InAppNote'
import {useBackClose} from './useBackClose'

type Problem = 'unsupported' | 'offline' | 'failed' | 'noKey' | 'notVerified' | null

const PROBLEM_TEXT = {
    unsupported: 'day.signIn.unsupported', offline: 'day.signIn.offline', failed: 'day.signIn.failed', noKey: 'day.signIn.noKey', notVerified: 'day.signIn.notVerified',
} as const;

/** What to say for a failed sign-in, and the short code shown under "did not work" so it can be looked up. */
export function signInProblem(code: string): {problem: Problem; detail: string | null} {
    if (code === 'unsupported' || code === 'offline') return {problem: code, detail: null};
    if (code === 'user_not_verified') return {problem: 'notVerified', detail: null};
    return {problem: 'failed', detail: code};
}

/** The sign-in buttons and notes, for a sheet or a window to hold. */
export function SignInBody({onSignedIn}: {onSignedIn: (token: string) => void}) {
    const {t, lang} = useLang();
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<Problem>(null);
    const [detail, setDetail] = useState<string | null>(null);
    const [cancelled, setCancelled] = useState(false);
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
    const signIn = async () => {
        setBusy(true); setProblem(null); setCancelled(false);
        const r = await passkeyLogin();
        // A closed prompt: the phone may have had no key to offer, so say what to do next. The buttons stay where they are.
        if (!r.ok && r.code === 'cancelled') setCancelled(true);
        else if (!r.ok && r.code === 'unknown_credential') { setProblem('noKey'); setDetail(null); }
        else accept(r);
        setBusy(false);
    };
    const create = async () => {
        setBusy(true); setProblem(null); setCancelled(false);
        const r = await passkeyRegister();
        if (r.ok || r.code !== 'cancelled') accept(r); // a dismissed prompt is not an error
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
            <Button full className="mt-3 py-3" disabled={busy} onClick={signIn}>
                <span className="inline-flex items-center justify-center gap-2"><span className="shrink-0"><PasskeyIcon size={24}/></span>{t('day.signIn.passkey')}</span>
            </Button>
            {/* Light colour scheme on the frame's element, as inside Google's frame: otherwise a dark page gives it a white backdrop. */}
            {clientId && <div id="google-slot" ref={slot} className="mt-3 flex min-h-[44px] justify-center [color-scheme:light]"/>}
            {cancelled && <p role="status" data-testid="sign-in-cancelled" className="m-0 mt-2 text-subhead text-ink-2">{t('day.signIn.cancelled')}</p>}
            {problem && <p role="alert" className="m-0 mt-2 text-subhead text-danger">{t(PROBLEM_TEXT[problem])}
                {problem === 'failed' && detail && <span className="block text-footnote text-ink-2">{t('day.signIn.code')} {detail}</span>}</p>}
            <div data-testid="sign-in-new" className="mt-4 pt-4 border-t border-separator">
                <p className="m-0 text-subhead text-ink-2">{t('day.signIn.new')}</p>
                <Button variant="secondary" full className="mt-2 py-3" disabled={busy} onClick={create}>{t('day.signIn.create')}</Button>
            </div>
            <p className="m-0 mt-3 text-footnote text-ink-2">{t('day.signIn.kept')} <PrivacyLink/></p>
        </>
    );
}

/** Sign in with a passkey (or Google, when configured). `plain` asks just to sign in (from More → Account), not to add tracks. */
export default function SignInSheet({open, onClose, onSignedIn, plain = false}: {open: boolean; onClose: () => void; onSignedIn: (token: string) => void; plain?: boolean}) {
    const {t} = useLang();
    useBackClose(open, onClose);
    return (
        <BottomSheet open={open} onClose={onClose} kind="task" title={t(plain ? 'account.signIn' : 'day.signIn.title')}>
            <SignInBody onSignedIn={onSignedIn}/>
        </BottomSheet>
    );
}
