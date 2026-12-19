// The studio keeps its place in location.hash, so a reload or a pasted link comes back to the same view.
export type StudioRoute =
  | {view: 'list'}
  | {view: 'resort'; resort: string | null}
  | {view: 'changes'}
  | {view: 'bin'}

export function studioHash(r: StudioRoute): string {
  switch (r.view) {
    case 'resort': return r.resort === null ? '#unknown' : `#r=${encodeURIComponent(r.resort)}`
    case 'changes': return '#changes'
    case 'bin': return '#bin'
    default: return ''
  }
}

export function parseStudioHash(hash: string): StudioRoute {
  if (hash === '#unknown') return {view: 'resort', resort: null}
  if (hash === '#changes') return {view: 'changes'}
  if (hash === '#bin') return {view: 'bin'}
  if (hash.startsWith('#r=')) {
    try {
      const name = decodeURIComponent(hash.slice(3))
      if (name) return {view: 'resort', resort: name}
    } catch { /* a broken escape: the list */ }
  }
  return {view: 'list'}
}
