import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { useSyncExternalStore } from 'react'

/**
 * Hash routes, so browser history (and the Android back button) moves between screens:
 * #/ plan · #/resorts resort picker · #/route/<n> route detail.
 */
export type Route = { name: 'plan' } | { name: 'resorts' } | { name: 'route'; index: number }

function parse(hash: string): Route {
  const path = hash.replace(/^#\/?/, '')
  if (path === 'resorts') return { name: 'resorts' }
  const m = /^route\/(\d+)$/.exec(path)
  if (m) return { name: 'route', index: Number(m[1]) }
  return { name: 'plan' }
}

let current = parse(location.hash)
const listeners = new Set<() => void>()
window.addEventListener('hashchange', () => {
  current = parse(location.hash)
  listeners.forEach((l) => l())
})

export function useRoute(): Route {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
}

export function navigate(path: string) {
  location.hash = `#/${path}`
}

/** Back in history, or to the plan screen when there is no previous screen. */
export function goBack() {
  if (history.length > 1 && current.name !== 'plan') history.back()
  else location.replace('#/')
}

/** Android: the hardware back button goes back a screen, and leaves the app from the plan screen. */
export function installBackButton() {
  if (!Capacitor.isNativePlatform()) return
  void CapacitorApp.addListener('backButton', () => {
    if (current.name === 'plan') void CapacitorApp.exitApp()
    else goBack()
  })
}
