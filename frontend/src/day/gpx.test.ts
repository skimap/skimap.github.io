import {describe, expect, it} from 'vitest'
import {GpxError, MAX_POINTS, parseGpx, parseNumber, parseTime, type XmlNode} from './gpx'

// No DOM in vitest: a minimal fake document. The real DOMParser is only adapted by domParser.
type Kid = XmlNode | string
const el = (name: string, attrs: Record<string, string> = {}, ...kids: Kid[]): XmlNode => ({
  name,
  attr: n => (n in attrs ? attrs[n] : null),
  children: kids.filter((k): k is XmlNode => typeof k !== 'string'),
  text: kids.filter((k): k is string => typeof k === 'string').join(''),
})
const pt = (lat: string | null = '47.2', lon: string | null = '12.7', ele: string | null = '2000',
  time: string | null = '2026-02-01T10:00:00Z', tag = 'trkpt') => {
  const attrs: Record<string, string> = {}
  if (lat !== null) attrs.lat = lat
  if (lon !== null) attrs.lon = lon
  const kids: XmlNode[] = []
  if (ele !== null) kids.push(el('ele', {}, ele))
  if (time !== null) kids.push(el('time', {}, time))
  return el(tag, attrs, ...kids)
}
const seg = (pts: XmlNode[]): XmlNode => ({...el('trkseg'), children: pts}) // not spread: 200k arguments overflow the stack
const doc = (...segs: XmlNode[][]) => el('gpx', {}, el('trk', {}, ...segs.map(seg)))
const read = (root: XmlNode | null, text = '<gpx/>') => parseGpx(text, () => root)
const codeOf = (fn: () => unknown) => { try { fn() } catch (e) { return (e as GpxError).code } return null }
const Z = Date.UTC(2026, 1, 1, 10, 0, 0) / 1000

describe('parseTime', () => {
  it('reads Z, offsets, no zone and fractions', () => {
    for (const [text, want] of [['2026-02-01T10:00:00Z', Z], ['2026-02-01T10:00:00.250Z', Z + 0.25],
      ['2026-02-01T12:00:00+02:00', Z], ['2026-02-01T05:30:00-0430', Z], ['2026-02-01T10:00:00', Z],
      ['2026-02-01 10:00:00z', Z]] as const) expect(parseTime(text)).toBe(want)
  })
  it('refuses what is not a time', () => {
    for (const text of ['yesterday', '', '2026-02-30T10:00:00Z', '2026-02-01T24:00:00Z', '2026-02-01T10:00:60Z',
      '0000-01-01T00:00:00Z', '2026-13-01T10:00:00Z']) expect(parseTime(text)).toBeNull()
    expect(parseTime(null)).toBeNull()
  })
  it('refuses out-of-range years and offsets, and non-ASCII digits', () => {
    for (const text of ['0001-01-01T00:00:00+23:59', '9999-12-31T23:59:59-23:59', '1989-12-31T23:59:59Z',
      '2101-01-01T00:00:00Z', '2026-02-01T10:00:00+24:00', '2026-02-01T10:00:00+15:00',
      '2026-02-01T10:00:00+01:60', '２０２６-02-01T10:00:00Z', '2026-02-01T10:00:00+٠١:٠٠']) expect(parseTime(text), text).toBeNull()
    for (const text of ['1990-01-01T00:00:00Z', '2100-12-31T23:59:59Z', '2026-02-01T10:00:00+14:00',
      '2026-02-01T10:00:00-12:00']) expect(parseTime(text), text).not.toBeNull()
    expect(parseTime('2024-02-29T00:00:00Z')).not.toBeNull()
  })
})

describe('parseNumber', () => {
  it('reads decimals only', () => {
    expect(parseNumber(' 2000.5 ')).toBe(2000.5)
    expect(parseNumber('-1.5e2')).toBe(-150)
    expect(parseNumber('.5')).toBe(0.5)
    for (const t of ['nan', 'inf', 'abc', '', '  ', '0x10', '1e999', null]) expect(parseNumber(t)).toBeNull()
  })
})

