import { AggregateRoot } from '../../../shared/domain/aggregate-root';
import { newId, type UniqueId } from '../../../shared/domain/unique-id';
import type { Email } from '../../../shared/domain/value-objects/email.vo';
import type { Phone } from '../../../shared/domain/value-objects/phone.vo';
import type { Crp } from './value-objects/crp.vo';

export interface UserProps {
  id: UniqueId;
  email: Email;
  passwordHash: string;
  name: string;
  crp: Crp | null;
  phone: Phone | null;
  createdAt: Date;
}

export class User extends AggregateRoot<UniqueId> {
  private constructor(private readonly props: UserProps) {
    super(props.id);
  }

  static register(input: Omit<UserProps, 'id' | 'createdAt'>, now: Date): User {
    return new User({ ...input, name: input.name.trim(), id: newId(), createdAt: now });
  }

  static restore(props: UserProps): User {
    return new User(props);
  }

  changePassword(passwordHash: string): void {
    this.props.passwordHash = passwordHash;
  }

  get email(): Email { return this.props.email; }
  get passwordHash(): string { return this.props.passwordHash; }
  get name(): string { return this.props.name; }
  get crp(): Crp | null { return this.props.crp; }
  get phone(): Phone | null { return this.props.phone; }
  get createdAt(): Date { return this.props.createdAt; }
}
