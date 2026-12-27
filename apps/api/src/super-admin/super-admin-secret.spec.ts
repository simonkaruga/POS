import { superAdminSecret } from './super-admin-secret';

describe('superAdminSecret', () => {
  it('returns a long, real secret', () => {
    const s = 'k'.repeat(48);
    expect(superAdminSecret({ SUPER_ADMIN_SECRET: s } as NodeJS.ProcessEnv)).toBe(s);
  });

  it('refuses a missing, short or example secret instead of falling back to a known one', () => {
    for (const v of [undefined, '', 'short', 'super-admin-change-me', 'change-me-to-64-chars-long-random-string-xxxxxxxxxxxxxxxxxxxx']) {
      expect(() => superAdminSecret({ SUPER_ADMIN_SECRET: v } as NodeJS.ProcessEnv)).toThrow('not configured');
    }
  });
});
