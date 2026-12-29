// How the studio's sheets move on a phone. At rest a sheet is laid out at its size. While it moves it is laid out as
// tall as it can get and only shifted, its foot shifted back, so that nothing is laid out again on the way.
// The same feel as the app's sheets (components/useSheetMotion.ts), without what only those need: closing, bars, focus.
import {useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject} from 'react'
import {flushSync} from 'react-dom'
import {dragBegins, dragFrom, inField, landing, speedometer, stretch} from '../ui/sheetDrag'
import {moves} from '../ui/sheetStage'
import {frames, spring, type Spring} from '../ui/spring'

/** small: the head and the foot alone. medium: half of the screen at most, or all of a card. */
export type SheetSize = 'small' | 'medium' | 'large'
/** The most of the room a list takes at each size. */
export const HALF = .5, MOST = .85

interface Options {
  sheet: RefObject<HTMLElement>
  head: RefObject<HTMLElement>
  foot: RefObject<HTMLElement>
  size: SheetSize
  onSize: (s: SheetSize) => void
  /** it has a half and a large size; else it is as tall as its content, or small */
  half: boolean
  /** px kept free under the foot */
  below: number
  onRest?: (height: number, size: SheetSize) => void
}
interface Drag { x: number; y0: number; t0: number; box: HTMLElement | null; card: boolean; base: number; scroll: number; target: EventTarget; caught: boolean }

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

