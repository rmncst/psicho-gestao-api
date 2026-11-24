import type { UniqueId } from '../../../shared/domain/unique-id';
import type { Anamnesis } from './anamnesis.entity';
import type { SessionNote } from './session-note.entity';

/** Tenant-scoped. Implementations encrypt content at rest; plaintext only ever lives in memory. */
export interface SessionNoteRepository {
  findByAppointment(tenantId: UniqueId, appointmentId: UniqueId): Promise<SessionNote | null>;
  /** Upserts a draft / signs it, and appends `pullNewAddenda()`. */
  save(note: SessionNote): Promise<void>;
}
export const SESSION_NOTE_REPOSITORY = Symbol('SessionNoteRepository');

export interface AnamnesisRepository {
  findByPatient(tenantId: UniqueId, patientId: UniqueId): Promise<Anamnesis | null>;
  save(anamnesis: Anamnesis): Promise<void>;
}
export const ANAMNESIS_REPOSITORY = Symbol('AnamnesisRepository');
