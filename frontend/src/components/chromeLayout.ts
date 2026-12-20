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
}

// Where each window lives. Phones keep bottom sheets and a bottom bar; from 640 px the route is a
// left panel, a shared group a right panel (or a popover while not sharing), and the account and
// day views are modal windows.
export function chromeLayout({ wide, top, route, sharing, signInFor = null }: ChromeInput): ChromeLayout {
  if (!wide) {
    return { leftPanel: null, rightPanel: null, modal: null, popover: null, searchHidden: false, bottomBar: route !== 'open', layersOffset: 0, toolbarOffset: 0 }
  }
  const leftPanel = route === 'open' ? 'route' : null
  const rightPanel = top === 'group' && sharing ? 'group' : null
  const popover = top === 'group' && !sharing ? 'group' : null
  const modal = top === 'account' || top === 'day' ? top : top === 'signIn' && signInFor ? signInFor : null
  return {
    leftPanel,
    rightPanel,
    modal,
    popover,
    searchHidden: leftPanel !== null,
    bottomBar: false,
    layersOffset: leftPanel ? PANEL_WIDTH + PANEL_GAP : 0,
    toolbarOffset: rightPanel ? PANEL_WIDTH + PANEL_GAP : 0,
  }
}
