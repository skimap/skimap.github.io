import type {SheetId} from './sheets'

/** Width of a side panel, and the gap kept between it and the controls it pushes aside. */
export const PANEL_WIDTH = 420
export const PANEL_GAP = 16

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
}

export interface ChromeLayout {
  leftPanel: 'route' | null
  rightPanel: 'group' | null
  modal: 'account' | 'day' | null
  popover: 'group' | null
  searchHidden: boolean
  bottomBar: boolean
  /** Push the layers control right by this many px (the left panel is there). */
  layersOffset: number
  /** Push the right-hand toolbar left by this many px (the right panel is there). */
  toolbarOffset: number
  /** Widths of the panels, 0 when closed: 420, or less when the screen is narrow or both are open. */
  leftWidth: number
  rightWidth: number
}

// Where each window lives. Phones keep bottom sheets and a bottom bar; from 640 px the route is a
// left panel, a shared group a right panel (or a popover while not sharing), and the account and
// day views are modal windows.
export function chromeLayout({ wide, top, route, sharing, signInFor = null, viewportWidth = 1280 }: ChromeInput): ChromeLayout {
  if (!wide) {
    return { leftPanel: null, rightPanel: null, modal: null, popover: null, searchHidden: route === 'open', bottomBar: route !== 'open', layersOffset: 0, toolbarOffset: 0, leftWidth: 0, rightWidth: 0 }
  }
  const leftPanel = route === 'open' ? 'route' : null
  const rightPanel = top === 'group' && sharing ? 'group' : null
  const popover = top === 'group' && !sharing ? 'group' : null
  const modal = top === 'account' || top === 'day' ? top : top === 'signIn' && signInFor ? signInFor : null
  const both = leftPanel !== null && rightPanel !== null
  const width = Math.max(0, both ? Math.min(PANEL_WIDTH, Math.floor(viewportWidth / 2) - 8) : Math.min(PANEL_WIDTH, viewportWidth - 16))
  const leftWidth = leftPanel ? width : 0
  const rightWidth = rightPanel ? width : 0
  return {
    leftPanel,
    rightPanel,
    modal,
    popover,
    searchHidden: leftPanel !== null,
    bottomBar: false,
    layersOffset: leftPanel ? leftWidth + PANEL_GAP : 0,
    toolbarOffset: rightPanel ? rightWidth + PANEL_GAP : 0,
    leftWidth,
    rightWidth,
  }
}

/** Where the top bar (status line, map controls) sits: right of the left panel on a laptop, below the route
 * card on a phone. Both 0: the default place. */
export function topBarStyle(leftPanelWidth: number, cardHeight: number): { left?: string; top?: string } | undefined {
  if (leftPanelWidth > 0) return { left: `${leftPanelWidth + 8}px` }
  if (cardHeight > 0) return { top: `calc(0.5rem + env(safe-area-inset-top) + ${cardHeight + 8}px)` }
  return undefined
}
