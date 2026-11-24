import { Inject, Injectable } from '@nestjs/common';
import { AUDIT_TRAIL, type AuditTrail } from '../../../../shared/application/ports/audit-trail.port';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../../shared/application/ports/unit-of-work.port';
import { DomainError, ForbiddenError } from '../../../../shared/domain/domain-error';
import { Email } from '../../../../shared/domain/value-objects/email.vo';
import { InvalidCredentials, TenantNotFound } from '../../domain/errors/identity.errors';
import { Invitation, InvalidInvitation } from '../../domain/invitation.entity';
import {
  INVITATION_REPOSITORY,
  REFRESH_SESSION_REPOSITORY,
  TEAM_QUERY,
  TENANT_REPOSITORY,
  USER_REPOSITORY,
  type InvitationRepository,
  type RefreshSessionRepository,
  type TeamMember,
  type TeamQuery,
  type TenantRepository,
  type UserRepository,
} from '../../domain/repositories';
import { AlreadyMember, type Tenant } from '../../domain/tenant.entity';
import { User } from '../../domain/user.entity';
import { PlainPassword } from '../../domain/value-objects/password.vo';
import {
  INVITATION_NOTIFIER,
  INVITATION_TOKEN_GENERATOR,
  type InvitationNotifier,
  type InvitationTokenGenerator,
} from '../ports/invitation-notifier.port';
import { PASSWORD_HASHER, type PasswordHasher } from '../ports/password-hasher.port';
import { SessionIssuer, type AuthSession } from '../session-issuer';

function requireOwner(ctx: TenantContext) {
  const identity = ctx.require();
  if (identity.role !== 'OWNER') throw new ForbiddenError('OWNER_ONLY', 'Apenas o responsável pelo consultório gerencia a equipe.');
  return identity;
}

export class InvitationNotFound extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'INVITATION_NOT_FOUND';
  constructor() {
    super('Convite não encontrado.');
  }
}

/** RF22 — POST /team/invitations. A new invite to the same e-mail replaces the pending one. */
@Injectable()
export class InviteAssistantUseCase {
  constructor(
    @Inject(INVITATION_REPOSITORY) private readonly invitations: InvitationRepository,
    @Inject(TENANT_REPOSITORY) private readonly tenants: TenantRepository,
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(INVITATION_TOKEN_GENERATOR) private readonly tokens: InvitationTokenGenerator,
    @Inject(INVITATION_NOTIFIER) private readonly notifier: InvitationNotifier,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(AUDIT_TRAIL) private readonly audit: AuditTrail,
  ) {}

  async execute(cmd: { email: string; name?: string | null }): Promise<Invitation> {
    const { tenantId, userId } = requireOwner(this.ctx);
    const now = this.clock.now();
    const email = Email.create(cmd.email);
    const tenant = await this.tenants.findById(tenantId);
    if (!tenant) throw new TenantNotFound();
    const existing = await this.users.findByEmail(email);
    if (existing && tenant.hasMember(existing.id)) throw new AlreadyMember();

    const token = this.tokens.generate();
    const invitation = Invitation.create(
      { tenantId, email, name: cmd.name?.trim() || null, tokenHash: this.tokens.hash(token), invitedById: userId, expiresAt: new Date(now.getTime() + this.tokens.ttlMs) },
      now,
    );
    const pending = (await this.invitations.findPending(tenantId, now)).filter((i) => i.email.equals(email));
    await this.uow.run(async () => {
      for (const old of pending) {
        old.revoke(now);
        await this.invitations.save(old);
      }
      await this.invitations.save(invitation);
      await this.audit.record({ tenantId, actorId: userId, action: 'TEAM_INVITATION_CREATED', entity: 'invitation', entityId: invitation.id });
    });
    const inviter = await this.users.findById(userId);
    await this.notifier.send({
      to: email.value, inviteeName: invitation.name, practiceName: tenant.name, inviterName: inviter?.name ?? tenant.name, token, expiresAt: invitation.expiresAt,
    });
    return invitation;
  }
}

@Injectable()
export class ListTeamUseCase {
  constructor(
    @Inject(TEAM_QUERY) private readonly team: TeamQuery,
    @Inject(INVITATION_REPOSITORY) private readonly invitations: InvitationRepository,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(): Promise<{ members: TeamMember[]; invitations: Invitation[] }> {
    const { tenantId } = requireOwner(this.ctx);
    const [members, invitations] = await Promise.all([this.team.members(tenantId), this.invitations.findPending(tenantId, this.clock.now())]);
    return { members, invitations };
  }
}

@Injectable()
export class RevokeInvitationUseCase {
  constructor(
    @Inject(INVITATION_REPOSITORY) private readonly invitations: InvitationRepository,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(cmd: { id: string }): Promise<void> {
    const { tenantId } = requireOwner(this.ctx);
    const invitation = await this.invitations.findById(tenantId, cmd.id);
    if (!invitation) throw new InvitationNotFound();
    invitation.revoke(this.clock.now());
    await this.invitations.save(invitation);
  }
}

/** DELETE /team/members/:userId — the assistant loses access; their sessions in this workspace are revoked. */
@Injectable()
export class RemoveMemberUseCase {
  constructor(
    @Inject(TENANT_REPOSITORY) private readonly tenants: TenantRepository,
    @Inject(REFRESH_SESSION_REPOSITORY) private readonly sessions: RefreshSessionRepository,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(AUDIT_TRAIL) private readonly audit: AuditTrail,
  ) {}

