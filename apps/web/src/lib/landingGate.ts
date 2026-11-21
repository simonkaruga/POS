/**
 * The public landing page (apps/landing, published at /welcome/) is for people discovering Faida in a browser. A till
 * must never open on it: the desktop app, an installed PWA and any device that has been signed in on before go straight
 * to the sign-in screen, as they always have.
 */
import { inDesktopApp } from './desktopServer';

export const LANDING_PATH = '/welcome/';
/** Written on every sign-in, so a device that has been used is treated as a till from then on. */
export const DEVICE_USED_KEY = 'faida-device-used';

export interface LandingGateInput {
  pathname: string;
  isAuthenticated: boolean;
  /** Tauri desktop app. */
  isDesktop: boolean;
  /** Installed PWA (display-mode: standalone) or iOS home-screen app. */
  isInstalled: boolean;
  /** This browser has signed in before, or was set up as a till with a business code. */
  deviceUsed: boolean;
}

export function shouldShowLanding(input: LandingGateInput): boolean {
  // `/welcome` without the slash can reach the app through the SPA fallback; send it to the real page.
  if (input.pathname === '/welcome') return true;
  if (input.pathname !== '/') return false;
  return !input.isAuthenticated && !input.isDesktop && !input.isInstalled && !input.deviceUsed;
}

function safeGet(storage: Storage | undefined, key: string): string | null {
  try { return storage?.getItem(key) ?? null; } catch { return null; }
}

/** Reads the browser and, when the landing page should show, leaves for it. Returns true when it navigated away. */
export function redirectToLandingIfNeeded(isAuthenticated: boolean): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  const show = shouldShowLanding({
    pathname: window.location.pathname,
    isAuthenticated,
    isDesktop: inDesktopApp(),
    isInstalled: Boolean(window.matchMedia?.('(display-mode: standalone)').matches || nav.standalone),
    deviceUsed: Boolean(safeGet(window.localStorage, DEVICE_USED_KEY) || safeGet(window.localStorage, 'pos-business-id')),
  });
  if (show) window.location.replace(LANDING_PATH);
  return show;
}

export function markDeviceUsed(): void {
  try { window.localStorage.setItem(DEVICE_USED_KEY, '1'); } catch { /* storage blocked: the landing page may show again */ }
}
