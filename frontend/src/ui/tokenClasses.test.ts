import {describe, expect, it} from 'vitest'
import {projectFiles} from '../testSupport'

// Tailwind drops a class it does not know without a word, so a name that is missing from the config leaves the element unstyled.
type Config = {theme: {extend: {colors: Record<string, string>; borderRadius: Record<string, string>}}}
const {theme: {extend: {colors, borderRadius}}} = Object.values(import.meta.glob('/tailwind.config.js', {import: 'default', eager: true}))[0] as Config
const BACKGROUNDS = new Set([...Object.keys(colors), 'transparent', 'current', 'black', 'white'])
const RADII = new Set([...Object.keys(borderRadius), 'none', 'full'])
// 'text-', 'border-' and the like also start classes that are not colours, so there only names that begin like a token are looked at.
const FAMILIES = new Set(Object.keys(colors).map(c => c.split('-')[0]))
const CLASS = /(?<![\w-])(bg|text|border|ring|fill|stroke|divide|outline|rounded(?:-[trbl][lr]?)?)-([a-z](?:[a-z0-9-]*[a-z0-9])?)(?![\w-])/g

/** Colour and corner classes in a source text that the Tailwind config does not define. */
function unknownClasses(source: string): string[] {
  return [...source.matchAll(CLASS)].filter(([, prefix, name]) => {
    if (/-\d{2,3}$/.test(name)) return false // palette colours, see colourGuard.ts
    if (prefix.startsWith('rounded')) return !RADII.has(name) && !/^[trbl][lr]?$/.test(name)
    if (prefix === 'bg') return !BACKGROUNDS.has(name)
    return FAMILIES.has(name.split('-')[0]) && !(name in colors)
  }).map(m => m[0])
}

describe('unknownClasses', () => {
  it('finds colours and corners that are not in the config', () => {
    expect(unknownClasses('hover:bg-accent-soft text-ink-9 bg-highlight rounded-card rounded-t-card')).toEqual(
      ['bg-accent-soft', 'text-ink-9', 'bg-highlight', 'rounded-card', 'rounded-t-card'])
  })
  it('accepts tokens and classes that are not colours', () => {
    expect(unknownClasses('bg-accent-tint bg-black/40 bg-transparent text-ink-2 text-body text-left border-t rounded-btn rounded-t-sheet rounded-full rounded-l bg-[#fff] rounded-l-[2px]')).toEqual([])
  })
})

it('every colour and corner class in the app exists in the Tailwind config', () => {
  const files = projectFiles('src').filter(([path]) => path.endsWith('.tsx') && !path.includes('.test.'))
  expect(files.length).toBeGreaterThan(40)
  expect(files.flatMap(([path, text]) => unknownClasses(text).map(c => `${path}: ${c}`))).toEqual([])
})
