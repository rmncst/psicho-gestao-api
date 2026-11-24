import { Entity } from '../../../shared/domain/entity';
import { newId, type UniqueId } from '../../../shared/domain/unique-id';

export interface PasswordResetTokenProps {
  id: UniqueId;
  userId: UniqueId;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

/** Single-use, short-lived token that authorizes setting a new password (RF02). */
export class PasswordResetToken extends Entity<UniqueId> {
  private constructor(private readonly props: PasswordResetTokenProps) {
    super(props.id);
  }

  static issue(input: { userId: UniqueId; tokenHash: string; expiresAt: Date }, now: Date): PasswordResetToken {
    return new PasswordResetToken({ ...input, id: newId(), usedAt: null, createdAt: now });
  }

  static restore(props: PasswordResetTokenProps): PasswordResetToken {
    return new PasswordResetToken(props);
  }

  isUsable(now: Date): boolean {
    return this.props.usedAt === null && this.props.expiresAt.getTime() > now.getTime();
  }

  get userId(): UniqueId { return this.props.userId; }
  get tokenHash(): string { return this.props.tokenHash; }
  get expiresAt(): Date { return this.props.expiresAt; }
  get usedAt(): Date | null { return this.props.usedAt; }
  get createdAt(): Date { return this.props.createdAt; }
}
