import {useLang} from '../i18n'
import {controlBox, controlButton} from './controls'

/** The top-bar button that opens the offline maps sheet. */
export default function OfflineControl({onClick}: { onClick: () => void }) {
    const {t} = useLang();
    return (
        <div className={controlBox}>
            <button onClick={onClick} className={controlButton} title={t('offline.open')} aria-label={t('offline.open')}
                    data-testid="offline">
                <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none"
                     strokeLinecap="round" strokeLinejoin="round" className="text-gray-700">
                    <path d="M8 17H6.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 17.5 9 4 4 0 0 1 17 17h-1"></path>
                    <path d="M12 12v9"></path>
                    <path d="m8.5 17.5 3.5 3.5 3.5-3.5"></path>
                </svg>
            </button>
        </div>
    );
}
