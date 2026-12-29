import {useLang} from '../i18n'
import {PersonIcon} from '../ui/icons'

/** The first letter of something the client already knows about the person, or null when there is none. */
export function accountInitial(name: string | null | undefined): string | null {
    const first = name?.trim().charAt(0) ?? '';
    return /\p{L}/u.test(first) ? first.toUpperCase() : null;
}

/** The round account button of the laptop toolbar: the person's initial when signed in, otherwise a person icon. */
export default function AccountButton({signedIn, initial, onClick, size = 'laptop'}: {signedIn: boolean; initial: string | null; onClick: () => void; /** 'phone': a 44 px target. */ size?: 'phone' | 'laptop'}) {
    const {t} = useLang();
    const look = signedIn ? 'bg-accent text-on-accent' : 'bg-surface-2 text-ink';
    return (
        <button type="button" aria-label={t('account.open')} title={t('account.open')} data-testid="account-button" onClick={onClick}
                className={`${size === 'phone' ? 'w-11 h-11' : 'w-9 h-9'} press shrink-0 rounded-full flex items-center justify-center text-subhead font-semibold active:opacity-70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text ${look}`}>
            {signedIn && initial ? initial : <PersonIcon size={20}/>}
        </button>
    );
}
