/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare module '*.png' {
  const value: string;
  export default value;
}

interface ImportMetaEnv {
  /** Where latest.json and the tile archives are served; default https://tiles.siterkep.hu */
  readonly VITE_TILES_BASE?: string;
  /** Base URL of the live group server; empty or unset disables the feature. */
  readonly VITE_LIVE_URL?: string;
  /** "off": phones never ask Open-Meteo's free service, which is for non-commercial use (docs/setup-weather.md). */
  readonly VITE_FREE_WEATHER?: string;
  /** Base URL of the "add your day" server; empty or unset hides every day feature. */
  readonly VITE_DAY_URL?: string;
  /** Google sign-in client id; empty or unset hides the Google button. */
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  /** The iPhone shortcut's page on iCloud; empty hides it. */
  readonly VITE_SHORTCUT_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** "<git short sha> <YYYY-MM-DD>", defined by Vite (and vitest) at build time. */
declare const __APP_VERSION__: string;
