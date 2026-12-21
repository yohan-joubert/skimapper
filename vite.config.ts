/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  // Relative paths: the same build is served from the web host and from the Capacitor app.
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // Registered in main.tsx, on the web only: in the native app a service worker would keep
      // serving the previous version after an update.
      injectRegister: false,
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'SkiMapper',
        short_name: 'SkiMapper',
        description: 'Routes between slopes and lifts, at your ski level.',
        theme_color: '#1565C0',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '.',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Resort snapshots are large: fetched on demand, not precached.
        globIgnores: ['resorts/**', 'skiareas/**'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
  test: {
    testTimeout: 120_000,
  },
})
