import type {KeyboardEvent} from 'react'

/** Arrow keys inside a group of buttons with role=radio: they move the choice, as they do for real radio buttons.
 *  Only the chosen one is a stop for Tab (see radioTab). */
export function radioKeys(e: KeyboardEvent<HTMLElement>) {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')]
    const at = all.indexOf(document.activeElement as HTMLButtonElement)
    if (at < 0) return
    e.preventDefault()
    const next = all[(at + step + all.length) % all.length]
    next.focus()
    next.click()
}

/** The tabIndex of a radio button: the chosen one, or the first while nothing is chosen. */
export const radioTab = (on: boolean, first: boolean, any: boolean): 0 | -1 => (on || (!any && first) ? 0 : -1)
