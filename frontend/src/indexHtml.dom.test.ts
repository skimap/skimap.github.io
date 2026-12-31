// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {readProjectFile} from './testSupport'

const html = readProjectFile('index.html')
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('skimap.reloaded'))!

describe('index.html, when the program does not arrive', () => {
  const reload = vi.fn()
  let heard: (e: {target: unknown}) => void
  const start = () => document.getElementById('start')
  const button = () => start()!.querySelector('button')!

  beforeEach(() => {
    vi.useFakeTimers({now: new Date('2026-12-26T18:00:00Z')})
    reload.mockClear()
    sessionStorage.clear()
    document.body.innerHTML = /<body>([\s\S]*?)<script/.exec(html)![1]
    new Function('location', 'addEventListener', script)({reload, origin: 'https://siterkep.hu'}, (_type: string, f: typeof heard) => { heard = f })
  })
  afterEach(() => vi.useRealTimers())

  const lost = (tag: string, props: object) => heard({target: Object.assign(document.createElement(tag), props)})

  it('loads itself again once, then offers the button', () => {
    lost('script', {type: 'module'})
    expect(reload).toHaveBeenCalledTimes(1)
    expect(button().hidden).toBe(true)
    lost('script', {type: 'module'})
    expect(reload).toHaveBeenCalledTimes(1)
    expect(button().hidden).toBe(false)
    expect(start()!.textContent).toContain('Még nem indult el a térkép')
  })
  it('does it for the style sheet too, and again after a minute', () => {
    lost('link', {rel: 'stylesheet'})
    vi.advanceTimersByTime(61_000)
    lost('link', {rel: 'stylesheet'})
    expect(reload).toHaveBeenCalledTimes(2)
  })
  it('leaves early fetches, pictures and other scripts alone', () => {
    lost('link', {rel: 'modulepreload'})
    lost('img', {})
    lost('script', {})
    heard({target: window})
    expect(reload).not.toHaveBeenCalled()
    expect(button().hidden).toBe(true)
  })
  it('leaves the files of other sites alone: an ad blocker stops the visitor counter on every opening', () => {
    lost('script', {type: 'module', src: 'https://static.cloudflareinsights.com/beacon.min.js'})
    lost('link', {rel: 'stylesheet', href: 'https://accounts.google.com/gsi/style'})
    expect(reload).not.toHaveBeenCalled()
    expect(button().hidden).toBe(true)
    lost('script', {type: 'module', src: 'https://siterkep.hu/assets/main.js'})
    expect(reload).toHaveBeenCalledTimes(1)
  })
  it('offers the button after 20 seconds without an answer', () => {
    vi.advanceTimersByTime(19_000)
    expect(button().hidden).toBe(true)
    vi.advanceTimersByTime(1_000)
    expect(button().hidden).toBe(false)
  })
  it('says nothing once the program has started', () => {
    document.getElementById('root')!.innerHTML = '<main></main>'
    vi.advanceTimersByTime(30_000)
    lost('link', {rel: 'stylesheet'})
    expect(reload).not.toHaveBeenCalled()
    expect(document.getElementById('root')!.innerHTML).toBe('<main></main>')
  })
})
