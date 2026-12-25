import {describe, expect, it} from 'vitest'
import {readProjectFile} from '../testSupport'

// The rule is inside vite.config.ts, as workbox writes its text into sw.js: the test reads it from there.
const rule = readProjectFile('vite.config.ts').match(/urlPattern: \(\{ url \}\) => (.*offline\(.*),$/m)![1]
const matches = (href: string) => new Function('self', 'url', `return ${rule}`)(
  {location: {origin: 'https://siterkep.hu'}}, new URL(href)) as boolean

describe('the service worker rule for the files read network first', () => {
  it('takes the offline index, also the one a swapped basemap brought', () => {
    for (const path of ['v/1/offline.json', 'v/1/offline-47-13-abc.json']) {
      expect(matches(`https://tiles.siterkep.hu/${path}`), path).toBe(true)
    }
  })
  it('never answers latest.json: the app must see that there is no network, to open the build a saved area has', () => {
    expect(matches('https://tiles.siterkep.hu/latest.json')).toBe(false)
  })
  it('leaves other files and the app\'s own origin alone', () => {
    for (const path of ['v/1/routes.json', 'v/1/offline-.json', 'v/1/myoffline.json']) {
      expect(matches(`https://tiles.siterkep.hu/${path}`), path).toBe(false)
    }
    expect(matches('https://siterkep.hu/latest.json')).toBe(false)
  })
})
