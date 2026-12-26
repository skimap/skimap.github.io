// Plays a shorter film (uploads.js, features.js): parts of the long one, and scenes of its own between them.
// The long film's timeline stays as it is and is moved to the second that the part needs; the new scenes draw on the same canvases.
(() => {
  const CUT = window.CUT, long = window.FILM.tl, END = 2.7 * CUT.length, B = window.FILM.B;
  const tl = gsap.timeline({ paused: true, onUpdate: () => draw(tl.time()) }), kit = window.KIT(tl), { el, back, front, W, H, show } = kit;
  const scenes = CUT.scenes({ ...window.FILM, ...kit, tl, B, END });
  const partAt = t => CUT.parts.findLast(p => t >= B(p.at) - 1e-6) ?? CUT.parts[0];
  const draw = t => {
    const p = partAt(t); CUT.now = t; el('root').classList.toggle('own', !!p.scene);
    long.time(p.scene ? B(p.rest) : t + B(p.long) - B(p.at), true);
    if (p.scene) {
      for (const g of [back, front]) g.clearRect(0, 0, W, H);
      document.querySelectorAll('.app').forEach(a => show(a.id, ''));
      scenes[p.scene](t); if (CUT.day) window.FILM.dayline(B(p.rest));
    } else { for (const id of CUT.windows) show(id, ''); window.redraw(); scenes.over?.(t); }
  };
  tl.to({}, { duration: END }, 0);
  window.redrawCut = () => draw(tl.time());
  document.querySelectorAll('img').forEach(i => i.complete || i.addEventListener('load', window.redrawCut));
  document.fonts.load('760 74px Film').then(window.redrawCut);
  draw(0);
  window.__timelines['main'] = tl;
})();
