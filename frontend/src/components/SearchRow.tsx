import {useRef, type ReactNode} from 'react'
import {SEARCH, usePiece} from './usePiece'

/** The search field; on phones the account button sits to its right in the same row, and the field narrows for it. */
export default function SearchRow({account, children}: {account?: ReactNode; children: ReactNode}) {
    const row = useRef<HTMLDivElement>(null);
    usePiece(row, SEARCH);
    return (
        <div ref={row} className="pointer-events-auto w-full sm:col-start-1 sm:row-start-1 flex items-center gap-2">
            <div role="search" className="flex-1 min-w-0">{children}</div>
            {account && <div className="shrink-0 glass rounded-full shadow-control">{account}</div>}
        </div>
    );
}
