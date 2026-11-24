import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/shared/domain/domain-error';
import { EmailAlreadyInUse, InvalidCredentials, InvalidRefreshToken } from '../../src/modules/identity/domain/errors/identity.errors';
import { buildIdentity } from './fakes';

const account = { name: 'Ana Souza', email: 'Ana@Email.com ', password: 'segredo123', crp: '06 / 123456', phone: '(11) 99999-0000' };

describe('RegisterAccount', () => {
  it('creates user, tenant with OWNER membership and a session', async () => {
    const id = buildIdentity();
    const { user, tenant, session } = await id.register.execute(account);

    expect(user.email.value).toBe('ana@email.com');
    expect(user.crp?.value).toBe('06/123456');
    expect(user.phone?.value).toBe('+5511999990000');
    expect(tenant.name).toBe('Consultório Ana Souza');
    expect(tenant.timezone).toBe('America/Sao_Paulo');
    expect(tenant.owner.userId).toBe(user.id);
    expect(session.identity).toEqual({ userId: user.id, tenantId: tenant.id, role: 'OWNER' });
    expect(id.refreshSessions.rows.size).toBe(1);
  });

  it('rejects a duplicated e-mail (case-insensitive)', async () => {
    const id = buildIdentity();
    await id.register.execute(account);
    await expect(id.register.execute({ ...account, email: 'ANA@email.com' })).rejects.toBeInstanceOf(EmailAlreadyInUse);
  });

  it.each([
    ['weak password', { password: 'abcdefgh' }],
    ['invalid CRP', { crp: '123' }],
    ['invalid phone', { phone: '123' }],
    ['invalid e-mail', { email: 'nope' }],
  ])('rejects %s', async (_, override) => {
    const id = buildIdentity();
    await expect(id.register.execute({ ...account, ...override })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('Login', () => {
  it('logs in with correct credentials', async () => {
    const id = buildIdentity();
    const { tenant } = await id.register.execute(account);
    const result = await id.login.execute({ email: 'ana@email.com', password: 'segredo123' });
    expect(result.tenant.id).toBe(tenant.id);
    expect(result.session.accessToken).toContain(tenant.id);
  });

  it.each([
    ['wrong password', { email: 'ana@email.com', password: 'errada123' }],
    ['unknown e-mail', { email: 'x@y.com', password: 'segredo123' }],
    ['malformed e-mail', { email: 'not-an-email', password: 'segredo123' }],
  ])('fails generically on %s', async (_, creds) => {
    const id = buildIdentity();
    await id.register.execute(account);
    await expect(id.login.execute(creds)).rejects.toBeInstanceOf(InvalidCredentials);
  });
});

describe('RefreshSession', () => {
  it('rotates the refresh token', async () => {
    const id = buildIdentity();
    const { session } = await id.register.execute(account);
    const next = await id.refresh.execute({ refreshToken: session.refreshToken });

    expect(next.refreshToken).not.toBe(session.refreshToken);
    expect(next.identity).toEqual(session.identity);
    // old token no longer works
    await expect(id.refresh.execute({ refreshToken: session.refreshToken })).rejects.toBeInstanceOf(InvalidRefreshToken);
  });

  it('revokes the whole family when a rotated token is reused', async () => {
    const id = buildIdentity();
    const { session } = await id.register.execute(account);
    const next = await id.refresh.execute({ refreshToken: session.refreshToken });

    await expect(id.refresh.execute({ refreshToken: session.refreshToken })).rejects.toBeInstanceOf(InvalidRefreshToken);
    await expect(id.refresh.execute({ refreshToken: next.refreshToken })).rejects.toBeInstanceOf(InvalidRefreshToken);
  });

  it('rejects expired, unknown and missing tokens', async () => {
    const id = buildIdentity();
    const { session } = await id.register.execute(account);
    await expect(id.refresh.execute({ refreshToken: undefined })).rejects.toBeInstanceOf(InvalidRefreshToken);
    await expect(id.refresh.execute({ refreshToken: 'nope' })).rejects.toBeInstanceOf(InvalidRefreshToken);
    id.clock.advance(31 * 24 * 60 * 60 * 1000);
    await expect(id.refresh.execute({ refreshToken: session.refreshToken })).rejects.toBeInstanceOf(InvalidRefreshToken);
  });
});

describe('Logout', () => {
  it('revokes the session family and is idempotent', async () => {
    const id = buildIdentity();
    const { session } = await id.register.execute(account);
    await id.logout.execute({ refreshToken: session.refreshToken });
    await id.logout.execute({ refreshToken: session.refreshToken });
    await id.logout.execute({ refreshToken: undefined });
    await expect(id.refresh.execute({ refreshToken: session.refreshToken })).rejects.toBeInstanceOf(InvalidRefreshToken);
  });
});

describe('GetCurrentUser', () => {
  it('returns the authenticated user and tenant', async () => {
    const id = buildIdentity();
    const { session, user } = await id.register.execute(account);
    id.ctx.set(session.identity);
    const me = await id.me.execute();
    expect(me.user.id).toBe(user.id);
    expect(me.role).toBe('OWNER');
  });
});
