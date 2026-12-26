// @vitest-environment jsdom
import {strToU8, zipSync} from 'fflate'
import {describe, expect, it} from 'vitest'
import {readDay} from './batch'
import {GpxError, MAX_BYTES, parseGpx} from './gpx'
import {asGpx, readFit, toGpx, unpack} from './recording'

const FIT_EPOCH = Date.UTC(1989, 11, 31) / 1000
const T0 = Date.UTC(2026, 1, 1, 10) / 1000
const semi = (deg: number) => Math.round(deg / 180 * 2 ** 31)

type Row = {lat?: number | null; lon?: number | null; ele?: number | null; t: number}
/** A FIT file as a watch writes one: a definition of the "record" message, then a message per point. */
function fit(rows: Row[], o: {little?: boolean; fine?: boolean; own?: number; compressed?: boolean; header?: number} = {}): Uint8Array<ArrayBuffer> {
  const {little = true, fine = false, own = 0, compressed = false, header = 14} = o
  const out: number[] = []
  const num = (v: number, size: number) => {
    const b = Array.from({length: size}, (_, i) => Math.floor((v < 0 ? v + 2 ** 32 : v) / 256 ** i) % 256)
    out.push(...(little ? b : b.reverse()))
  }
  const define = (time: boolean, slot: number) => {
    out.push(0x40 | (own ? 0x20 : 0) | slot, 0, little ? 0 : 1)
    num(20, 2)
    out.push(time ? 4 : 3, ...(time ? [253, 4, 0x86] : []), 0, 4, 0x85, 1, 4, 0x85, ...(fine ? [78, 4, 0x86] : [2, 2, 0x84]))
    if (own) out.push(1, 0, own, 0)
  }
  define(true, 0)
  if (compressed) define(false, 1)
  rows.forEach((r, i) => {
    const time = r.t - FIT_EPOCH
    const short = compressed && i > 0
    if (short) out.push(0x80 | 1 << 5 | time % 32)
    else { out.push(0); num(time, 4) }
    for (const v of [r.lat, r.lon]) num(v == null ? 0x7fffffff : semi(v), 4)
    num(r.ele == null ? (fine ? 0xffffffff : 0xffff) : Math.round((r.ele + 500) * 5), fine ? 4 : 2)
    for (let k = 0; k < own; k++) out.push(7)
  })
  const n = out.length
  const head = [header, 0x20, 0, 0, n & 255, n >> 8 & 255, n >> 16 & 255, 0, ...strToU8('.FIT'), ...(header === 14 ? [0, 0] : [])]
  return new Uint8Array([...head, ...out, 0, 0])
}
const RUN: Row[] = Array.from({length: 40}, (_, i) => ({lat: 47.2 - i * 0.0002, lon: 12.7, ele: 2000 - i * 7, t: T0 + i * 5}))
const codeOf = async (p: Promise<unknown>) => { try { await p } catch (e) { return (e as GpxError).code } return null }

describe('readFit', () => {
  it.each([
    ['as most watches write it', {}], ['with the other byte order', {little: false}], ['with fine heights', {fine: true}],
    ['with a field an app added', {own: 5}], ['with short times', {compressed: true}], ['with the old, shorter header', {header: 12}],
  ])('reads places, heights and times %s', (_, o) => {
    const got = readFit(fit(RUN, o))
    expect(got).toHaveLength(RUN.length)
    got.forEach((p, i) => {
      expect(p.lat).toBeCloseTo(RUN[i].lat!, 6)
      expect(p.lon).toBeCloseTo(RUN[i].lon!, 6)
      expect(p.ele).toBeCloseTo(RUN[i].ele!, 5)
      expect(p.t).toBe(RUN[i].t)
    })
  })
  it('leaves out what has no place yet, and keeps a missing height missing', () => {
    const got = readFit(fit([{t: T0}, {lat: 47, lon: null, t: T0 + 1}, {lat: 47, lon: 12, ele: null, t: T0 + 2}]))
    expect(got).toEqual([{lat: expect.closeTo(47, 6), lon: expect.closeTo(12, 6), ele: null, t: T0 + 2}])
  })
  it('leaves out times counted from when the watch was switched on', () => {
    expect(readFit(fit([{lat: 47, lon: 12, ele: 1000, t: FIT_EPOCH + 500}]))).toEqual([])
  })
  it('keeps what came before a break, wherever the file breaks off', () => {
    const whole = fit(RUN)
    for (let n = 14; n < whole.length; n += 7) {
      const got = readFit(whole.slice(0, n))
      expect(got.length).toBeLessThanOrEqual(RUN.length)
      expect(got.every((p, i) => p.t === RUN[i].t)).toBe(true)
    }
    expect(readFit(whole.slice(0, 300)).length).toBeGreaterThan(5)
  })
  it('reads recordings that follow each other in one file', () => {
    expect(readFit(new Uint8Array([...fit(RUN), ...fit(RUN.map(r => ({...r, t: r.t + 3600})))]))).toHaveLength(80)
  })
  it('ends on any bytes, and never makes up a point outside the world', () => {
    let seed = 7
    const next = () => (seed = seed * 1103515245 + 12345 & 0x7fffffff) >> 16 & 255
    for (let round = 0; round < 300; round++) {
      const b = fit(RUN)
      for (let k = 0; k < 12; k++) b[14 + (next() * 256 + next()) % (b.length - 14)] = next()
      for (const p of readFit(b)) expect(Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && Number.isFinite(p.t)).toBe(true)
    }
  })
})

