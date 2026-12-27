import { execSync } from 'node:child_process'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { daySlopes } from './daySlopes'
import { notices } from './notices'

// "<git short sha> <YYYY-MM-DD>", shown at the bottom of the info modal.
function appVersion(): string {
  let sha = 'dev'
  try {
    sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch { /* not a git checkout */ }
  return `${sha} ${new Date().toISOString().slice(0, 10)}`
}

const THEME_COLOR = '#0d4fb0'

// push-config.js tells the service worker where the day server is (empty: there is none).
function pushConfig(): Plugin {
  let url = ''
  return {
    name: 'push-config',
    configResolved(config) { url = config.env.VITE_DAY_URL ?? '' },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'push-config.js', source: `self.SKIMAP_DAY_URL = ${JSON.stringify(url)}\n` })
    },
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    pushConfig(),
    daySlopes(),
    notices(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'siterkep.hu',
        short_name: 'siterkep',
        display: 'standalone',
        start_url: './',
        scope: './',
        theme_color: THEME_COLOR,
        background_color: '#ffffff',
        // Android's Share menu, once the app is installed; share-sw.js answers. Types only: Android goes by them, and a
        // file extension here can break the installed app. Many apps call a GPX or FIT file only "some bytes".
        share_target: {
          action: './share-day',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            files: [{
              name: 'recordings',
              accept: ['application/gpx+xml', 'application/gpx', 'application/xml', 'text/xml', 'application/vnd.ant.fit', 'application/fit',
                'application/zip', 'application/x-zip-compressed', 'application/octet-stream'],
            }],
          },
        },
        icons: [
          { src: 'icons/home-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/home-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,json}'],
        globIgnores: ['tiles/**', 'studio/**', 'embed/**', '404.html'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: 'index.html',
        // The studio and the map for other sites are pages of their own; the app's service worker never answers for them.
        navigateFallbackDenylist: [/\/studio(\/|$)/, /\/embed(\/|$)/],
        importScripts: ['push-config.js', 'push-sw.js', 'share-sw.js', 'link-sw.js'],
        clientsClaim: false,
        skipWaiting: false,
        // The tiles host is any origin but the app's own; routes match on the path. Each
        // urlPattern is serialised into sw.js, so it must not reference anything outside itself.
        // .pmtiles archives are deliberately never routed.
        runtimeCaching: [
          // latest.json is left out on purpose: the app keeps the last one itself and has to know when it is offline.
          {
            urlPattern: ({ url }) => url.origin !== self.location.origin && /\/offline(-[^/]+)?\.json$/.test(url.pathname),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'skimap-manifest',
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 6 },
            },
          },
          {
            urlPattern: ({ url }) => url.origin !== self.location.origin &&
              (/\/(descents|segments|routes|routes-eu|areas|resorts|huts)\.json$/.test(url.pathname) || /\/(routes|cards)\/eu\/[^/]+\.json$/.test(url.pathname) || /\/assets\/(fonts|sprites)\//.test(url.pathname)),
            handler: 'StaleWhileRevalidate',
            // No expiry by age: saved areas need their files. The app prunes old per-build json itself.
            options: { cacheName: 'skimap-assets' },
          },
          // Terrain shading of saved areas is answered from the cache; browsing never adds to it.
          {
            urlPattern: ({ url }) => url.origin !== self.location.origin &&
              /\/europe\/hillshade\/v1\/\d+\/\d+\/\d+\.png$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'skimap-assets', plugins: [{ cacheWillUpdate: async () => null }] },
          },
        ],
      },
    }),
  ],
  base: './', // CRITICAL for GitHub Pages
  build: {rollupOptions: {
    input: {main: 'index.html', studio: 'studio/index.html', embed: 'embed/index.html'},
    // The libraries change rarely: in files of their own, a new version of the app does not load them again.
    output: {manualChunks: id => /node_modules\/(maplibre-gl|@maplibre|pmtiles|@protomaps)\//.test(id) ? 'map-library'
      : /node_modules\/(react|react-dom|scheduler)\//.test(id) ? 'react' : undefined},
  }},
  define: { __APP_VERSION__: JSON.stringify(appVersion()) },
})