  async execute(cmd: { userId: string }): Promise<void> {
    const { tenantId, userId } = requireOwner(this.ctx);
    const now = this.clock.now();
    const tenant = await this.tenants.findById(tenantId);
    if (!tenant) throw new TenantNotFound();
    tenant.removeMember(cmd.userId, now);
    await this.uow.run(async () => {
      await this.tenants.save(tenant);
      await this.sessions.revokeAllOfUserInTenant(cmd.userId, tenantId, now);
      await this.audit.record({ tenantId, actorId: userId, action: 'TEAM_MEMBER_REMOVED', entity: 'user', entityId: cmd.userId });
    });
  }
}

/** Public — what the invitation page shows before accepting. */
@Injectable()
export class GetInvitationUseCase {
  constructor(
    @Inject(INVITATION_REPOSITORY) private readonly invitations: InvitationRepository,
    @Inject(TENANT_REPOSITORY) private readonly tenants: TenantRepository,
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(INVITATION_TOKEN_GENERATOR) private readonly tokens: InvitationTokenGenerator,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(cmd: { token: string }): Promise<{ invitation: Invitation; practiceName: string; hasAccount: boolean }> {
    const invitation = await this.invitations.findByTokenHash(this.tokens.hash(cmd.token));
    if (!invitation || !invitation.isPending(this.clock.now())) throw new InvalidInvitation();
    const tenant = await this.tenants.findById(invitation.tenantId);
    if (!tenant) throw new InvalidInvitation();
    return { invitation, practiceName: tenant.name, hasAccount: await this.users.existsByEmail(invitation.email) };
  }
}

/**
 * Public — POST /auth/invitations/accept. New e-mail → creates the user (name + password).
 * Existing account → the password proves ownership. Then joins the workspace as ASSISTANT.
 */
@Injectable()
export class AcceptInvitationUseCase {
  constructor(
    @Inject(INVITATION_REPOSITORY) private readonly invitations: InvitationRepository,
    @Inject(TENANT_REPOSITORY) private readonly tenants: TenantRepository,
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(INVITATION_TOKEN_GENERATOR) private readonly tokens: InvitationTokenGenerator,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(AUDIT_TRAIL) private readonly audit: AuditTrail,
    private readonly sessions: SessionIssuer,
  ) {}

  async execute(cmd: { token: string; password: string; name?: string }): Promise<{ session: AuthSession; user: User; tenant: Tenant }> {
    const now = this.clock.now();
    const invitation = await this.invitations.findByTokenHash(this.tokens.hash(cmd.token));
    if (!invitation || !invitation.isPending(now)) throw new InvalidInvitation();
    const tenant = await this.tenants.findById(invitation.tenantId);
    if (!tenant) throw new InvalidInvitation();

    let user = await this.users.findByEmail(invitation.email);
    if (user) {
      if (!(await this.hasher.verify(user.passwordHash, cmd.password))) throw new InvalidCredentials();
    } else {
      const password = PlainPassword.create(cmd.password);
      const name = cmd.name?.trim() || invitation.name;
      if (!name || name.length < 2) throw new InvalidInvitationName();
      user = User.register({ email: invitation.email, passwordHash: await this.hasher.hash(password.value), name, crp: null, phone: null }, now);
    }
    invitation.accept(now);
    tenant.addMember(user.id, invitation.role, now);

    const member = user;
    return this.uow.run(async () => {
      await this.users.save(member);
      await this.tenants.save(tenant);
      await this.invitations.save(invitation);
      await this.audit.record({ tenantId: tenant.id, actorId: member.id, action: 'TEAM_INVITATION_ACCEPTED', entity: 'invitation', entityId: invitation.id });
      const session = await this.sessions.start({ userId: member.id, tenantId: tenant.id, role: invitation.role }, now);
      return { session, user: member, tenant };
    });
  }
}

export class InvalidInvitationName extends DomainError {
  readonly kind = 'VALIDATION';
  readonly code = 'INVALID_NAME';
  constructor() {
    super('Informe seu nome.');
  }
}
