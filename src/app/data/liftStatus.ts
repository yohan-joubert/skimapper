import { Capacitor } from '@capacitor/core'
import type { KnownResort } from '../../core/graph/knownResorts'
import type { ResortLiftStatus } from '../../core/status/liftStatus'

/**
 * Live lift openings: a web-only prototype. The feeds are undocumented, so the Android app doesn't
 * call them until the resorts agree.
 */
export const LIFT_STATUS_ENABLED = !Capacitor.isNativePlatform()

/** The app refreshes the status this often while a resort is open. */
export const REFRESH_MS = 5 * 60 * 1000

export const hasLiftStatus = (known: KnownResort | undefined): boolean => LIFT_STATUS_ENABLED && !!known?.liftStatus

/** GET /api/lift-status?resort=<id> (the Vercel relay). */
export async function fetchLiftStatus(resortId: string): Promise<ResortLiftStatus> {
  const url = new URL(`api/lift-status?resort=${encodeURIComponent(resortId)}`, document.baseURI)
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error ?? `the lift status service answered HTTP ${response.status}`)
  }
  const text = await response.text()
  if (!text.trimStart().startsWith('{')) throw new Error('the lift status service is not reachable')
  return JSON.parse(text) as ResortLiftStatus
}
