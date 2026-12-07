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
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** "<git short sha> <YYYY-MM-DD>", defined by Vite (and vitest) at build time. */
declare const __APP_VERSION__: string;
