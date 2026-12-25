import {expect, it} from 'vitest'
import {noticesText, packageDir, readPackage} from './notices'

it('finds the package of a bundled file, and none for the app itself', () => {
  expect(packageDir('/x/node_modules/react-dom/cjs/react-dom.production.min.js?commonjs-es-import')).toBe('/x/node_modules/react-dom')
  expect(packageDir('/x/node_modules/@emotion/react/dist/a.js')).toBe('/x/node_modules/@emotion/react')
  expect(packageDir('/x/src/main.tsx')).toBeNull()
})
it('carries each licence text and the font licence', () => {
  const react = readPackage('node_modules/react')!
  const h = noticesText([react], 'FONT')
  expect(h).toContain(`react ${react.version} (MIT)`)
  expect(h).toContain('Permission is hereby granted')
  expect(h.trim().endsWith('FONT')).toBe(true)
  expect(readPackage('node_modules/pmtiles')!.text).toContain('Redistribution and use')
})
