import { AggregateRoot } from '../../../shared/domain/aggregate-root';
import { ValidationError } from '../../../shared/domain/domain-error';
import { newId, type UniqueId } from '../../../shared/domain/unique-id';
import { clinicalText } from './clinical-text';
import { SessionNoteNotSigned, SessionNoteSigned } from './errors/clinical.errors';

export const NOTE_TEMPLATES = ['FREE', 'SOAP_LIKE', 'FIRST_SESSION'] as const;
export type NoteTemplate = (typeof NOTE_TEMPLATES)[number];
export type SessionNoteStatus = 'DRAFT' | 'SIGNED';

export interface Addendum {
  id: UniqueId;
  authorId: UniqueId;
  content: string;
  createdAt: Date;
}

export interface SessionNoteProps {
  id: UniqueId;
  tenantId: UniqueId;
  appointmentId: UniqueId;
  patientId: UniqueId;
  authorId: UniqueId;
  status: SessionNoteStatus;
  /** RF12 "tipo": free text, complaint/intervention/plan, first session. */
  template: NoteTemplate;
  content: string;
  signedAt: Date | null;
  addenda: Addendum[];
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Evolução (RF12/RF14). Drafts are editable; signing makes the note immutable forever.
 * Corrections after signing are append-only addenda (audited by the use case).
 * Content is plaintext here; persistence encrypts it (CONTEXT §14.2).
 */
export class SessionNote extends AggregateRoot<UniqueId> {
  private readonly newAddenda: Addendum[] = [];

  private constructor(private readonly props: SessionNoteProps) {
    super(props.id);
  }

  static draft(
    input: { tenantId: UniqueId; appointmentId: UniqueId; patientId: UniqueId; authorId: UniqueId; template?: NoteTemplate; content: string },
    now: Date,
  ): SessionNote {
    return new SessionNote({
      id: newId(),
      tenantId: input.tenantId,
      appointmentId: input.appointmentId,
      patientId: input.patientId,
      authorId: input.authorId,
      status: 'DRAFT',
      template: validTemplate(input.template ?? 'FREE'),
      content: clinicalText(input.content, { allowEmpty: true }),
      signedAt: null,
      addenda: [],
      createdAt: now,
      updatedAt: now,
    });
  }

  static restore(props: SessionNoteProps): SessionNote {
    return new SessionNote(props);
  }

  /** Autosave of the draft. */
  edit(patch: { content?: string; template?: NoteTemplate }, now: Date): void {
    if (this.props.status === 'SIGNED') throw new SessionNoteSigned();
    const content = patch.content !== undefined ? clinicalText(patch.content, { allowEmpty: true }) : this.props.content;
    const template = patch.template !== undefined ? validTemplate(patch.template) : this.props.template;
    this.props.content = content;
    this.props.template = template;
    this.props.updatedAt = now;
  }

  /** "Assinar e salvar": from now on the note can never change. */
  sign(now: Date): void {
    if (this.props.status === 'SIGNED') throw new SessionNoteSigned();
    clinicalText(this.props.content, { allowEmpty: false });
    this.props.status = 'SIGNED';
    this.props.signedAt = now;
    this.props.updatedAt = now;
    this.addEvent({
      type: 'SessionNoteSigned',
      occurredAt: now,
      tenantId: this.props.tenantId,
      payload: { sessionNoteId: this.id, appointmentId: this.props.appointmentId, patientId: this.props.patientId },
    });
  }

  addAddendum(input: { authorId: UniqueId; content: string }, now: Date): Addendum {
    if (this.props.status !== 'SIGNED') throw new SessionNoteNotSigned();
    const addendum: Addendum = { id: newId(), authorId: input.authorId, content: clinicalText(input.content, { allowEmpty: false }), createdAt: now };
    this.props.addenda.push(addendum);
    this.newAddenda.push(addendum);
    this.addEvent({
      type: 'SessionNoteAddendumAdded',
      occurredAt: now,
      tenantId: this.props.tenantId,
      payload: { sessionNoteId: this.id, addendumId: addendum.id, patientId: this.props.patientId },
    });
    return addendum;
  }

  /** Addenda created since load; the repository appends exactly these. */
  pullNewAddenda(): Addendum[] {
    return this.newAddenda.splice(0);
  }

  get tenantId(): UniqueId { return this.props.tenantId; }
  get appointmentId(): UniqueId { return this.props.appointmentId; }
  get patientId(): UniqueId { return this.props.patientId; }
  get authorId(): UniqueId { return this.props.authorId; }
  get status(): SessionNoteStatus { return this.props.status; }
  get isSigned(): boolean { return this.props.status === 'SIGNED'; }
  get template(): NoteTemplate { return this.props.template; }
  get content(): string { return this.props.content; }
  get signedAt(): Date | null { return this.props.signedAt; }
  get addenda(): readonly Addendum[] { return this.props.addenda; }
  get createdAt(): Date { return this.props.createdAt; }
  get updatedAt(): Date { return this.props.updatedAt; }
}

function validTemplate(t: string): NoteTemplate {
  if (!(NOTE_TEMPLATES as readonly string[]).includes(t)) throw new ValidationError('INVALID_NOTE_TEMPLATE', 'Modelo de anotação inválido.');
  return t as NoteTemplate;
}
