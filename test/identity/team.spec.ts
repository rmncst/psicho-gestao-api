import { describe, expect, it } from 'vitest';
import { ForbiddenError } from '../../src/shared/domain/domain-error';
import { InvalidCredentials } from '../../src/modules/identity/domain/errors/identity.errors';
import { InvalidInvitation } from '../../src/modules/identity/domain/invitation.entity';
import { AlreadyMember } from '../../src/modules/identity/domain/tenant.entity';
import { buildIdentity } from './fakes';

const DAY = 86_400_000;

async function owner() {
  const id = buildIdentity();
  const { user, tenant } = await id.register.execute({ name: 'Dra. Paula Reis', email: 'paula@example.com', password: 'Senha-forte-123', tenantName: 'Consultório Paula' });
  id.ctx.set({ userId: user.id, tenantId: tenant.id, role: 'OWNER' });
  return { id, owner: user, tenant };
}

describe('Team invitations (RF22)', () => {
  it('owner invites; e-mail carries the token; a new user accepts and joins as ASSISTANT', async () => {
    const { id, tenant } = await owner();
    const inv = await id.invite.execute({ email: 'Bia@Example.com', name: 'Bia Souza' });
    expect(inv).toMatchObject({ role: 'ASSISTANT', name: 'Bia Souza' });
    expect(inv.email.value).toBe('bia@example.com');
    const mail = id.inviteNotifier.last!;
    expect(mail).toMatchObject({ to: 'bia@example.com', practiceName: 'Consultório Paula', inviterName: 'Dra. Paula Reis' });

    await expect(id.getInvitation.execute({ token: mail.token })).resolves.toMatchObject({ practiceName: 'Consultório Paula', hasAccount: false });
    const { session, user } = await id.acceptInvitation.execute({ token: mail.token, password: 'Outra-senha-456' });
    expect(user.name).toBe('Bia Souza');
    expect(session.identity).toEqual({ userId: user.id, tenantId: tenant.id, role: 'ASSISTANT' });
    expect((await id.tenants.findById(tenant.id))!.memberships.map((m) => m.role)).toEqual(['OWNER', 'ASSISTANT']);

    // single use
    await expect(id.acceptInvitation.execute({ token: mail.token, password: 'Outra-senha-456' })).rejects.toBeInstanceOf(InvalidInvitation);
    // the assistant can log in afterwards
    await expect(id.login.execute({ email: 'bia@example.com', password: 'Outra-senha-456' })).resolves.toMatchObject({ session: { identity: { role: 'ASSISTANT' } } });
    expect(id.audit.actions()).toEqual(['TEAM_INVITATION_CREATED', 'TEAM_INVITATION_ACCEPTED']);
  });

  it('an existing account must prove its password', async () => {
    const { id, owner: o, tenant } = await owner();
    const { user: existing } = await id.register.execute({ name: 'Carla', email: 'carla@example.com', password: 'Carla-senha-123' });
    id.ctx.set({ userId: o.id, tenantId: tenant.id, role: 'OWNER' });
    await id.invite.execute({ email: 'carla@example.com' });
    const token = id.inviteNotifier.last!.token;
    await expect(id.getInvitation.execute({ token })).resolves.toMatchObject({ hasAccount: true });
    await expect(id.acceptInvitation.execute({ token, password: 'wrong' })).rejects.toBeInstanceOf(InvalidCredentials);
    const r = await id.acceptInvitation.execute({ token, password: 'Carla-senha-123' });
    expect(r.user.id).toBe(existing.id);
    await expect(id.invite.execute({ email: 'carla@example.com' })).rejects.toBeInstanceOf(AlreadyMember);
  });

  it('expired, revoked and superseded invitations are rejected', async () => {
    const { id } = await owner();
    await id.invite.execute({ email: 'a@example.com' });
    const first = id.inviteNotifier.last!.token;
    await id.invite.execute({ email: 'a@example.com' }); // re-invite supersedes
    const second = id.inviteNotifier.last!.token;
    await expect(id.getInvitation.execute({ token: first })).rejects.toBeInstanceOf(InvalidInvitation);

    const pending = (await id.listTeam.execute()).invitations;
    expect(pending).toHaveLength(1);
    await id.revokeInvitation.execute({ id: pending[0]!.id });
    await expect(id.acceptInvitation.execute({ token: second, password: 'x', name: 'Ana' })).rejects.toBeInstanceOf(InvalidInvitation);

    await id.invite.execute({ email: 'b@example.com' });
    const third = id.inviteNotifier.last!.token;
    id.clock.advance(8 * DAY);
    await expect(id.getInvitation.execute({ token: third })).rejects.toBeInstanceOf(InvalidInvitation);
  });

  it('removing a member revokes their sessions in that workspace; the owner cannot be removed', async () => {
    const { id, owner: o, tenant } = await owner();
    await id.invite.execute({ email: 'bia@example.com', name: 'Bia' });
    const { user, session } = await id.acceptInvitation.execute({ token: id.inviteNotifier.last!.token, password: 'Outra-senha-456' });

    await id.removeMember.execute({ userId: user.id });
    expect((await id.tenants.findById(tenant.id))!.hasMember(user.id)).toBe(false);
    const rs = [...id.refreshSessions.rows.values()].find((s) => s.tokenHash === `h(${session.refreshToken})`)!;
    expect(rs.revokedAt).not.toBeNull();
    await expect(id.removeMember.execute({ userId: o.id })).rejects.toMatchObject({ code: 'CANNOT_REMOVE_OWNER' });
  });

  it('only the owner manages the team', async () => {
    const { id, tenant } = await owner();
    id.ctx.set({ userId: 'someone', tenantId: tenant.id, role: 'ASSISTANT' });
    await expect(id.invite.execute({ email: 'x@example.com' })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(id.listTeam.execute()).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('Receipt / reminder settings', () => {
  it('validates CPF/CNPJ and stores digits only', async () => {
    const { id } = await owner();
    const t = await id.updateSettings.execute({ taxId: '529.982.247-25', addressLine: '  Rua A,  100 — São Paulo/SP ', autoReminders: true });
    expect(t).toMatchObject({ taxId: '52998224725', addressLine: 'Rua A, 100 — São Paulo/SP', autoReminders: true });
    await expect(id.updateSettings.execute({ taxId: '11.222.333/0001-81' })).resolves.toMatchObject({ taxId: '11222333000181' });
    await expect(id.updateSettings.execute({ taxId: '123' })).rejects.toMatchObject({ code: 'INVALID_TAX_ID' });
  });
});
