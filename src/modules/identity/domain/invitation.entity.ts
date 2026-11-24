import { AggregateRoot } from '../../../shared/domain/aggregate-root';
import { DomainError } from '../../../shared/domain/domain-error';
import { newId, type UniqueId } from '../../../shared/domain/unique-id';
import type { Email } from '../../../shared/domain/value-objects/email.vo';

export class InvalidInvitation extends DomainError {
  readonly kind = 'VALIDATION';
  readonly code = 'INVALID_INVITATION';
  constructor() {
    super('Este convite é inválido, expirou ou já foi usado. Peça um novo convite.');
  }
}

export interface InvitationProps {
  id: UniqueId;
  tenantId: UniqueId;
  email: Email;
  name: string | null;
  role: 'ASSISTANT';
  tokenHash: string;
  invitedById: UniqueId;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

/** RF22 — invitation of a secretary/assistant (restricted profile: agenda + financeiro, never prontuário). */
export class Invitation extends AggregateRoot<UniqueId> {
  private constructor(private readonly props: InvitationProps) {
    super(props.id);
  }

  static create(input: Omit<InvitationProps, 'id' | 'acceptedAt' | 'revokedAt' | 'createdAt' | 'role'>, now: Date): Invitation {
    return new Invitation({ ...input, id: newId(), role: 'ASSISTANT', acceptedAt: null, revokedAt: null, createdAt: now });
  }

  static restore(props: InvitationProps): Invitation {
    return new Invitation(props);
  }

  isPending(now: Date): boolean {
    return !this.props.acceptedAt && !this.props.revokedAt && now.getTime() < this.props.expiresAt.getTime();
  }

  accept(now: Date): void {
    if (!this.isPending(now)) throw new InvalidInvitation();
    this.props.acceptedAt = now;
  }

  revoke(now: Date): void {
    if (!this.props.acceptedAt && !this.props.revokedAt) this.props.revokedAt = now;
  }

  get tenantId(): UniqueId { return this.props.tenantId; }
  get email(): Email { return this.props.email; }
  get name(): string | null { return this.props.name; }
  get role(): 'ASSISTANT' { return this.props.role; }
  get tokenHash(): string { return this.props.tokenHash; }
  get invitedById(): UniqueId { return this.props.invitedById; }
  get expiresAt(): Date { return this.props.expiresAt; }
  get acceptedAt(): Date | null { return this.props.acceptedAt; }
  get revokedAt(): Date | null { return this.props.revokedAt; }
  get createdAt(): Date { return this.props.createdAt; }
}
