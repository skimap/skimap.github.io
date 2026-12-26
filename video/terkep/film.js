// Draws the film at one moment: film.seek(seconds). Nothing here runs by itself, so every picture can be made alone.
const $ = q => document.querySelector(q), clamp = x => Math.min(1, Math.max(0, x))
const out = x => 1 - (1 - clamp(x)) ** 3, soft = x => { x = clamp(x); return x * x * (3 - 2 * x) }
const SLIDE = 0.65 // a new picture comes up like the app's sheets
const film = {
  async open(takes) {
    this.takes = takes
    this.beats = build(takes)
    this.length = this.beats.at(-1).at + this.beats.at(-1).len
    await document.fonts.load('700 50px Film', 'aőű')
    this.says = this.beats.map(b => {
      const d = document.createElement('div')
      d.className = 'say' + (b.end ? ' end' : '')
      d.innerHTML = b.end
        ? `<img src="../assets/icon.svg"><h1>${b.h}</h1><div class="s">${b.s}</div><div class="small">${b.small.join('<br>')}</div><div class="credit">${b.credit}</div>`
        : `<h1>${b.h}</h1>${b.s ? `<div class="s">${b.s}</div>` : ''}${(b.key ?? []).map(k => `<div class="k"><i style="background:${k[0]}"></i>${k[1]}</div>`).join('')}`
      $('#card').append(d)
      return {d, parts: [...d.children]}
    })
    await Promise.all([...document.images].filter(i => i.src).map(i => i.decode()))
    for (const s of this.says) {
      s.h = s.d.offsetHeight
      const wide = Math.max(...s.parts.map(p => { const r = document.createRange(); r.selectNodeContents(p); return r.getBoundingClientRect().right }))
      if (wide > 994) console.error('too wide: ' + s.d.innerText)
    }
    return {length: this.length, beats: this.beats.map((b, i) => ({at: b.at, len: b.len, read: b.read, chars: b.chars, h: b.h, card: this.says[i].h}))}
  },
  /** The take's own second that the picture shows. */
  moment(b, t) { return Math.min(b.to, b.from + Math.max(0, t - b.at - b.go)) },
  async show(el, b, t) {
    const n = FILMED[b.name] ?? b.name, T = this.takes[n], s = b.name === 'file' ? 5 : this.moment(b, t)
    const f = Math.min(T.frames - 1, Math.round(s * T.fps)), src = `../footage/${n}-frames/${String(f).padStart(5, '0')}.jpg`, img = el.querySelector('img')
    if (img.getAttribute('src') !== src) { img.setAttribute('src', src); await img.decode() }
    img.style.top = `${DOWN[b.name] ?? 0}px`
    el.style.background = DOWN[b.name] ? '#ffffff' : '#f4f7fb'
  },
  async seek(t) {
    const B = this.beats, i = Math.max(0, B.findLastIndex(b => b.at <= t)), b = B[i], was = B[i - 1], u = t - b.at
    // the pictures; the file lies over the picture before it
    const slide = b.fresh && was && b.name !== 'file' ? out(u / SLIDE) : 1
    await this.show($('#b'), b, t)
    $('#b').style.transform = `translateY(${1920 * (1 - slide)}px)`
    $('#b').style.borderRadius = `${slide < 1 ? 60 : 0}px ${slide < 1 ? 60 : 0}px 0 0`
    if (slide < 1) await this.show($('#a'), was, b.at)
    $('#a').style.visibility = slide < 1 ? 'visible' : 'hidden'
    $('#dim').style.opacity = slide < 1 ? 0.25 * slide : 0
    // the file
    const doc = $('#doc'), file = b.name === 'file'
    doc.style.display = file ? 'block' : 'none'
    $('#hush').style.opacity = file ? 0.45 * soft(u / 0.6) : 0
    if (file) { doc.style.transform = `translateY(${1150 * (1 - out((u - 0.3) / 0.7))}px)`; $('#run').style.strokeDasharray = `${soft((u - 0.9) / 1.6)} 2` }
    // the card: its height, then the words, the large line first
    const rise = i ? 1 : out((u - 0.1) / 0.6), h0 = was ? this.says[i - 1].h : this.says[0].h, k = soft(u / 0.4), card = $('#card')
    card.style.height = `${h0 + (this.says[i].h - h0) * k}px`
    card.style.top = `${b.end ? 196 + 184 * k : 196}px`
    card.style.transform = `translateY(${-700 * (1 - rise)}px)`
    this.says.forEach((s, j) => {
      s.d.style.visibility = j === i || j === i - 1 && u < 0.22 ? 'visible' : 'hidden'
      s.parts.forEach((p, n) => {
        const x = j === i ? out((u - (i ? 0.2 : 0.35) - Math.min(n, 3) * 0.16) / 0.4) : 1 - clamp(u / 0.2)
        p.style.opacity = x
        p.style.transform = `translateY(${j === i ? 26 * (1 - x) : -14 * (1 - x)}px)`
      })
    })
    $('#tag').textContent = b.tag ?? ''
    $('#tag').style.opacity = b.tag ? Math.min(clamp((u - 0.7) / 0.3), clamp((b.len - u) / 0.2)) : 0
    // a finger: comes down where the app was touched
    let touch = null
    const T = this.takes[b.name]
    for (const p of T?.taps ?? []) { const s = p.frame / T.fps - b.from, d = u - b.go - s; if (s >= -0.01 && p.frame / T.fps <= b.to + 0.05 && d > -0.35 && d < 0.55) touch = {...p, d} }
    const [dot, ring] = document.querySelectorAll('#touch i')
    $('#touch').style.display = touch ? 'block' : 'none'
    if (touch) {
      Object.assign($('#touch').style, {left: `${touch.x}px`, top: `${touch.y + (DOWN[b.name] ?? 0)}px`})
      const inn = out((touch.d + 0.35) / 0.3), off = clamp((touch.d - 0.15) / 0.35)
      dot.style.opacity = inn * (1 - off); dot.style.transform = `translate(-50%, -50%) scale(${1.5 - 0.5 * inn})`
      const r = 96 + 120 * out(touch.d / 0.5)
      ring.style.opacity = touch.d > 0 ? 1 - clamp(touch.d / 0.5) : 0; ring.style.width = ring.style.height = `${r}px`
    }
  },
}
