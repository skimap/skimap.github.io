// All type sizes are calc(var(--ts) * Npx). --ts follows the phone's text size (see installTextScale).
const BASE_PX = 17;

/** The scale for a body font size in px: size / 17, clamped to 1..2; anything not finite gives 1. */
export function textScaleFrom(px: number): number {
    if (!Number.isFinite(px)) return 1;
    return Math.min(2, Math.max(1, px / BASE_PX));
}

/** The scale in use, for sizes that are computed in script. */
export const currentTextScale = (): number =>
    typeof document === 'undefined' ? 1 : parseFloat(document.documentElement.style.getPropertyValue('--ts')) || 1;

/** Set --ts on the root from a hidden probe styled `font: -apple-system-body`; re-read when the page becomes visible. */
export function installTextScale(doc: Document): () => void {
    const probe = doc.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;left:-9999px;top:0;font:-apple-system-body';
    probe.textContent = 'A';
    doc.body.appendChild(probe);
    const view = doc.defaultView;
    const read = () => {
        const px = parseFloat(view?.getComputedStyle(probe).fontSize ?? '');
        doc.documentElement.style.setProperty('--ts', String(textScaleFrom(px)));
    };
    const onVisible = () => { if (doc.visibilityState === 'visible') read(); };
    read();
    doc.addEventListener('visibilitychange', onVisible);
    return () => {
        doc.removeEventListener('visibilitychange', onVisible);
        probe.remove();
    };
}
