import { UnauthorizedException } from '@nestjs/common';

export interface GoogleProfile {
  googleId: string;
  /** Only set when Google says the address is verified: accounts are linked by email. */
  email: string | null;
  name: string;
  avatarUrl: string | null;
}

type FetchLike = (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** The OAuth client ids whose tokens this server accepts: the web client and the desktop client. */
export function allowedGoogleClientIds(env: NodeJS.ProcessEnv = process.env): string[] {
  return [env.GOOGLE_CLIENT_ID, env.GOOGLE_DESKTOP_CLIENT_ID]
    .map((id) => id?.trim() ?? '')
    .filter((id) => id.length > 0);
}

/**
 * Turn a Google access token sent by the web or desktop app into a profile.
 *
 * A Google access token proves who the user is, but not which app it was issued to.
 * Without the audience check, any other site using "Sign in with Google" could replay
 * a token it got from one of our users and sign in to Faida as them. So the token's
 * client id (azp / aud from Google's tokeninfo) must be one of ours, and the
 * profile read afterwards must belong to the same Google account.
 */
export async function verifyGoogleAccessToken(
  accessToken: unknown,
  allowedClientIds: string[],
  fetchFn: FetchLike = fetch as unknown as FetchLike,
): Promise<GoogleProfile> {
  if (typeof accessToken !== 'string' || accessToken.length === 0 || accessToken.length > 4096) {
    throw new UnauthorizedException('Invalid Google access token');
  }
  if (allowedClientIds.length === 0) {
    throw new UnauthorizedException('Google sign-in is not configured on this server');
  }
  const token = encodeURIComponent(accessToken);

  const infoRes = await fetchFn(`https://oauth2.googleapis.com/tokeninfo?access_token=${token}`);
  if (!infoRes.ok) throw new UnauthorizedException('Invalid Google access token');
  const info = (await infoRes.json()) as { azp?: string; aud?: string; sub?: string; expires_in?: string | number };
  const issuedTo = [info.azp, info.aud].filter((v): v is string => typeof v === 'string');
  if (!issuedTo.some((id) => allowedClientIds.includes(id))) {
    throw new UnauthorizedException('This Google token was not issued for Faida');
  }
  if (info.expires_in !== undefined && Number(info.expires_in) <= 0) {
    throw new UnauthorizedException('Google access token has expired');
  }

  const userRes = await fetchFn(`https://www.googleapis.com/oauth2/v3/userinfo?access_token=${token}`);
  if (!userRes.ok) throw new UnauthorizedException('Invalid Google access token');
  const profile = (await userRes.json()) as {
    sub?: string; email?: string; email_verified?: boolean | string; name?: string; picture?: string;
  };
  if (!profile.sub || (info.sub && info.sub !== profile.sub)) {
    throw new UnauthorizedException('Invalid Google access token');
  }
  const verified = profile.email_verified === true || profile.email_verified === 'true';

  return {
    googleId: profile.sub,
    email: verified && profile.email ? profile.email : null,
    name: profile.name ?? 'Google User',
    avatarUrl: profile.picture ?? null,
  };
}
