import {describe, expect, it} from 'vitest'
import {findRawColours} from './colourGuard'
import {MIGRATED} from './migrated'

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

describe('migrated files', () => {
  for (const path of MIGRATED) {
    it(`${path} has no raw colours`, () => {
      const source = SOURCES[`/src/${path}`]
      expect(source, `${path} not found under src/`).toBeTypeOf('string')
      expect(findRawColours(source)).toEqual([])
    })
  }
})
