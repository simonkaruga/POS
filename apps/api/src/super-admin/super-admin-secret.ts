import { ServiceUnavailableException } from '@nestjs/common';

/**
 * The key super-admin tokens are signed with. Super admins can see and change every business, so there is no
 * default: the code used to fall back to a fixed string that is in the public source, and with SUPER_ADMIN_SECRET
 * unset anyone could sign their own super-admin token. A missing, short or example value now refuses instead.
 */
export function superAdminSecret(env: NodeJS.ProcessEnv = process.env): string {
  const s = (env.SUPER_ADMIN_SECRET ?? '').trim();
  if (s.length < 32 || /change-me|super-admin-change/i.test(s)) {
    throw new ServiceUnavailableException('Super admin sign-in is not configured: set SUPER_ADMIN_SECRET to a long random value.');
  }
  return s;
}