describe('asGpx', () => {
  it('a watch\'s file becomes a GPX that the reader takes, under a GPX name', async () => {
    const picked = new File([fit(RUN)], '19283746.fit', {lastModified: 5})
    const gpx = await asGpx(picked)
    expect(gpx.name).toBe('19283746.gpx')
    expect(gpx.lastModified).toBe(5)
    const [seg] = parseGpx(await gpx.text())
    expect(seg).toHaveLength(40)
    expect(seg[3]).toEqual([expect.closeTo(47.1994, 6), 12.7, 1979, T0 + 15])
  })
  it('is told by its content, not its name', async () => {
    expect((await asGpx(new File([fit(RUN)], 'download'))).name).toBe('download.gpx')
    const gpx = new File([toGpx([])], 'a.fit')
    expect(await asGpx(gpx)).toBe(gpx)
  })
  it('turns away a recording without places and one that is too large', async () => {
    expect(await codeOf(asGpx(new File([fit([{t: T0}])], 'indoor.fit')))).toBe('not_gpx')
    expect(await codeOf(asGpx(new File([fit(RUN), new Uint8Array(MAX_BYTES)], 'big.fit')))).toBe('too_large')
  })
  it('goes through the check of a day: what is sent is the GPX', async () => {
    const picked = new File([fit(Array.from({length: 200}, (_, i) => ({lat: 47.2 - i * 0.0001, lon: 12.7, ele: 2400 - i * 3, t: T0 + i * 2})))], 'day.fit')
    const r = await readDay(picked, {Kaprun: [47.2, 12.7]})
    expect(r).toMatchObject({ok: true, date: '2026-02-01', summary: {descents: 1}})
    expect(r.ok && r.file.name).toBe('day.gpx')
    expect(await readDay(new File([fit([{t: T0}])], 'x.fit'), {})).toEqual({ok: false, code: 'not_gpx'})
  })
})

describe('unpack', () => {
  const zip = (files: Record<string, Uint8Array>, name = 'a.zip') => new File([zipSync(files) as Uint8Array<ArrayBuffer>], name)
  const names = (files: File[]) => files.map(f => f.name)

  it('takes the recordings out of a ZIP and leaves other files as they are', async () => {
    const gpx = new File(['<gpx/>'], 'b.gpx')
    const out = await unpack([zip({'19283746_ACTIVITY.fit': fit(RUN), 'readme.txt': strToU8('hi'), '__MACOSX/._x.fit': strToU8('x'), 'in/c.GPX': strToU8('<gpx/>')}), gpx])
    expect(names(out)).toEqual(['19283746_ACTIVITY.fit', 'c.GPX', 'b.gpx'])
    expect(readFit(new Uint8Array(await out[0].arrayBuffer()))).toHaveLength(40)
    expect(out[2]).toBe(gpx)
  })
  it('a ZIP with no recording, or a broken one, stays to be turned away', async () => {
    const none = zip({'readme.txt': strToU8('hi')})
    const broken = new File([new Uint8Array([0x50, 0x4b, 3, 4, 9, 9, 9, 9, 9])], 'x.zip')
    expect(await unpack([none, broken])).toEqual([none, broken])
    expect(await readDay(none, {})).toEqual({ok: false, code: 'not_gpx'})
  })
  it('does not unpack what would be too large', async () => {
    const bomb = zip({'bomb.gpx': new Uint8Array(MAX_BYTES + 1), 'ok.gpx': strToU8('<gpx/>')})
    expect(bomb.size).toBeLessThan(20_000)
    expect(names(await unpack([bomb]))).toEqual(['ok.gpx'])
  })
  it('takes no more than 100 recordings from one ZIP', async () => {
    const many = Object.fromEntries(Array.from({length: 130}, (_, i) => [`${i}.gpx`, strToU8('<gpx/>')]))
    expect(await unpack([zip(many)])).toHaveLength(100)
  })
})
