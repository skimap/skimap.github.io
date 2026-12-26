// The cells of day/slopes.bin as files of their own, day-slopes/<lat>_<lon>.bin, so that a phone loads only those of its
// ski day. One file read in parts does not work: the host answers a range with the whole file.
import {readFileSync} from 'node:fs'
import type {Plugin} from 'vite'

export const SLOPES_FILE = new URL('../day/slopes.bin', import.meta.url)

/** File name to bytes. The format is in day/slopes.py. */
export function slopeCells(file: Uint8Array): Map<string, Uint8Array> {
  const body = file.indexOf(10) + 1
  const {cells} = JSON.parse(new TextDecoder().decode(file.subarray(0, body))) as {cells: Record<string, [number, number]>}
  return new Map(Object.entries(cells).map(([name, [at, length]]) =>
    [`day-slopes/${name}.bin`, file.subarray(body + at, body + at + length)]))
}

export function daySlopes(): Plugin {
  return {
    name: 'day-slopes',
    configureServer(server) {
      const cells = slopeCells(readFileSync(SLOPES_FILE))
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0].slice(1)
        if (!path.startsWith('day-slopes/')) { next(); return }
        const cell = cells.get(path)
        res.statusCode = cell ? 200 : 404
        res.end(cell)
      })
    },
    generateBundle() {
      for (const [fileName, source] of slopeCells(readFileSync(SLOPES_FILE))) this.emitFile({type: 'asset', fileName, source})
    },
  }
}
