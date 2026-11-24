import type { UniqueId } from '../../../shared/domain/unique-id';
import type { Email } from '../../../shared/domain/value-objects/email.vo';
import type { Invitation } from './invitation.entity';
import type { PasswordResetToken } from './password-reset-token.entity';
import type { RefreshSession } from './refresh-session.entity';
import type { MembershipRole, Tenant } from './tenant.entity';
import type { User } from './user.entity';

export interface UserRepository {
  findById(id: UniqueId): Promise<User | null>;
  findByEmail(email: Email): Promise<User | null>;
  existsByEmail(email: Email): Promise<boolean>;
  save(user: User): Promise<void>;
}
export const USER_REPOSITORY = Symbol('UserRepository');

export interface TenantRepository {
  findById(id: UniqueId): Promise<Tenant | null>;
  /** Memberships of a user, oldest first. */
  findMembershipsOfUser(userId: UniqueId): Promise<Array<{ tenantId: UniqueId; role: MembershipRole }>>;
  save(tenant: Tenant): Promise<void>;
}
export const TENANT_REPOSITORY = Symbol('TenantRepository');

export interface RefreshSessionRepository {
  findByTokenHash(tokenHash: string): Promise<RefreshSession | null>;
  save(session: RefreshSession): Promise<void>;
  revokeFamily(familyId: UniqueId, at: Date): Promise<void>;
  /** Revokes every active session of the user, on every device. */
  revokeAllOfUser(userId: UniqueId, at: Date): Promise<void>;
  /** Revokes the user's sessions in one workspace (member removed from the team). */
  revokeAllOfUserInTenant(userId: UniqueId, tenantId: UniqueId, at: Date): Promise<void>;
}
export const REFRESH_SESSION_REPOSITORY = Symbol('RefreshSessionRepository');

export interface PasswordResetTokenRepository {
  findByTokenHash(tokenHash: string): Promise<PasswordResetToken | null>;
  save(token: PasswordResetToken): Promise<void>;
  /** Atomically marks the token as used. Returns false if it was already used (concurrent submit). */
  consume(id: UniqueId, at: Date): Promise<boolean>;
  /** Marks every still-unused token of the user as used, so only the newest link works. */
  invalidateAllOfUser(userId: UniqueId, at: Date): Promise<void>;
}
export const PASSWORD_RESET_TOKEN_REPOSITORY = Symbol('PasswordResetTokenRepository');

export interface InvitationRepository {
  findById(tenantId: UniqueId, id: UniqueId): Promise<Invitation | null>;
  findByTokenHash(tokenHash: string): Promise<Invitation | null>;
  /** Pending (not accepted/revoked, not expired) invitations of the tenant, newest first. */
  findPending(tenantId: UniqueId, now: Date): Promise<Invitation[]>;
  save(invitation: Invitation): Promise<void>;
}
export const INVITATION_REPOSITORY = Symbol('InvitationRepository');

export interface TeamMember {
  userId: UniqueId;
  name: string;
  email: string;
  role: MembershipRole;
  since: Date;
}

/** Read side for the team screen. */
export interface TeamQuery {
  members(tenantId: UniqueId): Promise<TeamMember[]>;
}
export const TEAM_QUERY = Symbol('TeamQuery');
