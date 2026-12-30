import type {ReactNode} from 'react'
import {Button} from './Button'

interface IconActionProps {
    icon: ReactNode;
    /** The one word that shows. */
    word: string;
    /** The whole sentence: the button's name and its tooltip. */
    says: string;
    onClick?: () => void;
    disabled?: boolean;
}

/** The sentence, with the word in front of it when it does not have it: who says the word that shows must find the button. */
export function actionName(word: string, says: string): string {
    const plain = (s: string) => ' ' + s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    return plain(says).includes(plain(word)) ? says : `${word}: ${says}`;
}

/** An icon over its word. Several share a row (flex-wrap), and one goes to a new line before its word is cut. */
export function IconTile({icon, word, says, onClick, disabled}: IconActionProps) {
    return (
        <button type="button" aria-label={actionName(word, says)} title={says} onClick={onClick} disabled={disabled}
                className="press flex-1 basis-0 min-w-fit min-h-[68px] px-0.5 py-2 flex flex-col items-center justify-center gap-1 rounded-btn bg-surface-2 text-accent-text active:opacity-70 disabled:opacity-40 disabled:cursor-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text">
            {icon}
            <span className="text-footnote font-semibold text-ink">{word}</span>
        </button>
    );
}

const HALF = 'flex-1 basis-0 min-w-fit min-h-[50px] !px-2 flex items-center justify-center gap-2';

/** An icon beside its word; two share a row. */
export function IconHalf({icon, word, says, onClick, primary}: IconActionProps & {primary?: boolean}) {
    return (
        <Button variant={primary ? 'primary' : 'secondary'} aria-label={actionName(word, says)} title={says} onClick={onClick} className={HALF}>
            {icon}
            <span>{word}</span>
        </Button>
    );
}

/** The half that ends something. While `asking` it is the whole row and says in full what the next tap does; the row
 *  leaves the other half out then. It stays the same button, so a keyboard stays on it. */
export function IconEnd({icon, word, says, onClick, ask, asking}: IconActionProps & {ask: string; asking: boolean}) {
    return (
        <Button variant={asking ? 'destructive-confirm' : 'destructive'} aria-label={asking ? undefined : actionName(word, says)} title={asking ? undefined : says}
                onClick={onClick} className={asking ? 'w-full min-h-[50px]' : HALF}>
            {asking ? ask : <>{icon}<span>{word}</span></>}
        </Button>
    );
}
