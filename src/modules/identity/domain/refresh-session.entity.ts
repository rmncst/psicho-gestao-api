import { Entity } from '../../../shared/domain/entity';
import { newId, type UniqueId } from '../../../shared/domain/unique-id';

export interface RefreshSessionProps {
  id: UniqueId;
  tenantId: UniqueId;
  userId: UniqueId;
  familyId: UniqueId;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

/**
 * One rotating refresh token. Each login starts a family; each refresh revokes the
 * current token and issues a new one in the same family. Presenting an already
 * revoked token means it leaked → the whole family is revoked.
 */
export class RefreshSession extends Entity<UniqueId> {
  private constructor(private readonly props: RefreshSessionProps) {
    super(props.id);
  }

  static start(input: { tenantId: UniqueId; userId: UniqueId; tokenHash: string; expiresAt: Date }): RefreshSession {
    return new RefreshSession({ ...input, id: newId(), familyId: newId(), revokedAt: null });
  }

  static restore(props: RefreshSessionProps): RefreshSession {
    return new RefreshSession(props);
  }

  /** Revokes this token and returns its successor in the same family. */
  rotate(input: { tokenHash: string; expiresAt: Date }, now: Date): RefreshSession {
    this.revoke(now);
    return new RefreshSession({
      id: newId(),
      tenantId: this.props.tenantId,
      userId: this.props.userId,
      familyId: this.props.familyId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
    });
  }

  revoke(now: Date): void {
    this.props.revokedAt ??= now;
  }

  isExpired(now: Date): boolean {
    return this.props.expiresAt.getTime() <= now.getTime();
  }

  get isRevoked(): boolean { return this.props.revokedAt !== null; }
  get tenantId(): UniqueId { return this.props.tenantId; }
  get userId(): UniqueId { return this.props.userId; }
  get familyId(): UniqueId { return this.props.familyId; }
  get tokenHash(): string { return this.props.tokenHash; }
  get expiresAt(): Date { return this.props.expiresAt; }
  get revokedAt(): Date | null { return this.props.revokedAt; }
}
