// @vitest-environment jsdom
import {describe, expect, it} from 'vitest'
import {STRINGS} from '../i18n'
import {parseGpx} from './gpx'
import {GPX_APPS} from './gpxApps'

describe('GPX_APPS', () => {
  it('names each app once', () => {
    expect(GPX_APPS.length).toBeGreaterThan(0)
    expect(new Set(GPX_APPS.map(a => a.name)).size).toBe(GPX_APPS.length)
  })
  it.each(GPX_APPS)('$name has its maker\'s help page and steps in both languages', ({steps, help}) => {
    expect(new URL(help).protocol).toBe('https:')
    expect(STRINGS.hu[steps]).toBeTruthy()
    expect(STRINGS.en[steps]).toBeTruthy()
    expect(STRINGS.hu[steps]).not.toBe(STRINGS.en[steps])
  })
})

// Made-up places in the form each app writes.
const gpx = (creator: string, points: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="${creator}" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gte="http://www.gpstrackeditor.com/xmlschemas/General/1" xmlns:ns3="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><metadata><time>2026-02-01T09:00:00Z</time></metadata><trk><name>Day</name><type>resort_skiing</type><trkseg>${points}</trkseg></trk></gpx>`
const T = Date.UTC(2026, 1, 1, 10, 0, 3) / 1000

describe('the form each app writes is read', () => {
  it('Slopes: local times, the height twice', () => {
    expect(parseGpx(gpx('Slopes for iOS - http://getslopes.com', '<trkpt lat="47.200001" lon="12.700002"><ele>2017.960850</ele><time>2026-02-01T11:00:03+01:00</time><hdop>0</hdop><vdop>0</vdop><ele>2017.960850</ele><extensions><gte:gps speed="2.220669" azimuth="256.000000"></gte:gps></extensions></trkpt>')))
      .toEqual([[[47.200001, 12.700002, 2017.96085, T]]])
  })
  it('Garmin Connect: thousandths of a second, heart rate beside the point', () => {
    expect(parseGpx(gpx('Garmin Connect', '<trkpt lat="47.20000102929771" lon="12.700002"><ele>2017.5999755859375</ele><time>2026-02-01T10:00:03.000Z</time><extensions><ns3:TrackPointExtension><ns3:atemp>-4.0</ns3:atemp><ns3:hr>120</ns3:hr></ns3:TrackPointExtension></extensions></trkpt>')))
      .toEqual([[[47.20000102929771, 12.700002, 2017.5999755859375, T]]])
  })
})
