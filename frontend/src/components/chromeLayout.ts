import type {SheetId} from './sheets'

/** Width of a side panel, and the gap kept between it and the controls it pushes aside. */
export const PANEL_WIDTH = 420
export const PANEL_GAP = 16
/** A phone held sideways and a small tablet: under half of the width, so that the map keeps the rest, but never less than a small phone shows. */
const PANEL_SHARE = 0.45, PANEL_MIN = 320

/** The route panel and the friends panel share the screen only from this width (two 420 px panels leave 228 px). */
export const SIDE_BY_SIDE_FROM = 1100
/** The row the toolbar takes at the top right (its buttons are 44 px, plus padding) and the gap under it. */
export const TOOLBAR_ROW = 52
const ROW_GAP = 8
/** The room the search (300 px) and a toolbar of icons (up to 230 px with the account button) need side by side, with margins. */
export const SEARCH_AND_TOOLBAR = 546

export const sideBySide = (wide: boolean, viewportWidth: number): boolean => wide && viewportWidth >= SIDE_BY_SIDE_FROM

export interface ChromeInput {
  wide: boolean
  /** The top sheet of the sheets state. */
  top: SheetId | null
  route: 'open' | 'min' | 'none'
  sharing: boolean
  /** What a sign-in on top is for: from 640 px it shows inside that window instead of a sheet. */
  signInFor?: 'account' | 'day' | null
  /** Window width in px; missing means 1280. */
  viewportWidth?: number
  /** The account window is docked beside the map (the Reports tab with a track shown): a right panel, no modal. */
  dock?: boolean
}

export interface ChromeLayout {
  leftPanel: 'route' | null
  rightPanel: 'group' | 'reports' | null
  modal: 'account' | 'day' | null
  popover: 'group' | null
  searchHidden: boolean
  bottomBar: boolean
  /** Push the layers control right by this many px (the left panel is there). */
  layersOffset: number
  /** Push the right-hand toolbar left by this many px (the right panel is there). */
  toolbarOffset: number
  /** The toolbar shows icons only (a right panel leaves it little room). */
  toolbarCompact: boolean
  /** Widths of the panels, 0 when closed: 420, or less when the screen is narrow or both are open. */
  leftWidth: number
  rightWidth: number
}

// Where each window lives. Phones keep bottom sheets and a bottom bar; from 640 px the route is a
// left panel, a shared group a right panel (or a popover while not sharing), and the account and
// day views are modal windows.
export function chromeLayout({ wide, top, route, sharing, signInFor = null, viewportWidth = 1280, dock = false }: ChromeInput): ChromeLayout {
  if (!wide) {
    return { leftPanel: null, rightPanel: null, modal: null, popover: null, searchHidden: route === 'open', bottomBar: route !== 'open', layersOffset: 0, toolbarOffset: 0, toolbarCompact: false, leftWidth: 0, rightWidth: 0 }
  }
  const docked = dock && top === 'account'
  const rightPanel = top === 'group' && sharing ? 'group' : docked ? 'reports' : null
  // Under 1100 px the friends panel minimises the route to its bar instead of sharing the screen.
  const leftPanel = route === 'open' && (rightPanel === null || sideBySide(wide, viewportWidth)) ? 'route' : null
  const popover = top === 'group' && !sharing ? 'group' : null
  const modal = docked ? null : top === 'account' || top === 'day' ? top : top === 'signIn' && signInFor ? signInFor : null
  const both = leftPanel !== null && rightPanel !== null
  const width = Math.max(0, both ? Math.min(PANEL_WIDTH, Math.floor(viewportWidth / 2) - 8) : Math.min(PANEL_WIDTH, viewportWidth - 16, Math.max(PANEL_MIN, Math.round(viewportWidth * PANEL_SHARE))))
  const leftWidth = leftPanel ? width : 0
  const rightWidth = rightPanel ? width : 0
  return {
    leftPanel,
    rightPanel,
    modal,
    popover,
    // A right panel leaves the search and the toolbar one row's width: too little under about 950 px, so the search goes.
    searchHidden: leftPanel !== null || (rightPanel !== null && viewportWidth - rightWidth - PANEL_GAP < SEARCH_AND_TOOLBAR),
    bottomBar: false,
    layersOffset: leftPanel ? leftWidth + PANEL_GAP : 0,
    toolbarOffset: rightPanel ? rightWidth + PANEL_GAP : 0,
    toolbarCompact: rightPanel !== null,
    leftWidth,
    rightWidth,
  }
}

const BAR_GAP = 12

/** Where the top bar (status line, map controls) sits: clear of the side panels by 12 px on a laptop, below
 * the route card on a phone. Nothing open: undefined, the default place. */
export function topBarStyle({ leftWidth, rightWidth, cardHeight, belowToolbar = false }: { leftWidth: number; rightWidth: number; cardHeight: number; /** The search is hidden: the toolbar has the first row to itself. */ belowToolbar?: boolean }): { left?: string; right?: string; top?: string } | undefined {
  const style: { left?: string; right?: string; top?: string } = {}
  if (leftWidth > 0) style.left = `${leftWidth + BAR_GAP}px`
  if (rightWidth > 0) style.right = `${rightWidth + BAR_GAP}px`
  if (cardHeight > 0) style.top = `calc(0.5rem + env(safe-area-inset-top) + ${cardHeight + 8}px)`
  else if (belowToolbar) style.top = `calc(0.5rem + env(safe-area-inset-top) + ${TOOLBAR_ROW + ROW_GAP}px)`
  return Object.keys(style).length ? style : undefined
}

/** From the toolbar's right edge to the compass's left edge: padding, the account and More buttons with their
 * gaps, and the compass (44 px, under the location button). The account button is counted even where there is none. */
const COMPASS_REACH = 4 + 36 + 4 + 44 + 4 + 44
/** The widest the status line gets from 640 px. */
const STATUS_MAX = 420

/** Whether the compass, hanging under the toolbar while the map is turned, would cover the status line: the line
 * then goes below it. */
export function statusBelowCompass({ leftWidth, rightWidth, toolbarOffset }: Pick<ChromeLayout, 'leftWidth' | 'rightWidth' | 'toolbarOffset'>,
  { viewportWidth, wide, turned }: { viewportWidth: number; wide: boolean; turned: boolean }): boolean {
  if (!wide || !turned) return false
  const statusLeft = leftWidth > 0 ? leftWidth + BAR_GAP : 8
  const statusRight = statusLeft + Math.min(STATUS_MAX, topBarWidth({ leftWidth, rightWidth, viewportWidth }))
  return viewportWidth - (toolbarOffset || 8) - COMPASS_REACH < statusRight
}

/** The width the top bar has between the panels (its sides default to 8 px). */
export function topBarWidth({ leftWidth, rightWidth, viewportWidth }: { leftWidth: number; rightWidth: number; viewportWidth: number }): number {
  const left = leftWidth > 0 ? leftWidth + BAR_GAP : 8
  const right = rightWidth > 0 ? rightWidth + BAR_GAP : 8
  return Math.max(0, viewportWidth - left - right)
}

/** The top bar's layout from 640 px: three columns with the search in the first, or, with the search hidden,
 * a plain column so the status line takes the whole width. */
export function topBarGrid(searchHidden: boolean): string {
  return searchHidden ? 'sm:flex sm:flex-col sm:items-start' : 'sm:grid sm:grid-cols-[300px_minmax(0,1fr)_auto] sm:items-start'
}

/** What pressing the Friends button does: close the window when it is the top one, else open it. */
export function friendsPress(top: SheetId | null): 'open' | 'close' {
  return top === 'group' ? 'close' : 'open'
}
