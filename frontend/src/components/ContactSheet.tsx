import {useState} from 'react'
import {type Lang, STRINGS, useLang} from '../i18n'
import {buttonClass, Button} from '../ui/Button'
import {ListGroup} from '../ui/List'
import BottomSheet from './BottomSheet'
import {useBackClose} from './useBackClose'

/** The address the privacy notice names too (public/adatvedelem/index.html). */
export const CONTACT_EMAIL = 'info@siterkep.hu'

/** An email to the site with what helps to find a problem: the app's version and the map spot. The person sees both and can delete them. */
export function contactHref(lang: Lang, spot: string, version: string = __APP_VERSION__): string {
    const t = STRINGS[lang];
    // Line ends in a mailto address are CR LF (RFC 6068).
    const body = ['', '', '---', `${t['contact.spot']}: ${spot}`, `${t['contact.version']}: ${version}`].join('\r\n');
    return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('siterkep.hu')}&body=${encodeURIComponent(body)}`;
}

/** The address of the view on the map alone: no shared pin, route or invite that the page was opened with. */
export const spotUrl = ({origin, pathname, hash}: Pick<Location, 'origin' | 'pathname' | 'hash'>): string =>
    origin + pathname + (/^#\d/.test(hash) ? hash : '');

function ContactContent() {
    const {lang, t} = useLang();
    const [copy, setCopy] = useState<'copied' | 'failed' | null>(null);
    const onCopy = () => {
        const done = navigator.clipboard?.writeText(CONTACT_EMAIL) ?? Promise.reject();
        done.then(() => setCopy('copied'), () => setCopy('failed'));
    };
    return (
        <div className="flex flex-col gap-4">
            <p className="m-0 text-body text-ink">{t('contact.lead')}</p>
            <a href={contactHref(lang, spotUrl(window.location))} data-testid="contact-mail"
               className={`${buttonClass('primary', {full: true})} flex items-center justify-center no-underline`}>{t('contact.write')}</a>
            <p className="m-0 text-subhead text-ink-2">{t('contact.note')}</p>
            <ListGroup label={t('contact.noApp')}>
                <div className="flex items-center gap-3 px-4 py-2 min-h-[44px]">
                    <span className="flex-1 min-w-0 break-all text-body text-ink select-all">{CONTACT_EMAIL}</span>
                    <Button variant="plain" small data-testid="contact-copy" onClick={onCopy}>{t(copy === 'copied' ? 'account.copied' : 'account.copy')}</Button>
                </div>
            </ListGroup>
            <p role="status" className="m-0 text-subhead text-ink-2 empty:hidden">{copy === 'failed' ? t('contact.copyFailed') : ''}</p>
        </div>
    );
}

/** How to reach the people behind the site, without an account. */
export default function ContactSheet({open, onClose}: {open: boolean; onClose: () => void}) {
    const {t} = useLang();
    useBackClose(open, onClose);
    return <BottomSheet open={open} onClose={onClose} title={t('more.contact')}><ContactContent/></BottomSheet>;
}
