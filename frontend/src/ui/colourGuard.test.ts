import {describe, expect, it} from 'vitest'
import {findRawColours} from './colourGuard'

// Every source file under src/, as text, keyed like '/src/ui/textScale.ts'.
const SOURCES = import.meta.glob('/src/**/*.{ts,tsx,css}', {query: '?raw', import: 'default', eager: true}) as Record<string, string>

describe('findRawColours', () => {
  it('finds hex colours', () => {
    expect(findRawColours('className="text-[#4a5263]"')).toHaveLength(1)
  })
  it('finds palette classes', () => {
    expect(findRawColours('bg-gray-100 text-blue-600')).toHaveLength(2)
  })
  it('accepts token classes', () => {
    expect(findRawColours('bg-surface text-ink-2 rounded-btn')).toEqual([])
  })
  it('accepts inline data colours', () => {
    expect(findRawColours('style={{background: c}}')).toEqual([])
  })
})

describe('component and ui files', () => {
  const files = Object.keys(SOURCES).filter(k => /^\/src\/(components|ui)\/[^/]+\.tsx?$/.test(k) && !/\.test\.tsx?$/.test(k))
  it('finds the files to check', () => {
    expect(files.length).toBeGreaterThan(30)
  })
  for (const path of files) {
    it(`${path} has no raw colours`, () => {
      expect(findRawColours(SOURCES[path])).toEqual([])
    })
  }
})
