import {useState} from 'react'
import {ADD_DAY_URL} from '../day/dayLink'
import {inAppBrowser, type InApp} from '../day/inAppBrowser'
import {useLang} from '../i18n'
import {Button} from '../ui/Button'

/** Says that signing in is likely to fail here, and gives the address to take along. Nothing in a phone's own browser. */
export function InAppNoteView({app, copied, onCopy}: {
    app: InApp | null;
    /** null: not tried yet; false: the browser refused, so the address is shown to select. */
    copied: boolean | null;
    onCopy: () => void;
}) {
    const {t} = useLang();
    if (!app) return null;
    return (
        <div data-testid="in-app-note" className="flex flex-col items-start gap-3 p-4 rounded-tile bg-surface-2">
            <p className="m-0 text-body text-ink">{t(app === 'facebook' ? 'day.inApp.facebook' : 'day.inApp.instagram')}</p>
            <Button full onClick={onCopy}>{t('day.copyLink')}</Button>
            {copied === true && <p role="status" className="m-0 text-subhead font-semibold text-ink">{t('share.done')}</p>}
            {copied === false && <p role="status" className="m-0 text-body text-ink break-all select-all">{ADD_DAY_URL}</p>}
        </div>
    );
}

export default function InAppNote() {
    const [copied, setCopied] = useState<boolean | null>(null);
    const copy = async () => {
        try { await navigator.clipboard.writeText(ADD_DAY_URL); setCopied(true); } catch { setCopied(false); }
    };
    return <InAppNoteView app={inAppBrowser(navigator.userAgent ?? '')} copied={copied} onCopy={() => void copy()}/>;
}
