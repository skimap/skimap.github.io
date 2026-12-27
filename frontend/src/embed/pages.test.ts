import {expect, it} from 'vitest'
import {readProjectFile} from '../testSupport'

it('builds the map for other sites as a page of its own that the service worker leaves alone', () => {
  const cfg = readProjectFile('vite.config.ts')
  expect(cfg).toContain("embed: 'embed/index.html'")
  expect(cfg).toContain('/\\/embed(\\/|$)/')
  expect(cfg).toContain("'embed/**'")
  const html = readProjectFile('embed/index.html')
  expect(html).toContain('/src/embed/main.tsx')
  expect(html).toContain('noindex')
})
it('brings no service worker, no stored tiles and no app with it', () => {
  const main = readProjectFile('src/embed/main.tsx')
  for (const not of ['registerSW', 'offline/runtime', 'SkiMap', 'loadManifest']) expect(main + readProjectFile('src/embed/EmbedApp.tsx') + readProjectFile('src/embed/EmbedMap.tsx')).not.toContain(not)
})
