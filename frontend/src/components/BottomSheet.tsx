import {ReactNode, useEffect} from 'react'
import {useLang} from '../i18n'

interface BottomSheetProps {
    open: boolean;
    onClose: () => void;
    children: ReactNode;
    /** Accessible name of the sheet. */
    label?: string;
}

/** A sheet at the bottom of the screen on phones, a floating card bottom-right from 640 px
 * (the legend panel holds the bottom-left corner). */
export default function BottomSheet({open, onClose, children, label}: BottomSheetProps) {
    const {t} = useLang();
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);
    if (!open) return null;
    return (
        <section role="dialog" aria-label={label}
                 className="absolute z-[1100] left-0 right-0 bottom-0 max-h-[60vh] overflow-y-auto bg-white text-[#141a26]
                            rounded-t-[20px] shadow-[0_-2px_12px_rgba(20,26,38,.16)] px-[18px] pt-[10px] pb-[18px]
                            sm:left-auto sm:right-2 sm:bottom-8 sm:w-[380px] sm:rounded-[20px] sm:shadow-lg">
            <div className="w-10 h-[5px] rounded bg-[#c9cfda] mx-auto mb-1 sm:hidden" aria-hidden="true"/>
            <button type="button" onClick={onClose} aria-label={t('sheet.close')} title={t('sheet.close')}
                    className="absolute top-3 right-3 w-11 h-11 rounded-full bg-[#eef1f6] border-none cursor-pointer grid place-items-center">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#141a26" strokeWidth="2.4"
                     strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
            </button>
            {children}
        </section>
    );
}
