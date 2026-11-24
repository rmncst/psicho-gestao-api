import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/shared/domain/domain-error';
import { InvalidCredentials, InvalidPasswordResetToken, InvalidRefreshToken } from '../../src/modules/identity/domain/errors/identity.errors';
import { buildIdentity } from './fakes';

const account = { name: 'Ana Souza', email: 'ana@email.com', password: 'segredo123' };

describe('RequestPasswordReset', () => {
  it('sends a reset link to an existing account', async () => {
    const id = buildIdentity();
    await id.register.execute(account);
    await id.forgotPassword.execute({ email: ' ANA@email.com ' });

    expect(id.notifier.sent).toHaveLength(1);
    expect(id.notifier.last).toMatchObject({ to: 'ana@email.com', name: 'Ana Souza' });
    expect(id.notifier.last!.expiresAt.getTime() - id.clock.now().getTime()).toBe(60 * 60 * 1000);
  });

  it.each([['unknown e-mail', 'x@y.com'], ['malformed e-mail', 'nope']])('silently does nothing for %s', async (_, email) => {
    const id = buildIdentity();
    await id.register.execute(account);
    await expect(id.forgotPassword.execute({ email })).resolves.toBeUndefined();
    expect(id.notifier.sent).toHaveLength(0);
  });
});

describe('ResetPassword', () => {
  async function withResetLink() {
    const id = buildIdentity();
    const { session } = await id.register.execute(account);
    await id.forgotPassword.execute({ email: account.email });
    return { id, session, token: id.notifier.last!.token };
  }

  it('changes the password and revokes every session', async () => {
    const { id, session, token } = await withResetLink();
    await id.resetPassword.execute({ token, password: 'novaSenha456' });

    await expect(id.login.execute({ email: account.email, password: account.password })).rejects.toBeInstanceOf(InvalidCredentials);
    await expect(id.login.execute({ email: account.email, password: 'novaSenha456' })).resolves.toBeDefined();
    await expect(id.refresh.execute({ refreshToken: session.refreshToken })).rejects.toBeInstanceOf(InvalidRefreshToken);
  });

  it('is single-use', async () => {
    const { id, token } = await withResetLink();
    await id.resetPassword.execute({ token, password: 'novaSenha456' });
    await expect(id.resetPassword.execute({ token, password: 'outraSenha789' })).rejects.toBeInstanceOf(InvalidPasswordResetToken);
  });

  it('rejects expired and unknown tokens', async () => {
    const { id, token } = await withResetLink();
    await expect(id.resetPassword.execute({ token: 'nope', password: 'novaSenha456' })).rejects.toBeInstanceOf(InvalidPasswordResetToken);
    id.clock.advance(61 * 60 * 1000);
    await expect(id.resetPassword.execute({ token, password: 'novaSenha456' })).rejects.toBeInstanceOf(InvalidPasswordResetToken);
  });

  it('invalidates older links when a new one is requested', async () => {
    const { id, token: first } = await withResetLink();
    await id.forgotPassword.execute({ email: account.email });
    const second = id.notifier.last!.token;

    await expect(id.resetPassword.execute({ token: first, password: 'novaSenha456' })).rejects.toBeInstanceOf(InvalidPasswordResetToken);
    await expect(id.resetPassword.execute({ token: second, password: 'novaSenha456' })).resolves.toBeUndefined();
  });

  it('enforces the password policy without consuming the token', async () => {
    const { id, token } = await withResetLink();
    await expect(id.resetPassword.execute({ token, password: 'abcdefgh' })).rejects.toBeInstanceOf(ValidationError);
    await expect(id.resetPassword.execute({ token, password: 'novaSenha456' })).resolves.toBeUndefined();
  });
});
