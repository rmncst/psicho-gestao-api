import type { Clock } from '../../src/shared/application/ports/clock.port';
import type { RequestIdentity, TenantContext } from '../../src/shared/application/ports/tenant-context.port';
import type { UnitOfWork } from '../../src/shared/application/ports/unit-of-work.port';
import type { Email } from '../../src/shared/domain/value-objects/email.vo';
import type { AccessTokenIssuer } from '../../src/modules/identity/application/ports/access-token-issuer.port';
import type { PasswordHasher } from '../../src/modules/identity/application/ports/password-hasher.port';
import type { PasswordResetNotification, PasswordResetNotifier } from '../../src/modules/identity/application/ports/password-reset-notifier.port';
import type { PasswordResetTokenGenerator } from '../../src/modules/identity/application/ports/password-reset-token-generator.port';
import type { RefreshTokenGenerator } from '../../src/modules/identity/application/ports/refresh-token-generator.port';
import { SessionIssuer } from '../../src/modules/identity/application/session-issuer';
import { GetCurrentUserUseCase } from '../../src/modules/identity/application/use-cases/get-current-user.use-case';
import { LoginUseCase } from '../../src/modules/identity/application/use-cases/login.use-case';
import { LogoutUseCase } from '../../src/modules/identity/application/use-cases/logout.use-case';
import { RefreshSessionUseCase } from '../../src/modules/identity/application/use-cases/refresh-session.use-case';
import { GetSettingsUseCase } from '../../src/modules/identity/application/use-cases/get-settings.use-case';
import { RegisterAccountUseCase } from '../../src/modules/identity/application/use-cases/register-account.use-case';
import { RequestPasswordResetUseCase } from '../../src/modules/identity/application/use-cases/request-password-reset.use-case';
import { ResetPasswordUseCase } from '../../src/modules/identity/application/use-cases/reset-password.use-case';
import { UpdateSettingsUseCase } from '../../src/modules/identity/application/use-cases/update-settings.use-case';
import { PasswordResetToken as PasswordResetTokenEntity, type PasswordResetToken } from '../../src/modules/identity/domain/password-reset-token.entity';
import type { RefreshSession } from '../../src/modules/identity/domain/refresh-session.entity';
import type {
  PasswordResetTokenRepository,
  RefreshSessionRepository,
  TenantRepository,
  UserRepository,
} from '../../src/modules/identity/domain/repositories';
import type { Tenant } from '../../src/modules/identity/domain/tenant.entity';
import type { Invitation } from '../../src/modules/identity/domain/invitation.entity';
import type { InvitationRepository, TeamQuery } from '../../src/modules/identity/domain/repositories';
import type { AuditEntry, AuditTrail } from '../../src/shared/application/ports/audit-trail.port';
import type {
  InvitationNotification,
  InvitationNotifier,
  InvitationTokenGenerator,
} from '../../src/modules/identity/application/ports/invitation-notifier.port';
import {
  AcceptInvitationUseCase,
  GetInvitationUseCase,
  InviteAssistantUseCase,
  ListTeamUseCase,
  RemoveMemberUseCase,
  RevokeInvitationUseCase,
} from '../../src/modules/identity/application/use-cases/team.use-cases';
import type { User } from '../../src/modules/identity/domain/user.entity';

export class FakeClock implements Clock {
  constructor(public current = new Date('2026-11-23T12:00:00Z')) {}
  now() { return new Date(this.current); }
  advance(ms: number) { this.current = new Date(this.current.getTime() + ms); }
}

export class InMemoryUsers implements UserRepository {
  rows = new Map<string, User>();
  async findById(id: string) { return this.rows.get(id) ?? null; }
  async findByEmail(email: Email) { return [...this.rows.values()].find((u) => u.email.equals(email)) ?? null; }
  async existsByEmail(email: Email) { return (await this.findByEmail(email)) !== null; }
  async save(user: User) { this.rows.set(user.id, user); }
}

