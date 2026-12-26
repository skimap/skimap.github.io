import type {StringKey} from './i18n'

// The tour of the first opening: what it points at, in which order, and where its card goes. Tour.tsx draws it.

export type TourStepId = 'search' | 'colours' | 'route' | 'friends' | 'offline' | 'day'

export interface TourStep {
  id: TourStepId
  title: StringKey
  text: StringKey
  /** The things it may point at: the phone's and the laptop's. The first one on the screen counts. */
  target: string
}

const byId = (...ids: string[]) => ids.map(id => `[data-testid="${id}"]`).join(', ')

const STEPS: TourStep[] = [
  { id: 'search', title: 'tour.search', text: 'tour.searchText', target: '[role="search"]' },
  { id: 'colours', title: 'tour.colours', text: 'tour.coloursText', target: byId('legend') },
  { id: 'route', title: 'tour.route', text: 'tour.routeText', target: byId('bottom-route', 'search-route') },
  { id: 'friends', title: 'tour.friends', text: 'tour.friendsText', target: byId('bottom-group', 'toolbar-group') },
  { id: 'offline', title: 'tour.offline', text: 'tour.offlineText', target: byId('bottom-more', 'more') },
  // Last, because signing in is for this.
  { id: 'day', title: 'tour.day', text: 'tour.dayText', target: byId('bottom-day', 'toolbar-day') },
]

/** What this site has: a part that is switched off has no button to point at. */
export interface TourParts { routes: boolean; live: boolean; day: boolean }

export function tourSteps({ routes, live, day }: TourParts): TourStep[] {
  return STEPS.filter(s => (s.id !== 'route' || routes) && (s.id !== 'friends' || live) && (s.id !== 'day' || day))
}

export interface Box { left: number; top: number; right: number; bottom: number }

/** Where the card goes, as CSS: `top` or `bottom` in px, never both. */
export interface CardPlace { left: number; width: number; top?: number; bottom?: number; maxHeight: number }

const CARD_WIDTH = 360
/** Kept free between the card and the screen's edge, and between the card and what it points at. */
const MARGIN = 12
const GAP = 16
/** A card this tall fits any step at the normal text size; with less room beside its target it covers part of it. */
const CARD_ROOM = 200

/** Beside the target where the card hides none of it: under it, over it, or to its right when it is tall (the open
 *  key). No target: at the bottom. */
export function cardPlace(target: Box | null, screen: { width: number; height: number }): CardPlace {
  const width = Math.min(CARD_WIDTH, screen.width - 2 * MARGIN)
  const within = (left: number) => Math.max(MARGIN, Math.min(left, screen.width - width - MARGIN))
  const all = screen.height - 2 * MARGIN
  const centre = within((screen.width - width) / 2)
  if (!target) return { left: centre, width, bottom: MARGIN, maxHeight: all }
  const below = screen.height - target.bottom - GAP - MARGIN
  const above = target.top - GAP - MARGIN
  if (Math.max(below, above) >= CARD_ROOM) {
    const left = within((target.left + target.right - width) / 2)
    return below >= above ? { left, width, top: target.bottom + GAP, maxHeight: below } : { left, width, bottom: screen.height - target.top + GAP, maxHeight: above }
  }
  if (screen.width - target.right - GAP - MARGIN >= width) return { left: target.right + GAP, width, bottom: MARGIN, maxHeight: all }
  return { left: centre, width, bottom: MARGIN, maxHeight: all }
}
