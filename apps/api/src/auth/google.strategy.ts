import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy, VerifyCallback } from 'passport-google-oauth20';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';

@Injectable()
export class GoogleStrategy extends PassportStrategy(Strategy, 'google') {
  constructor(
    config: ConfigService,
    private authService: AuthService,
  ) {
    super({
      clientID: config.get<string>('GOOGLE_CLIENT_ID') || 'google-oauth-not-configured',
      clientSecret: config.get<string>('GOOGLE_CLIENT_SECRET') || 'google-oauth-not-configured',
      callbackURL: config.get<string>('GOOGLE_CALLBACK_URL') ?? 'http://localhost:3010/api/v1/auth/google/callback',
      scope: ['email', 'profile'],
    });
  }

  async validate(
    _accessToken: string,
    _refreshToken: string,
    profile: { id: string; emails?: { value: string; verified?: boolean | string }[]; displayName: string; photos?: { value: string }[] },
    done: VerifyCallback,
  ): Promise<void> {
    // Accounts are linked by email, so only trust an address Google has verified.
    const first = profile.emails?.[0];
    const verified = first?.verified === true || first?.verified === 'true';
    const email = verified && first?.value ? first.value : null;
    const avatarUrl = profile.photos?.[0]?.value ?? null;

    const result = await this.authService.loginWithGoogle({
      googleId: profile.id,
      email,
      name: profile.displayName,
      avatarUrl,
    });

    done(null, result);
  }
}
