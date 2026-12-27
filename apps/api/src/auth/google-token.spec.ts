import { UnauthorizedException } from '@nestjs/common';
import { allowedGoogleClientIds, verifyGoogleAccessToken } from './google-token';

const OURS = 'faida-web.apps.googleusercontent.com';
const DESKTOP = 'faida-desktop.apps.googleusercontent.com';

function fakeFetch(info: object | null, user: object | null) {
  const calls: string[] = [];
  const fn = async (url: string) => {
    calls.push(url);
    const body = url.includes('tokeninfo') ? info : user;
    return { ok: body !== null, json: async () => body };
  };
  return { fn, calls };
}

const user = { sub: '123', email: 'Owner@Shop.co.ke', email_verified: true, name: 'Owner', picture: 'p.png' };

describe('verifyGoogleAccessToken', () => {
  it('accepts a token issued to our web client', async () => {
    const { fn } = fakeFetch({ azp: OURS, aud: OURS, sub: '123', expires_in: '3000' }, user);
    await expect(verifyGoogleAccessToken('tok', [OURS, DESKTOP], fn)).resolves.toEqual({
      googleId: '123', email: 'Owner@Shop.co.ke', name: 'Owner', avatarUrl: 'p.png',
    });
  });

  it('accepts a token issued to our desktop client', async () => {
    const { fn } = fakeFetch({ azp: DESKTOP, aud: DESKTOP, sub: '123' }, user);
    await expect(verifyGoogleAccessToken('tok', [OURS, DESKTOP], fn)).resolves.toMatchObject({ googleId: '123' });
  });

  it('rejects a token issued to some other app', async () => {
    const { fn, calls } = fakeFetch({ azp: 'other.apps.googleusercontent.com', aud: 'other.apps.googleusercontent.com', sub: '123' }, user);
    await expect(verifyGoogleAccessToken('tok', [OURS], fn)).rejects.toThrow('not issued for Faida');
    expect(calls.some((u) => u.includes('userinfo'))).toBe(false);
  });

  it('rejects when Google does not recognise the token', async () => {
    const { fn } = fakeFetch(null, user);
    await expect(verifyGoogleAccessToken('tok', [OURS], fn)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects when the profile belongs to a different account than the token', async () => {
    const { fn } = fakeFetch({ azp: OURS, sub: '999' }, user);
    await expect(verifyGoogleAccessToken('tok', [OURS], fn)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('drops an unverified email so it cannot be used to link accounts', async () => {
    const { fn } = fakeFetch({ azp: OURS, sub: '123' }, { ...user, email_verified: false });
    await expect(verifyGoogleAccessToken('tok', [OURS], fn)).resolves.toMatchObject({ email: null });
  });

  it('refuses when no client id is configured', async () => {
    const { fn, calls } = fakeFetch({ azp: OURS }, user);
    await expect(verifyGoogleAccessToken('tok', [], fn)).rejects.toThrow('not configured');
    expect(calls).toHaveLength(0);
  });

  it('refuses a missing or non-string token', async () => {
    const { fn } = fakeFetch({ azp: OURS }, user);
    await expect(verifyGoogleAccessToken(undefined, [OURS], fn)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(verifyGoogleAccessToken({ x: 1 }, [OURS], fn)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('url-encodes the token', async () => {
    const { fn, calls } = fakeFetch({ azp: OURS, sub: '123' }, user);
    await verifyGoogleAccessToken('a&b=c', [OURS], fn);
    expect(calls[0]).toContain('access_token=a%26b%3Dc');
  });
});

describe('allowedGoogleClientIds', () => {
  it('lists the configured web and desktop ids, skipping blanks', () => {
    expect(allowedGoogleClientIds({ GOOGLE_CLIENT_ID: ` ${OURS} `, GOOGLE_DESKTOP_CLIENT_ID: '' } as NodeJS.ProcessEnv)).toEqual([OURS]);
    expect(allowedGoogleClientIds({} as NodeJS.ProcessEnv)).toEqual([]);
  });
});
