import { describe, expect, it } from 'vitest';
import { shouldShowLanding, type LandingGateInput } from '../landingGate';

const visitor: LandingGateInput = { pathname: '/', isAuthenticated: false, isDesktop: false, isInstalled: false, deviceUsed: false };

describe('shouldShowLanding', () => {
  it('shows the landing page to a first-time browser visitor at /', () => {
    expect(shouldShowLanding(visitor)).toBe(true);
  });

  it('never shows it on a till: signed in, desktop app, installed app, or a device used before', () => {
    expect(shouldShowLanding({ ...visitor, isAuthenticated: true })).toBe(false);
    expect(shouldShowLanding({ ...visitor, isDesktop: true })).toBe(false);
    expect(shouldShowLanding({ ...visitor, isInstalled: true })).toBe(false);
    expect(shouldShowLanding({ ...visitor, deviceUsed: true })).toBe(false);
  });

  it('leaves every other path alone, so /login and shared links still open directly', () => {
    for (const pathname of ['/login', '/pos', '/track/ORD-1', '/shop/abc', '/affiliate']) {
      expect(shouldShowLanding({ ...visitor, pathname })).toBe(false);
    }
  });

  it('sends /welcome without the slash to the real page, whoever asks', () => {
    expect(shouldShowLanding({ ...visitor, pathname: '/welcome', isDesktop: true, deviceUsed: true })).toBe(true);
  });
});
