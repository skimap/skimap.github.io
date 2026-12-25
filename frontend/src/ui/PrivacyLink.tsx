import {useLang} from '../i18n'

/** The privacy notice, linked from every screen that asks for something. */
export function PrivacyLink({className = ''}: {className?: string}) {
    const {t} = useLang();
    return <a href="adatvedelem/" target="_blank" rel="noopener"
              className={`text-accent-text font-semibold underline rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text ${className}`}>{t('privacy.link')}</a>;
}
