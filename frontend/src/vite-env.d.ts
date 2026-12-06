/// <reference types="vite/client" />

declare module '*.png' {
  const value: string;
  export default value;
}

interface ImportMetaEnv {
  /** Where latest.json and the tile archives are served; default https://tiles.siterkep.hu */
  readonly VITE_TILES_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
