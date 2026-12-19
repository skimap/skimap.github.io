// Trim and cut as instructions over an untouched original: the same rules as day/edits.py::apply_edits
// (tests/fixtures/edits_cases.json holds the cases both sides must agree on).
import type {Edits} from './api'

/** [source piece index, points]: the maximal runs of kept points that cross neither a piece boundary nor a
 *  cut. Runs under 2 points are dropped. `edits` indexes the pieces' points in one flat list. */
export function applyEdits<P>(pieces: P[][], edits: Edits | null): [number, P[]][] {
  const keep = edits?.keep ?? null
  const cuts = edits?.cuts ?? []
  const out: [number, P[]][] = []
  let c = 0, base = 0
  pieces.forEach((piece, source) => {
    let run: P[] = []
    piece.forEach((p, j) => {
      const i = base + j
      while (c < cuts.length && cuts[c][1] < i) c++
      const gone = (keep !== null && !(keep[0] <= i && i <= keep[1])) || (c < cuts.length && cuts[c][0] <= i)
      if (gone) {
        if (run.length >= 2) out.push([source, run])
        run = []
      } else run.push(p)
    })
    if (run.length >= 2) out.push([source, run])
    base += piece.length
  })
  return out
}
