/** The ground of a chip in a row of choices, and over it the one mark that slides (useMark.ts). */
export function Marked({on}: {on: boolean}) {
    return <>
        <span aria-hidden="true" className="absolute inset-0 -z-20 rounded-full bg-surface-2"/>
        {on && <span data-mark="" aria-hidden="true" className="absolute inset-0 -z-10 rounded-full bg-accent"/>}
    </>;
}
