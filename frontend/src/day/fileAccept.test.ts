import {expect, it} from 'vitest'
import {fileAccept} from './fileAccept'

it('offers GPX, FIT and ZIP, and on Android also files without a known type', () => {
  expect(fileAccept('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)')).toBe('.gpx,.fit,.zip,application/gpx+xml,application/zip')
  expect(fileAccept('Mozilla/5.0 (Linux; Android 16)')).toContain('application/octet-stream')
})
