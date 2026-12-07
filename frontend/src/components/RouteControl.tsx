import {useLang} from '../i18n'
import {controlBox, controlButton} from './controls'

/** The top-bar button that opens the route sheet. */
export default function RouteControl({onClick}: { onClick: () => void }) {
    const {t} = useLang();
    return (
        <div className={controlBox}>
            <button onClick={onClick} className={controlButton} title={t('route.open')} aria-label={t('route.open')}
                    data-testid="route">
                <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none"
                     strokeLinecap="round" strokeLinejoin="round" className="text-gray-700">
                    <circle cx="6" cy="19" r="2.5"></circle>
                    <circle cx="18" cy="5" r="2.5"></circle>
                    <path d="M8.5 19H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.5"></path>
                </svg>
            </button>
        </div>
    );
}
