/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        'surface': 'var(--surface)',
        'surface-2': 'var(--surface-2)',
        'segment-on': 'var(--segment-on)',
        'ink': 'var(--ink)',
        'ink-2': 'var(--ink-2)',
        'ink-3': 'var(--ink-3)',
        'separator': 'var(--separator)',
        'field-border': 'var(--field-border)',
        'accent': 'var(--accent)',
        'accent-text': 'var(--accent-text)',
        'accent-tint': 'var(--accent-tint)',
        'danger': 'var(--danger)',
        'warn': 'var(--warn)',
        'ok': 'var(--ok)',
        'mine': 'var(--mine)',
        'on-accent': 'var(--on-accent)',
        'on-danger': 'var(--on-danger)',
        'scrim': 'var(--scrim)',
        'tour-scrim': 'var(--tour-scrim)',
        'live': 'var(--live)',
        'on-live': 'var(--on-live)',
        'on-live-2': 'var(--on-live-2)',
      },
      boxShadow: {
        sheet: '0 -2px 12px var(--scrim-shadow)',
        // The tour's bright spot: a ring, and everything outside it dim.
        spot: '0 0 0 3px var(--on-accent), 0 0 0 9999px var(--tour-scrim)',
        control: '0 2px 8px var(--scrim-shadow)',
      },
      fontSize: {
        'title': ['calc(var(--ts) * 22px)', {lineHeight: 'calc(var(--ts) * 28px)'}],
        'headline': ['calc(var(--ts) * 17px)', {lineHeight: 'calc(var(--ts) * 22px)'}],
        'body': ['calc(var(--ts) * 17px)', {lineHeight: 'calc(var(--ts) * 22px)'}],
        'callout': ['calc(var(--ts) * 16px)', {lineHeight: 'calc(var(--ts) * 21px)'}],
        'subhead': ['calc(var(--ts) * 15px)', {lineHeight: 'calc(var(--ts) * 20px)'}],
        'footnote': ['calc(var(--ts) * 13px)', {lineHeight: 'calc(var(--ts) * 18px)'}],
        'caption': ['calc(var(--ts) * 12px)', {lineHeight: 'calc(var(--ts) * 16px)'}],
        'metric': ['calc(var(--ts) * 28px)', {lineHeight: 'calc(var(--ts) * 32px)'}],
        'metric-sm': ['calc(var(--ts) * 22px)', {lineHeight: 'calc(var(--ts) * 28px)'}],
      },
      borderRadius: {
        sm: '8px',
        btn: '12px',
        tile: '14px',
        sheet: '20px',
      },
    },
  },
  plugins: [],
}
