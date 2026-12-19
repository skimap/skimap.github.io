// Where the bottom bars (the minimised route, following) sit when the sun panel is also showing.
// The panel is flush with the bottom on phones and 32 px up at the right on wider screens; the bar
// goes just above it rather than covering its Sun day control.

const GAP = 8
const WIDE_BOTTOM = 32

/** CSS `bottom` for a bar above the sun panel, or undefined to keep the bar's own place. */
export function barBottom(panelHeight: number, wide: boolean): string | undefined {
  return panelHeight > 0 ? `${panelHeight + GAP + (wide ? WIDE_BOTTOM : 0)}px` : undefined
}

/** How far the map key lifts: above the bar (its measured height, gap included) and, on phones, the panel. */
export function legendLift(o: {barShown: boolean; barHeight: number; panelHeight: number; wide: boolean}): number {
  const panel = o.wide ? 0 : o.panelHeight
  if (o.barShown) return o.barHeight + panel
  return panel > 0 ? panel + GAP : 0
}

/** Bottom padding that keeps the you-are-here dot clear of the bar and the panel under it. */
export function locatePadding(o: {barShown: boolean; barHeight: number; panelHeight: number}): number {
  return o.barShown ? o.barHeight + o.panelHeight : 0
}
