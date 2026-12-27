import * as bcrypt from 'bcrypt';
import * as speakeasy from 'speakeasy';
import { SuperAdminService } from './super-admin.service';

const SECRET = 's'.repeat(48);

async function build(admin: Record<string, unknown>) {
  const row = { id: 'a1', email: 'boss@avi.test', passwordHash: await bcrypt.hash('right-password', 4), totpEnabled: false, totpSecret: null, ...admin };
  const prisma = {
    superAdmin: {
      findUnique: jest.fn(async () => row),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => Object.assign(row, data)),
    },
  };
  const jwt = { sign: jest.fn(() => 'signed-token') };
  const svc = Object.create(SuperAdminService.prototype) as SuperAdminService;
  Object.assign(svc, { prisma, jwt });
  return { svc, prisma, jwt, row };
}

describe('super admin sign-in', () => {
  const env = process.env.SUPER_ADMIN_SECRET;
  beforeEach(() => { process.env.SUPER_ADMIN_SECRET = SECRET; });
  afterAll(() => { process.env.SUPER_ADMIN_SECRET = env; });

  it('refuses to sign anyone in without a real signing secret', async () => {
    delete process.env.SUPER_ADMIN_SECRET;
    const { svc, jwt } = await build({});
    await expect(svc.login('boss@avi.test', 'right-password')).rejects.toThrow('not configured');
    expect(jwt.sign).not.toHaveBeenCalled();
  });

  it('signs in with the password alone while two-factor is off', async () => {
    const { svc, jwt } = await build({});
    await expect(svc.login('boss@avi.test', 'right-password')).resolves.toEqual({ token: 'signed-token' });
    expect(jwt.sign).toHaveBeenCalledWith(expect.anything(), { secret: SECRET, expiresIn: '8h' });
  });

  it('with two-factor on, asks for the code and checks it', async () => {
    const secret = speakeasy.generateSecret({ length: 20 }).base32;
    const { svc } = await build({ totpEnabled: true, totpSecret: secret });
    await expect(svc.login('boss@avi.test', 'right-password')).rejects.toThrow('TOTP_REQUIRED');
    await expect(svc.login('boss@avi.test', 'right-password', '000000')).rejects.toThrow('wrong');
    const code = speakeasy.totp({ secret, encoding: 'base32' });
    await expect(svc.login('boss@avi.test', 'right-password', code)).resolves.toEqual({ token: 'signed-token' });
    await expect(svc.login('boss@avi.test', 'wrong-password', code)).rejects.toThrow('Invalid credentials');
  });

  it('turns two-factor on only after a correct code, and off only with one', async () => {
    const { svc, row } = await build({});
    const { secret } = await svc.startTotpSetup('a1');
    await expect(svc.confirmTotp('a1', '123456')).rejects.toThrow('wrong');
    expect(row.totpEnabled).toBe(false);
    await svc.confirmTotp('a1', speakeasy.totp({ secret, encoding: 'base32' }));
    expect(row.totpEnabled).toBe(true);
    await expect(svc.disableTotp('a1', '123456')).rejects.toThrow('wrong');
    await svc.disableTotp('a1', speakeasy.totp({ secret, encoding: 'base32' }));
    expect(row).toMatchObject({ totpEnabled: false, totpSecret: null });
  });
});
