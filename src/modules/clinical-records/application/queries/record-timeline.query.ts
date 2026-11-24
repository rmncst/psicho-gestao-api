import type { UniqueId } from '../../../../shared/domain/unique-id';
import type { NoteTemplate, SessionNoteStatus } from '../../domain/session-note.entity';

/**
 * RF13 — chronological history. Metadata only: list payloads never carry clinical content
 * (CONTEXT §14.2); the client fetches one note at a time (each read is audited).
 */
export interface TimelineEntry {
  appointmentId: UniqueId;
  startsAt: Date;
  modality: 'IN_PERSON' | 'ONLINE';
  status: 'COMPLETED' | 'NO_SHOW' | 'CANCELED';
  cancelReason: 'PATIENT' | 'PROFESSIONAL' | 'NO_CONFIRMATION' | null;
  cancelNoticeHours: number | null;
  /** "Sessão N" — ordinal among the patient's completed sessions; null otherwise. */
  sessionNumber: number | null;
  note: { id: UniqueId; status: SessionNoteStatus; template: NoteTemplate; signedAt: Date | null; addendaCount: number } | null;
}

export interface RecordTimelineQuery {
  /** Completed, no-show and patient-canceled sessions, newest first, started before `before`. */
  list(tenantId: UniqueId, patientId: UniqueId, opts: { before?: Date; limit: number }): Promise<TimelineEntry[]>;
  /** Number of completed sessions and the first one (for "34 sessões desde mar/2025"). */
  stats(tenantId: UniqueId, patientId: UniqueId): Promise<{ completedSessions: number; firstSessionAt: Date | null; hasAnamnesis: boolean }>;
}
export const RECORD_TIMELINE_QUERY = Symbol('RecordTimelineQuery');
