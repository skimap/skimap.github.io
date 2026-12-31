// Reads the parts of a .pmtiles archive. Chrome puts an answer together from its cache and the network, and can hand out
// only the part it had, with the headers of the whole and no error (seen on 24 December 2026). Such a tile could not be
// unpacked, and that looked like a lost network: the app said "Offline" and refused to save an area.
import {FetchSource, PMTiles, type RangeResponse} from 'pmtiles'

/** Cloudflare sometimes answers a request for a part of a file it does not keep with the whole file; pmtiles then stops
 *  it. The next answer is mostly right, and asking here is sooner than the map's own retry, which opens the archive anew. */
const WHOLE_FILE_TRIES = 3
const wholeFile = (err: unknown) => err instanceof Error && err.message.includes('content-length exceeding request')

export class WholeSource extends FetchSource {
    private async part(offset: number, length: number, signal?: AbortSignal, etag?: string): Promise<RangeResponse> {
        for (let tries = 1; ; tries++) {
            try {
                return await super.getBytes(offset, length, signal, etag)
            } catch (err) {
                if (!wholeFile(err) || tries >= WHOLE_FILE_TRIES) throw err
            }
        }
    }

    async getBytes(offset: number, length: number, signal?: AbortSignal, etag?: string): Promise<RangeResponse> {
        // The first request asks for more than a small archive has.
        const whole = (r: RangeResponse) => offset === 0 || r.data.byteLength >= length
        const first = await this.part(offset, length, signal, etag)
        if (whole(first)) return first
        const source = new FetchSource(this.url)
        source.mustReload = true
        const again = await source.getBytes(offset, length, signal, etag)
        if (!whole(again)) throw new Error(`pmtiles: answer cut short, ${again.data.byteLength} of ${length} bytes`)
        return again
    }
}

/** The readers of a Protocol, made on demand with a WholeSource. */
export function readers(): Map<string, PMTiles> {
    const map = new Map<string, PMTiles>(), get = map.get.bind(map)
    map.get = url => {
        const known = get(url)
        if (known) return known
        const reader = new PMTiles(new WholeSource(url))
        map.set(url, reader)
        return reader
    }
    return map
}
