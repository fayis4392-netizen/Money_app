import { useSyncExternalStore } from 'react'

/*
 * "Install app": the browser offers to put Exchange Ledger on the home screen / desktop as its
 * own window. Chrome and Edge (Android, Windows, Mac) let us show their install prompt from a
 * button; Safari on iPhone/iPad and Mac has no prompt, so we show the steps instead.
 */

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallPromptEvent | null = null
let installedNow = false
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((f) => f())

export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

export function setUpInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // we show our own button in Settings
    deferred = e as InstallPromptEvent
    changed()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    installedNow = true
    changed()
  })
  if (import.meta.env.PROD && 'serviceWorker' in navigator)
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}

export type InstallState = 'installed' | 'ready' | 'ios' | 'ios-chrome' | 'ios-other' | 'safari-mac' | 'manual'

function current(): InstallState {
  if (installedNow || isStandalone()) return 'installed'
  if (deferred) return 'ready'
  const ua = navigator.userAgent
  const iOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  if (iOS) return /CriOS|EdgiOS/.test(ua) ? 'ios-chrome' : /FxiOS|OPiOS/.test(ua) ? 'ios-other' : 'ios'
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua)) return 'safari-mac'
  return 'manual'
}

let snapshot: InstallState | null = null
const subscribe = (f: () => void) => {
  const g = () => { snapshot = null; f() }
  listeners.add(g)
  return () => listeners.delete(g)
}
export const useInstallState = () => useSyncExternalStore(subscribe, () => (snapshot ??= current()))

/** Shows the browser's install prompt. Returns true if the user accepted. */
export async function installApp() {
  if (!deferred) return false
  const e = deferred
  await e.prompt()
  const { outcome } = await e.userChoice
  deferred = null
  if (outcome === 'accepted') installedNow = true
  changed()
  return outcome === 'accepted'
}