/** The box around `target` that scrolls by itself, if any. */
function scrollerOf(target: EventTarget, sheet: HTMLElement): HTMLElement | null {
  for (let el = target as HTMLElement | null; el && el !== sheet; el = el.parentElement) {
    if (el.scrollHeight - el.clientHeight > 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el
  }
  return null
}

export function usePull(o: Options) {
  const {sheet, head, foot, size} = o
  const now = useRef(o)
  now.current = o
  const [moving, setMoving] = useState(false)
  const m = useRef({
    moving: false, held: false,
    /** how far down it is shifted, and its laid out height */
    y: 0, h: 0,
    /** the height it had on the way */
    h0: 0,
    /** how much of it showed before it was laid out tall */
    from: 0,
    /** its height at the last rest, and the room it had */
    rest: 0, room: 0,
    /** where to go once it is laid out tall; null: it follows the finger */
    next: null as SheetSize | null,
    flight: null as {s: Spring; anims: Animation[]; goal: SheetSize} | null,
  }).current

  /** What is shifted: the sheet, or the box that moves with it. */
  const mover = useCallback(() => sheet.current!.closest<HTMLElement>('[data-pull-with]') ?? sheet.current!, [sheet])
  const room = useCallback(() => (sheet.current?.offsetParent as HTMLElement | null)?.clientHeight ?? 0, [sheet])
  const looks = useCallback((): {el: HTMLElement; look: (y: number) => {transform: string}}[] => [
    {el: mover(), look: y => ({transform: `translateY(${y}px)`})},
    ...(foot.current && m.moving ? [{el: foot.current, look: (y: number) => ({transform: `translateY(${-clamp(y, 0, m.h)}px)`})}] : []),
  ], [m, mover, foot])

  /** How much of the sheet shows at each size it has, smallest first. Right only while it is laid out tall. */
  const stops = useCallback((): [SheetSize, number][] => {
    const h = sheet.current!.offsetHeight, small = (head.current?.offsetHeight ?? 0) + (foot.current?.offsetHeight ?? 0) + now.current.below
    const medium = now.current.half ? Math.min(h, Math.round(room() * HALF)) : h
    return [['small', Math.min(small, h)], ['medium', medium], ...(now.current.half && h > medium + 8 ? [['large', h] as [SheetSize, number]] : [])]
  }, [sheet, head, foot, room])
  const shownAt = useCallback((s: SheetSize) => { const all = stops(); return (all.find(x => x[0] === s) ?? all[all.length - 1])[1] }, [stops])

  const at = useCallback(() => m.flight ? m.flight.s.at(Number(m.flight.anims[0]?.currentTime ?? 0) / 1000) : {x: m.y, v: 0}, [m])
  const place = useCallback((y: number) => { m.y = y; for (const {el, look} of looks()) Object.assign(el.style, look(y)) }, [m, looks])
  const clear = useCallback(() => {
    m.y = 0
    if (sheet.current) mover().style.transform = ''
    if (foot.current) foot.current.style.transform = ''
  }, [m, sheet, foot, mover])
  const stop = useCallback(() => {
    const f = m.flight
    if (!f) return
    const {x} = at()
    m.flight = null
    f.anims.forEach(a => { a.onfinish = null; a.cancel() })
    place(x)
  }, [m, at, place])
  const settle = useCallback(() => { m.flight = null; if (m.moving) setMoving(false); else clear() }, [m, clear])
  const fly = useCallback((goal: SheetSize, v = 0) => {
    const from = at().x, shown = m.moving ? shownAt(goal) : m.rest, to = m.moving ? sheet.current!.offsetHeight - shown : 0
    stop()
    now.current.onRest?.(shown, goal)
    const s = spring({from, to, v})
    if (!moves() || s.end === 0) { place(to); settle(); return }
    const parts = looks()
    place(to)
    const anims = parts.map(p => p.el.animate(frames(s, p.look), {duration: s.end * 1000}))
    m.flight = {s, anims, goal}
    anims[0].onfinish = settle
  }, [m, sheet, at, stop, shownAt, looks, place, settle])

  // Another size, from a tap or from the studio. The finger's own is on its way already.
  const first = useRef(true)
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return }
    if (m.moving) { if (!m.held && m.flight?.goal !== size) fly(size); return }
    if (!moves()) return
    m.from = m.rest - at().x
    stop()
    m.next = size
    setMoving(true)
  }, [size]) // eslint-disable-line react-hooks/exhaustive-deps

  // Into the tall layout and out of it.
  useLayoutEffect(() => {
    const el = sheet.current!, was = m.moving
    m.moving = moving
    m.h0 = m.h
    m.h = el.offsetHeight
    m.room = room()
    if (moving && !was) {
      place(m.h - m.from)
      const next = m.next
      m.next = null
      if (next) fly(next)
    } else if (!moving) {
      const by = was ? m.h - (m.h0 - m.y) : 0
      if (was) clear()
      m.rest = m.h
      // At rest it may need less than it was given on the way.
      if (Math.abs(by) > 2 && moves()) { place(by); fly(now.current.size) } else now.current.onRest?.(m.h, now.current.size)
    }
  }, [moving, size]) // eslint-disable-line react-hooks/exhaustive-deps

  // Content that comes or goes: the sheet moves to its new height instead of jumping there.
  useEffect(() => {
    const el = sheet.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      const h = el.offsetHeight, by = h - (m.moving ? m.h : m.rest), turned = room() !== m.room
      m.h = h
      m.room = room()
      if (!m.moving) m.rest = h
      if (turned) { stop(); settle(); if (!m.moving) now.current.onRest?.(h, now.current.size); return }
      if (Math.abs(by) < 2) return
      const {x, v} = at(), goal = m.flight?.goal ?? now.current.size
      stop()
      place(x + by)
      if (!m.held) fly(goal, v)
    })
    ro.observe(el)
    if (el.offsetParent) ro.observe(el.offsetParent)
    return () => { ro.disconnect(); m.flight?.anims.forEach(a => { a.onfinish = null; a.cancel() }) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // The finger.
  useEffect(() => {
    const el = sheet.current
    if (!el) return
    let g: Drag | null = null, speed = speedometer()
    const drop = () => {
      g?.target.removeEventListener('touchend', onEnd)
      g?.target.removeEventListener('touchcancel', onEnd)
      g = null
      m.held = false
    }
    const over = (raw: number) => raw < 0 && !!g?.box
    const onStart = (e: TouchEvent) => {
      const target = e.target as HTMLElement
      if (g || e.touches.length !== 1 || inField(target) || target.closest('[data-own-drag]')) return
      const caught = m.flight !== null
      stop()
      m.held = caught
      g = {x: e.touches[0].clientX, y0: e.touches[0].clientY, t0: e.timeStamp, box: scrollerOf(target, el), card: false, base: 0, scroll: 0, target, caught}
      speed = speedometer()
      // On what was touched and not on the sheet: it hears of the end even when it is taken off the page meanwhile.
      target.addEventListener('touchend', onEnd)
      target.addEventListener('touchcancel', onEnd)
    }
    const letGo = () => { const caught = g?.caught; drop(); if (caught) fly(now.current.size) }
    const onMove = (e: TouchEvent) => {
      if (!g) return
      if (!g.card && e.touches.length > 1) return letGo() // a pinch
      const {clientX: x, clientY: y} = e.touches[0]
      if (!g.card) {
        const dy = y - g.y0, dx = Math.abs(x - g.x)
        if (!dragBegins(dy)) { if (dx >= 10 && !g.caught) drop(); return }
        const top = now.current.size === (now.current.half ? 'large' : 'medium')
        if (!e.cancelable || (!g.caught && dx > Math.abs(dy)) || (g.box && (dy > 0 ? g.box.scrollTop > 0 : top))) return letGo()
        speed.add(g.y0, g.t0)
        g.card = m.held = true
        g.y0 = dragFrom(g.y0, y)
        g.scroll = g.box?.scrollTop ?? 0
        if (!m.moving) { m.from = m.rest - m.y; flushSync(() => setMoving(true)) }
        g.base = m.y
      }
      e.preventDefault()
      speed.add(y, e.timeStamp)
      const raw = g.base + y - g.y0, low = el.offsetHeight - stops()[0][1]
      if (g.box) g.box.scrollTop = g.scroll + (over(raw) ? -raw : 0) // past the largest size the rest of the pull scrolls
      place(raw > low ? low + stretch(raw - low) : raw >= 0 ? raw : over(raw) ? 0 : -stretch(-raw))
    }
    const onEnd = (e: Event) => {
      if (!g) return
      if (!g.card) return letGo()
      const v = speed.at(e.timeStamp), all = stops()
      drop()
      const goal = all[landing(all.map(s => s[1]), el.offsetHeight - m.y, v)][0]
      now.current.onSize(goal)
      fly(goal, v)
    }
    el.addEventListener('touchstart', onStart, {passive: true})
    el.addEventListener('touchmove', onMove, {passive: false})
    return () => { drop(); el.removeEventListener('touchstart', onStart); el.removeEventListener('touchmove', onMove) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return moving
}