describe('parseGpx', () => {
  it('reads points, sorts and keeps the first of equal times', () => {
    const t = (s: number) => `2026-02-01T10:00:0${s}Z`
    const [seg] = read(doc([pt('47.3', '12.7', '2000', t(6)), pt('47.1', '12.7', '2000', t(0)),
      pt('47.9', '12.7', '2000', t(0)), pt('47.2', '12.7', '2000', t(3))]))
    expect(seg.map(p => p[3] - seg[0][3])).toEqual([0, 3, 6])
    expect(seg[0][0]).toBe(47.1)
  })
  it('refuses a doctype before parsing, in any case', () => {
    let called = false
    const parse = () => { called = true; return null }
    expect(codeOf(() => parseGpx('<?xml version="1.0"?><!DOCTYPE gpx [<!ENTITY a "b">]><gpx/>', parse))).toBe('doctype')
    expect(codeOf(() => parseGpx('<!doctype html><html/>', parse))).toBe('doctype')
    expect(called).toBe(false)
  })
  it('is not gpx when the parser fails, throws or the root is another element', () => {
    expect(codeOf(() => read(null))).toBe('not_gpx')
    expect(codeOf(() => parseGpx('x', () => { throw new Error('boom') }))).toBe('not_gpx')
    expect(codeOf(() => read(el('kml')))).toBe('not_gpx')
    expect(codeOf(() => read(el('gpx')))).toBe('not_gpx')
  })
  it('refuses bad points', () => {
    for (const [lat, lon, ele] of [['nan', '12', '1'], ['95', '12', '1'], ['47', '181', '1'], ['inf', '12', '1'],
      ['abc', '12', '1'], ['47', '12', '9001'], ['47', '12', '-501'], ['47', '12', 'nan'], [null, '12', '1'], ['47', '12', null]]) {
      expect(codeOf(() => read(doc([pt(lat, lon, ele)])))).toBe('bad_point')
    }
  })
  it('drops a point without a height, but refuses a file with many of them', () => {
    const at = (i: number) => `2026-02-01T10:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}Z`
    const day = (missing: number[]) => doc([Array.from({length: 40}, (_, i) => pt('47.3', '12.7', missing.includes(i) ? null : '2000', at(i)))].flat())
    expect(read(day([3, 7]))[0]).toHaveLength(38)
    expect(codeOf(() => read(day([3, 7, 9])))).toBe('bad_point')
  })
  it('has no_time when no point has a usable time, and skips an untimed segment next to a good one', () => {
    expect(codeOf(() => read(doc([pt(undefined, undefined, undefined, null), pt(undefined, undefined, undefined, null)])))).toBe('no_time')
    expect(codeOf(() => read(doc([pt(undefined, undefined, undefined, 'yesterday')])))).toBe('no_time')
    const good = [pt(undefined, undefined, undefined, '2026-02-01T10:00:00Z'), pt('47.3', undefined, undefined, '2026-02-01T10:00:03Z')]
    const bad = [pt(), pt(undefined, undefined, undefined, null)]
    const segs = read(doc(bad, good))
    expect(segs).toHaveLength(1)
    expect(segs[0]).toHaveLength(2)
  })
  it('limits segments and points', () => {
    const one = [pt()]
    expect(codeOf(() => read(doc(...Array.from({length: 51}, () => one))))).toBe('too_many_segments')
    expect(read(doc(...Array.from({length: 50}, () => one)))).toHaveLength(50)
    const many = Array.from({length: MAX_POINTS + 1}, () => pt())
    expect(codeOf(() => read(doc(many)))).toBe('too_many_points')
  })
  it('reads only trackpoints of track segments, found at any depth, with or without a prefix', () => {
    const wpt = pt('47.0', '12.0', '1', '2026-02-01T09:00:00Z', 'wpt')
    const rte = el('rte', {}, pt('46', '11', '1', '2026-02-01T09:00:00Z', 'rtept'))
    const trk = el('trk', {}, el('name', {}, 'day'), el('trkseg', {}, pt(), pt('47.2001', '12.7001', '2000', '2026-02-01T10:00:03Z')))
    const root = el('g:gpx', {}, el('metadata', {}, el('name', {}, 'Secret')), wpt, rte, trk)
    const [seg] = read(root)
    expect(seg).toHaveLength(2)
    expect(seg[0]).toEqual([47.2, 12.7, 2000, Z])
  })
})
