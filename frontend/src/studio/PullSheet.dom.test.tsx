// @vitest-environment jsdom
// The studio's sheets on a phone: pulled small, half and large by the finger, by a tap and by the studio itself.
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react'
import {useState} from 'react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'
import {PullSheet, type SheetSize} from './PullSheet'

// jsdom lays nothing out: a room of 800 px, a head of 60, a foot of 50 and as much content as `content` says.
const ROOM = 800, HEAD = 60, FOOT = 50
let content = 1000, calm = false
interface Anim { el: HTMLElement; frames: {transform: string}[]; currentTime: number; onfinish: (() => void) | null; cancel: () => void; dead: boolean }
let anims: Anim[] = []
let resized: (() => void)[] = []
const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')!
const tall = (el: HTMLElement): number => {
  const share = el.style.maxHeight === '85%' ? .85 : el.style.maxHeight === '50%' ? .5 : 1
  const body = el.querySelector<HTMLElement>('[data-part=body]')!
  const below = parseFloat(el.querySelector<HTMLElement>('[data-part=below]')?.style.height ?? '0')
  return Math.max(parseFloat(el.style.minHeight || '0') / 100 * ROOM, Math.min(ROOM * share, HEAD + FOOT + below + (body.className.includes('invisible') ? 0 : content)))
}
beforeEach(() => {
  content = 1000; calm = false; anims = []; resized = []
  vi.stubGlobal('matchMedia', (q: string) => ({matches: q.includes('reduced-motion') && calm}))
  vi.stubGlobal('ResizeObserver', class { constructor(fn: () => void) { resized.push(fn) } observe() {} disconnect() {} })
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {configurable: true, get(this: HTMLElement) {
    const part = this.dataset.part
    return part === 'head' ? HEAD : part === 'foot' ? FOOT : this.hasAttribute('data-pull') ? tall(this) : 0
  }})
  Object.defineProperty(HTMLElement.prototype, 'offsetParent', {configurable: true, get(this: HTMLElement) { return this.parentElement }})
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {configurable: true, get() { return ROOM }})
  Element.prototype.animate = function (this: HTMLElement, frames: unknown) {
    const a: Anim = {el: this, frames: frames as Anim['frames'], currentTime: 0, onfinish: null, dead: false, cancel: () => { a.dead = true }}
    anims.push(a)
    return a as unknown as Animation
  }
})
afterEach(() => {
  cleanup(); vi.unstubAllGlobals()
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', height)
  for (const k of ['offsetParent', 'clientHeight']) delete (HTMLElement.prototype as any)[k]
  delete (Element.prototype as {animate?: unknown}).animate
})
const arrive = () => act(() => { const now = anims.filter(a => !a.dead); anims = []; now.forEach(a => { a.dead = true; a.onfinish?.() }) })
const sheet = () => screen.getByRole('region', {name: 'Files'})
const y = (el: HTMLElement = sheet()) => parseFloat(/translateY\((.*)px\)/.exec(el.style.transform)?.[1] ?? '0')
const seen = () => sheet().offsetHeight - y()
let clock = 0
const touch = (el: Element, type: string, at: number, ms = 16, x = 100) => {
  const e = new Event(type, {bubbles: true, cancelable: true}), p = [{clientX: x, clientY: at}]
  clock += ms
  Object.defineProperties(e, {touches: {value: type === 'touchend' ? [] : p}, changedTouches: {value: p}, timeStamp: {value: clock}})
  act(() => { el.dispatchEvent(e) })
  return e
}
/** The finger rests before it lets go. */
const pull = (el: Element, ys: number[]) => {
  touch(el, 'touchstart', ys[0]); ys.slice(1).forEach(v => touch(el, 'touchmove', v)); touch(el, 'touchend', ys[ys.length - 1], 300)
}
const rests: [number, SheetSize][] = []
let set: (s: SheetSize) => void
function Host({first = 'medium', half = true, below, fill}: {first?: SheetSize; half?: boolean; below?: number; fill?: boolean}) {
  const [size, setSize] = useState<SheetSize>(first)
  set = setSize
  return <LangProvider><PullSheet label="Files" size={size} onSize={setSize} half={half} below={below} fill={fill} onRest={(h, s) => rests.push([h, s])}
    head={<h2>Title</h2>} foot={<b>foot</b>}><p>rows</p><input aria-label="find"/><i data-own-drag="">lane</i></PullSheet></LangProvider>
}
const show = (p: Parameters<typeof Host>[0] = {}) => { vi.stubGlobal('navigator', {language: 'en'}); rests.length = 0; render(<Host {...p}/>) }
const title = () => screen.getByText('Title')

