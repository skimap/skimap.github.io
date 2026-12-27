import {expect, it} from 'vitest'
import {readProjectFile} from '../testSupport'

it('builds the studio as a second page the service worker leaves alone', () => {
  const cfg = readProjectFile('vite.config.ts')
  expect(cfg).toContain("studio: 'studio/index.html'")
  expect(cfg).toContain('navigateFallbackDenylist: [/\\/studio(\\/|$)/, /\\/embed(\\/|$)/]')
  expect(cfg).toContain("'studio/**'")
  const html = readProjectFile('studio/index.html')
  expect(html).toContain('/src/studio/main.tsx')
  expect(html).toContain('noindex')
  expect(html).not.toContain('maximum-scale')
  expect(readProjectFile('src/studio/main.tsx')).not.toContain('registerSW')
})