export class InMemoryTenants implements TenantRepository {
  rows = new Map<string, Tenant>();
  async findById(id: string) { return this.rows.get(id) ?? null; }
  async findMembershipsOfUser(userId: string) {
    return [...this.rows.values()].flatMap((t) =>
      t.memberships.filter((m) => m.userId === userId).map((m) => ({ tenantId: t.id, role: m.role })),
    );
  }
  async save(tenant: Tenant) { this.rows.set(tenant.id, tenant); }
}

export class InMemoryRefreshSessions implements RefreshSessionRepository {
  rows = new Map<string, RefreshSession>();
  async findByTokenHash(hash: string) { return [...this.rows.values()].find((s) => s.tokenHash === hash) ?? null; }
  async save(s: RefreshSession) { this.rows.set(s.id, s); }
  async revokeFamily(familyId: string, at: Date) {
    for (const s of this.rows.values()) if (s.familyId === familyId) s.revoke(at);
  }
  async revokeAllOfUser(userId: string, at: Date) {
    for (const s of this.rows.values()) if (s.userId === userId) s.revoke(at);
  }
  async revokeAllOfUserInTenant(userId: string, tenantId: string, at: Date) {
    for (const s of this.rows.values()) if (s.userId === userId && s.tenantId === tenantId) s.revoke(at);
  }
}

export class InMemoryPasswordResetTokens implements PasswordResetTokenRepository {
  rows = new Map<string, PasswordResetToken>();
  used = new Map<string, Date>();
  async findByTokenHash(hash: string) {
    const t = [...this.rows.values()].find((r) => r.tokenHash === hash);
    if (!t) return null;
    // Mirror the DB: usedAt is persisted state, re-hydrated on read.
    const usedAt = this.used.get(t.id) ?? null;
    return PasswordResetTokenEntity.restore({
      id: t.id, userId: t.userId, tokenHash: t.tokenHash, expiresAt: t.expiresAt, createdAt: t.createdAt, usedAt,
    });
  }
  async save(t: PasswordResetToken) {
    this.rows.set(t.id, t);
    if (t.usedAt) this.used.set(t.id, t.usedAt);
  }
  async consume(id: string, at: Date) {
    if (this.used.has(id)) return false;
    this.used.set(id, at);
    return true;
  }
  async invalidateAllOfUser(userId: string, at: Date) {
    for (const t of this.rows.values()) if (t.userId === userId && !this.used.has(t.id)) this.used.set(t.id, at);
  }
}

export class CapturingResetNotifier implements PasswordResetNotifier {
  sent: PasswordResetNotification[] = [];
  async send(n: PasswordResetNotification) { this.sent.push(n); }
  get last() { return this.sent.at(-1); }
}

const fakeHasher: PasswordHasher = {
  hash: async (p) => `hashed:${p}`,
  verify: async (h, p) => h === `hashed:${p}`,
};

let seq = 0;
const fakeRefresh: RefreshTokenGenerator = {
  generate: () => `rt-${++seq}`,
  hash: (t) => `h(${t})`,
  ttlMs: 30 * 24 * 60 * 60 * 1000,
};

const fakeAccess: AccessTokenIssuer = {
  issue: async (id) => ({ token: `at:${id.userId}:${id.tenantId}`, expiresInSeconds: 900 }),
};

let resetSeq = 0;
const fakeResetTokens: PasswordResetTokenGenerator = {
  generate: () => `prt-${++resetSeq}`,
  hash: (t) => `h(${t})`,
  ttlMs: 60 * 60 * 1000,
};

export class InMemoryInvitations implements InvitationRepository {
  rows = new Map<string, Invitation>();
  async findById(tenantId: string, id: string) { const i = this.rows.get(id); return i?.tenantId === tenantId ? i : null; }
  async findByTokenHash(hash: string) { return [...this.rows.values()].find((i) => i.tokenHash === hash) ?? null; }
  async findPending(tenantId: string, now: Date) { return [...this.rows.values()].filter((i) => i.tenantId === tenantId && i.isPending(now)); }
  async save(i: Invitation) { this.rows.set(i.id, i); }
}