it('takes half of the room at most, and only what it needs when there is little in it', () => {
  show(); expect(seen()).toBe(400)
  cleanup(); content = 80; show(); expect(seen()).toBe(190)
})
it('follows the finger down, keeps its foot on the screen, and rests as its head and foot alone', () => {
  show()
  touch(title(), 'touchstart', 420); touch(title(), 'touchmove', 428); touch(title(), 'touchmove', 528)
  expect(seen()).toBe(300)
  expect(y(document.querySelector<HTMLElement>('[data-part=foot]')!)).toBe(-y())
  touch(title(), 'touchmove', 680); touch(title(), 'touchend', 680, 300)
  expect(rests[rests.length - 1]).toEqual([110, 'small']) // the map is told while the sheet still moves
  arrive()
  expect(seen()).toBe(110); expect(y()).toBe(0)
  expect(document.querySelector('[data-part=body]')!.className).toContain('invisible')
})
it('goes up to its large size, and back to half', () => {
  show(); pull(title(), [420, 412, 100]); arrive(); expect(seen()).toBe(680)
  pull(title(), [130, 138, 420]); arrive(); expect(seen()).toBe(400)
})
it('gives a little past its smallest size and no more', () => {
  show({first: 'small'}); touch(title(), 'touchstart', 700); touch(title(), 'touchmove', 708); touch(title(), 'touchmove', 790)
  expect(seen()).toBeLessThan(110); expect(seen()).toBeGreaterThan(60)
})
it('a tap on the grabber or on the small head changes the size', () => {
  show(); const grab = () => screen.getByRole('button', {name: 'Resize'})
  expect(grab().getAttribute('aria-expanded')).toBe('true')
  fireEvent.click(grab()); arrive(); expect(seen()).toBe(110); expect(grab().getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(title()); arrive(); expect(seen()).toBe(400)
  fireEvent.click(title()); arrive(); expect(seen()).toBe(400)
})
it('a size the studio gives is moved to from where the sheet was', () => {
  show(); act(() => set('large'))
  expect(anims[0].frames[0].transform).toBe('translateY(280px)'); expect(anims[0].frames[anims[0].frames.length - 1].transform).toBe('translateY(0px)')
  arrive(); expect(seen()).toBe(680)
})
it('leaves the list its own scroll, a field and the timeline their own drag', () => {
  show()
  const body = document.querySelector<HTMLElement>('[data-part=body]')!
  body.style.overflowY = 'auto'
  Object.defineProperty(body, 'scrollHeight', {value: 2000})
  body.scrollTop = 50
  touch(screen.getByText('rows'), 'touchstart', 500); expect(touch(screen.getByText('rows'), 'touchmove', 560).defaultPrevented).toBe(false); touch(screen.getByText('rows'), 'touchend', 560)
  for (const el of [screen.getByLabelText('find'), screen.getByText('lane')]) { touch(el, 'touchstart', 500); expect(touch(el, 'touchmove', 560).defaultPrevented).toBe(false); touch(el, 'touchend', 560) }
  body.scrollTop = 0
  expect((touch(screen.getByText('rows'), 'touchstart', 500), touch(screen.getByText('rows'), 'touchmove', 560)).defaultPrevented).toBe(true)
})
it('a card is as tall as it needs to be or small, with nothing larger', () => {
  content = 200; show({half: false}); expect(seen()).toBe(310)
  pull(title(), [500, 492, 200]); arrive(); expect(seen()).toBe(310)
  pull(title(), [500, 508, 690]); arrive(); expect(seen()).toBe(110)
})
it('keeps room for a card that lies over it', () => { show({first: 'small', below: 130}); expect(seen()).toBe(240) })
it('content that comes later makes it grow instead of jump', () => {
  content = 80; show(); content = 200
  act(() => resized.forEach(f => f()))
  expect(anims[0].frames[0].transform).toBe('translateY(120px)')
  expect(rests[rests.length - 1]).toEqual([310, 'medium'])
})
it('while something is searched the large size stays high, above the keyboard; pulled down it goes on to what its content needs', () => {
  content = 80; show({first: 'large', fill: true}); expect(seen()).toBe(680)
  pull(title(), [130, 138, 420]); act(() => { anims[0].onfinish?.() })
  expect(sheet().offsetHeight).toBe(190); expect(anims[anims.length - 1].frames[0].transform).toBe('translateY(-210px)')
  arrive(); expect(seen()).toBe(190)
})
it('is in place at once when motion is reduced', () => {
  calm = true; show(); pull(title(), [420, 428, 690]); expect(anims).toHaveLength(0); expect(seen()).toBe(110); expect(y()).toBe(0)
  act(() => set('medium')); expect(seen()).toBe(400)
})
