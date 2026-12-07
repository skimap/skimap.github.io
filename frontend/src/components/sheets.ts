// Which bottom sheet is on top, and whether a planned route is still
// underneath it. The route is kept beneath other sheets so it can be
// revealed again when they close; only dropping a pin ends it.

export type SheetId =
  | 'route'
  | 'segment'
  | 'descent'
  | 'pin'
  | 'offline'
  | 'group'
  | 'join'
  | 'info'
  | 'link'

export interface Sheets {
  top: SheetId | null
  route: boolean
}

export const NO_SHEETS: Readonly<Sheets> = Object.freeze({ top: null, route: false })

export function openSheet(s: Sheets, id: SheetId): Sheets {
  if (id === 'route') return { top: 'route', route: true }
  // Dropping a pin ends the route, as it always has.
  if (id === 'pin') return { top: 'pin', route: false }
  return { top: id, route: s.route }
}

export function closeSheet(s: Sheets, id: SheetId): Sheets {
  // Closing the route ends it, wherever it sits; a sheet on top stays on top.
  if (id === 'route') {
    return { top: s.top === 'route' ? null : s.top, route: false }
  }
  if (s.top !== id) return s
  return { top: s.route ? 'route' : null, route: s.route }
}

export function isOpen(s: Sheets, id: SheetId): boolean {
  return s.top === id
}

export function routeCovered(s: Sheets): boolean {
  return s.route && s.top !== 'route'
}