export class CapturingInvitationNotifier implements InvitationNotifier {
  sent: InvitationNotification[] = [];
  async send(n: InvitationNotification) { this.sent.push(n); }
  get last() { return this.sent.at(-1); }
}

let inviteSeq = 0;
const fakeInviteTokens: InvitationTokenGenerator = {
  generate: () => `inv-${++inviteSeq}-xxxxxxxxxxxxxxxx`,
  hash: (t) => `h(${t})`,
  ttlMs: 7 * 24 * 60 * 60 * 1000,
};

export class RecordingAudit implements AuditTrail {
  entries: AuditEntry[] = [];
  async record(e: AuditEntry) { this.entries.push(e); }
  actions() { return this.entries.map((e) => e.action); }
}

export const passthroughUow: UnitOfWork = { run: (work) => work() };

export function buildIdentity() {
  const clock = new FakeClock();
  const users = new InMemoryUsers();
  const tenants = new InMemoryTenants();
  const refreshSessions = new InMemoryRefreshSessions();
  const resetTokens = new InMemoryPasswordResetTokens();
  const notifier = new CapturingResetNotifier();
  const sessions = new SessionIssuer(fakeAccess, fakeRefresh, refreshSessions);
  const invitations = new InMemoryInvitations();
  const inviteNotifier = new CapturingInvitationNotifier();
  const audit = new RecordingAudit();
  const team: TeamQuery = {
    members: async (tenantId) => {
      const t = await tenants.findById(tenantId);
      return (t?.memberships ?? []).map((m) => {
        const u = users.rows.get(m.userId)!;
        return { userId: u.id, name: u.name, email: u.email.value, role: m.role, since: u.createdAt };
      });
    },
  };
  let identity: RequestIdentity | undefined;
  const ctx: TenantContext & { set(i: RequestIdentity): void } = {
    get: () => identity,
    require: () => { if (!identity) throw new Error('unauthenticated'); return identity; },
    set: (i) => { identity = i; },
  };

  return {
    clock, users, tenants, refreshSessions, resetTokens, notifier, ctx, invitations, inviteNotifier, audit,
    invite: new InviteAssistantUseCase(invitations, tenants, users, fakeInviteTokens, inviteNotifier, ctx, clock, passthroughUow, audit),
    listTeam: new ListTeamUseCase(team, invitations, ctx, clock),
    revokeInvitation: new RevokeInvitationUseCase(invitations, ctx, clock),
    removeMember: new RemoveMemberUseCase(tenants, refreshSessions, ctx, clock, passthroughUow, audit),
    getInvitation: new GetInvitationUseCase(invitations, tenants, users, fakeInviteTokens, clock),
    acceptInvitation: new AcceptInvitationUseCase(invitations, tenants, users, fakeInviteTokens, fakeHasher, clock, passthroughUow, audit, sessions),
    register: new RegisterAccountUseCase(users, tenants, fakeHasher, passthroughUow, clock, sessions),
    login: new LoginUseCase(users, tenants, fakeHasher, clock, sessions),
    refresh: new RefreshSessionUseCase(refreshSessions, tenants, passthroughUow, clock, sessions),
    logout: new LogoutUseCase(refreshSessions, clock, sessions),
    me: new GetCurrentUserUseCase(users, tenants, ctx),
    forgotPassword: new RequestPasswordResetUseCase(users, resetTokens, fakeResetTokens, notifier, passthroughUow, clock),
    resetPassword: new ResetPasswordUseCase(users, resetTokens, refreshSessions, fakeResetTokens, fakeHasher, passthroughUow, clock),
    getSettings: new GetSettingsUseCase(tenants, ctx),
    updateSettings: new UpdateSettingsUseCase(tenants, ctx, clock),
  };
}
