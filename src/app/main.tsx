import { Capacitor } from '@capacitor/core'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import '../styles.css'
import { App } from './App'
import { installBackButton } from './router'
import { actions } from './store'

// HeroUI's dark theme follows the phone (index.html sets it before the first paint).
const dark = matchMedia('(prefers-color-scheme: dark)')
const applyTheme = () => {
  document.documentElement.classList.toggle('dark', dark.matches)
  document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light'
}
applyTheme()
dark.addEventListener('change', applyTheme)

if (Capacitor.isNativePlatform()) {
  // The app ships its files: a service worker left from an older version would serve stale ones.
  void navigator.serviceWorker?.getRegistrations().then((rs) => rs.forEach((r) => void r.unregister()))
} else {
  registerSW({ immediate: true })
}

installBackButton()
void actions.init()
// Back in the app: a "My location" over a minute old is updated.
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && actions.refreshMyLocation())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
