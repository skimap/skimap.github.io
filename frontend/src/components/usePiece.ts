import {useLayoutEffect, type RefObject} from 'react'
import {pieceCame, pieceLeft, type PieceKind} from '../ui/pieces'
import {isWide} from './useSheetMotion'

/** The same objects each time: a piece is known by its name. */
export const SEARCH: PieceKind = {name: 'search', away: -76, fades: true};
export const BOTTOM: PieceKind = {name: 'bottom', away: 100, fades: false};
export const SUN: PieceKind = {name: 'sun', away: 260, fades: false};
export const POINTS: PieceKind = {name: 'points', away: -190, fades: true, planner: true};

/** What is in `ref` comes in from its side and leaves to it (ui/pieces.ts). On a laptop only the search does. */
export function usePiece(ref: RefObject<HTMLElement>, kind: PieceKind, shown = true): void {
    useLayoutEffect(() => {
        const el = ref.current, parent = el?.parentElement;
        if (!shown || !el || !parent || (isWide() && kind !== SEARCH)) return;
        pieceCame(kind, el);
        return () => {
            const row = el.offsetParent as HTMLElement | null;
            if (row !== parent || !row.parentElement || getComputedStyle(el).position === 'absolute') { pieceLeft(kind, el, parent); return; }
            // One in a row of others: its picture must not push them.
            pieceLeft(kind, el, row.parentElement, {position: 'absolute', zIndex: '1000', left: `${row.offsetLeft + el.offsetLeft}px`, top: `${row.offsetTop + el.offsetTop}px`, width: `${el.offsetWidth}px`});
        };
    }, [ref, kind, shown]);
}
