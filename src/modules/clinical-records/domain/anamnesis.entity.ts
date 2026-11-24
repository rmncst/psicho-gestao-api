import { AggregateRoot } from '../../../shared/domain/aggregate-root';
import { newId, type UniqueId } from '../../../shared/domain/unique-id';
import { clinicalText } from './clinical-text';

export interface AnamnesisProps {
  id: UniqueId;
  tenantId: UniqueId;
  patientId: UniqueId;
  content: string;
  updatedById: UniqueId;
  createdAt: Date;
  updatedAt: Date;
}

/** RF13 — ficha inicial, one per patient. Kept up to date over time; every change is audited. */
export class Anamnesis extends AggregateRoot<UniqueId> {
  private constructor(private readonly props: AnamnesisProps) {
    super(props.id);
  }

  static create(input: { tenantId: UniqueId; patientId: UniqueId; authorId: UniqueId; content: string }, now: Date): Anamnesis {
    return new Anamnesis({
      id: newId(),
      tenantId: input.tenantId,
      patientId: input.patientId,
      content: clinicalText(input.content, { allowEmpty: false }),
      updatedById: input.authorId,
      createdAt: now,
      updatedAt: now,
    });
  }

  static restore(props: AnamnesisProps): Anamnesis {
    return new Anamnesis(props);
  }

  rewrite(content: string, authorId: UniqueId, now: Date): void {
    this.props.content = clinicalText(content, { allowEmpty: false });
    this.props.updatedById = authorId;
    this.props.updatedAt = now;
  }

  get tenantId(): UniqueId { return this.props.tenantId; }
  get patientId(): UniqueId { return this.props.patientId; }
  get content(): string { return this.props.content; }
  get updatedById(): UniqueId { return this.props.updatedById; }
  get createdAt(): Date { return this.props.createdAt; }
  get updatedAt(): Date { return this.props.updatedAt; }
}
