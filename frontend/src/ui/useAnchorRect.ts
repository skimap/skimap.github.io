import {RefObject, useEffect, useState} from 'react'

interface Rect { left: number; top: number; right: number; bottom: number; width: number; height: number }

const FALLBACK_SIZE = 44

/** Where a popover anchors when its button is not on screen (opened from the menu, a chip or a
 * marker before the toolbar mounted): the top right, just under the top bar, right-aligned at the
 * viewport edge less `inset` (the right panel's room). */
export function fallbackAnchor(viewportWidth: number, inset = 0): Rect {
  const right = Math.max(FALLBACK_SIZE, viewportWidth - Math.max(8, inset))
  const top = 8
  return { left: right - FALLBACK_SIZE, right, top, bottom: top + FALLBACK_SIZE, width: FALLBACK_SIZE, height: FALLBACK_SIZE }
}

/** The element's rect, else the fallback. A button inside a bar marked `data-popover-bar` anchors to the bottom of
 * that bar, so the card hangs clear of the whole bar. */
export function resolveAnchor(el: { getBoundingClientRect(): Rect; closest?(selector: string): { getBoundingClientRect(): Rect } | null } | null, viewportWidth: number, inset = 0): Rect {
  if (!el) return fallbackAnchor(viewportWidth, inset)
  const own = el.getBoundingClientRect()
  const bar = el.closest?.('[data-popover-bar]')?.getBoundingClientRect()
  // a DOMRect has no own properties to spread: name the fields
  return bar && bar.bottom > own.bottom ? { left: own.left, top: own.top, right: own.right, bottom: bar.bottom, width: own.width, height: bar.bottom - own.top } : own
}

/** The anchor's rect while `active`, read again on window resize and when `wide` flips, so it never
 * goes stale. Never null while active: a missing button falls back to the top right. */
export function useAnchorRect(ref: RefObject<HTMLElement>, active: boolean, wide: boolean, inset = 0): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null)
  useEffect(() => {
    if (!active) { setRect(null); return }
    const read = () => setRect(resolveAnchor(ref.current, window.innerWidth, inset) as DOMRect)
    read()
    window.addEventListener('resize', read)
    return () => window.removeEventListener('resize', read)
  }, [ref, active, wide, inset])
  return rect
}
