// Where the bottom bars (the minimised route, following) sit when the sun panel is also showing.
// The panel is flush with the bottom on phones and 32 px up at the right on wider screens; the bar
// goes just above it rather than covering its Sun day control.

const GAP = 8
const WIDE_BOTTOM = 32
/** Height of the phone bottom bar, without the home-indicator padding (the bar adds that itself). */
export const BOTTOM_BAR = 56

/** CSS `bottom` for a bar above the sun panel, or undefined to keep the bar's own place. */
export function barBottom(panelHeight: number, wide: boolean, bottomBar = false): string | undefined {
  if (bottomBar && !wide) return `calc(${BOTTOM_BAR + GAP + panelHeight}px + env(safe-area-inset-bottom))`
  return panelHeight > 0 ? `${panelHeight + GAP + (wide ? WIDE_BOTTOM : 0)}px` : undefined
}

/** How far the map key lifts: above the bar (its measured height, gap included) and, on phones, the panel. */
export function legendLift(o: {barShown: boolean; barHeight: number; panelHeight: number; wide: boolean; bottomBar?: boolean}): number {
  const panel = o.wide ? 0 : o.panelHeight
  const below = o.bottomBar && !o.wide ? BOTTOM_BAR : 0
  if (o.barShown) return below + o.barHeight + panel
  if (below > 0) return below + GAP + panel
  return panel > 0 ? panel + GAP : 0
}

/** Bottom padding that keeps the you-are-here dot clear of the bar and the panel under it. */
export function locatePadding(o: {barShown: boolean; barHeight: number; panelHeight: number; bottomBar?: boolean}): number {
  return o.barShown ? o.barHeight + o.panelHeight + (o.bottomBar ? BOTTOM_BAR : 0) : 0
}

/** Narrower than this, a wide window's sun panel sits above the layer switch (SunPanel's `max-[820px]`), and the
 *  credits button keeps its own place under it. */
export const SUN_RAISED_BELOW = 820
/** How far up it sits there (SunPanel's `bottom-[92px]`). */
const SUN_RAISED_BOTTOM = 92

/** CSS `bottom` of the map's credits button: above the route or guide bar, the sun panel and, on phones, the bottom bar; undefined keeps its own place. */
export function attributionBottom(o: {panelHeight: number; wide: boolean; bottomBar: boolean; barShown?: boolean; barHeight?: number}): string | undefined {
  const bar = o.barShown ? o.barHeight ?? 0 : 0
  if (bar > 0) return `calc(${bar + o.panelHeight + (o.bottomBar && !o.wide ? BOTTOM_BAR : 0)}px + env(safe-area-inset-bottom))`
  if (o.wide) return o.panelHeight > 0 ? `${o.panelHeight + WIDE_BOTTOM}px` : undefined
  if (o.bottomBar) return `calc(${BOTTOM_BAR + o.panelHeight}px + env(safe-area-inset-bottom))`
  return o.panelHeight > 0 ? `${o.panelHeight}px` : undefined
}

/** CSS `bottom` of the slope's card in the sun view: on the time panel, wherever SunPanel puts that panel. */
export function sunCardBottom(o: {panelHeight: number; wide: boolean; viewportWidth: number; bottomBar: boolean}): string | undefined {
  if (o.panelHeight <= 0) return undefined
  if (o.wide) return `${o.panelHeight + GAP + (o.viewportWidth < SUN_RAISED_BELOW ? SUN_RAISED_BOTTOM : WIDE_BOTTOM)}px`
  return o.bottomBar ? `calc(${BOTTOM_BAR + o.panelHeight}px + env(safe-area-inset-bottom))` : `${o.panelHeight}px`
}

/** The key card's width: the layer switch (200 px), the key button and padding, and 8 px of margin each side. */
const LEGEND_CARD = 272
/** What the colour strip adds to a closed card's button. */
const LEGEND_STRIP = 64

/** The map key as a card (from 640 px) or as the compact bar that opens the layers sheet. A left panel pushes the
 * card right by `layersOffset` and a right panel takes `rightOffset` off the other side; when the card no longer
 * fits between them, the compact bar takes its place. */
export function legendForm(wide: boolean, viewportWidth: number, layersOffset: number, rightOffset = 0, closed = false): 'card' | 'bar' {
  if (!wide) return 'bar'
  return Number.isFinite(viewportWidth) && viewportWidth - layersOffset - rightOffset < LEGEND_CARD + (closed ? LEGEND_STRIP : 0) ? 'bar' : 'card'
}

/** CSS `right` of the map's credits button: clear of a right panel; undefined keeps its own place. */
export function attributionRight(rightWidth: number): string | undefined {
  return rightWidth > 0 ? `${rightWidth}px` : undefined
}

/** Whether the map key starts open: only where it leaves most of the map free. */
export const legendStartsOpen = (w: number, h: number): boolean => w >= 1024 && h >= 700

/** What the first view leaves free round the edges: the top bar, the bottom bar, and the key where it starts open. */
export function openingPadding(w: number, h: number): {top: number; right: number; bottom: number; left: number} {
  return legendStartsOpen(w, h) ? {top: 60, right: 20, bottom: 40, left: 300} : {top: 60, right: 10, bottom: 80, left: 10}
}
