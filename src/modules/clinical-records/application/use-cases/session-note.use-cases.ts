import { Inject, Injectable } from '@nestjs/common';
import { AUDIT_TRAIL, type AuditTrail } from '../../../../shared/application/ports/audit-trail.port';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { EVENT_BUS, type EventBus } from '../../../../shared/application/ports/event-bus.port';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../../shared/application/ports/unit-of-work.port';
import { SESSION_NOTE_REPOSITORY, type SessionNoteRepository } from '../../domain/clinical.repository';
import { AppointmentNotCompleted, RecordAppointmentNotFound, SessionNoteNotFound } from '../../domain/errors/clinical.errors';
import { SessionNote, type Addendum, type NoteTemplate } from '../../domain/session-note.entity';
import { RECORDS_DIRECTORY, type RecordAppointment, type RecordsDirectory } from '../ports/records-directory.port';
import { clinicalActor } from './clinical-actor';

export interface SessionNoteView {
  note: SessionNote;
  appointment: RecordAppointment;
}

/** Shared plumbing of the note use cases: access check, loading, persistence with audit + events. */
@Injectable()
export class SessionNotes {
  constructor(
    @Inject(SESSION_NOTE_REPOSITORY) readonly repo: SessionNoteRepository,
    @Inject(RECORDS_DIRECTORY) private readonly directory: RecordsDirectory,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) readonly clock: Clock,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(AUDIT_TRAIL) readonly audit: AuditTrail,
    @Inject(EVENT_BUS) private readonly events: EventBus,
  ) {}

  actor() {
    return clinicalActor(this.ctx);
  }

  async appointment(tenantId: string, appointmentId: string): Promise<RecordAppointment> {
    const appt = await this.directory.findAppointment(tenantId, appointmentId);
    if (!appt) throw new RecordAppointmentNotFound();
    return appt;
  }

  async existing(tenantId: string, appointmentId: string): Promise<SessionNote> {
    const note = await this.repo.findByAppointment(tenantId, appointmentId);
    if (!note) throw new SessionNoteNotFound();
    return note;
  }

  persist(note: SessionNote, actorId: string, auditAction: string | null): Promise<void> {
    return this.uow.run(async () => {
      await this.repo.save(note);
      if (auditAction) await this.audit.record({ tenantId: note.tenantId, actorId, action: auditAction, entity: 'session_note', entityId: note.id });
      await this.events.publishAll(note.pullEvents());
    });
  }
}

/** GET /appointments/:id/note — decrypted content; every read is audited (CONTEXT §14.5). */
@Injectable()
export class GetSessionNoteUseCase {
  constructor(private readonly notes: SessionNotes) {}

  async execute(cmd: { appointmentId: string }): Promise<SessionNoteView> {
    const { tenantId, userId } = this.notes.actor();
    const appointment = await this.notes.appointment(tenantId, cmd.appointmentId);
    const note = await this.notes.existing(tenantId, cmd.appointmentId);
    await this.notes.audit.record({ tenantId, actorId: userId, action: 'SESSION_NOTE_READ', entity: 'session_note', entityId: note.id });
    return { note, appointment };
  }
}

/** PUT /appointments/:id/note — creates the draft (only for a completed session) or autosaves it. */
@Injectable()
export class SaveSessionNoteDraftUseCase {
  constructor(private readonly notes: SessionNotes) {}

  async execute(cmd: { appointmentId: string; content?: string; template?: NoteTemplate }): Promise<SessionNoteView> {
    const { tenantId, userId } = this.notes.actor();
    const now = this.notes.clock.now();
    const appointment = await this.notes.appointment(tenantId, cmd.appointmentId);
    let note = await this.notes.repo.findByAppointment(tenantId, cmd.appointmentId);
    if (note) {
      note.edit({ content: cmd.content, template: cmd.template }, now);
      await this.notes.persist(note, userId, null); // autosave runs every few seconds: not audited one by one
    } else {
      if (appointment.status !== 'COMPLETED') throw new AppointmentNotCompleted();
      note = SessionNote.draft(
        { tenantId, appointmentId: appointment.id, patientId: appointment.patientId, authorId: userId, content: cmd.content ?? '', template: cmd.template },
        now,
      );
      await this.notes.persist(note, userId, 'SESSION_NOTE_CREATED');
    }
    return { note, appointment };
  }
}

/** POST /appointments/:id/note/sign — RF14: immutable from now on. Optional last edit in the same call. */
@Injectable()
export class SignSessionNoteUseCase {
  constructor(private readonly notes: SessionNotes) {}

  async execute(cmd: { appointmentId: string; content?: string; template?: NoteTemplate }): Promise<SessionNoteView> {
    const { tenantId, userId } = this.notes.actor();
    const now = this.notes.clock.now();
    const appointment = await this.notes.appointment(tenantId, cmd.appointmentId);
    const note = await this.notes.existing(tenantId, cmd.appointmentId);
    if (cmd.content !== undefined || cmd.template !== undefined) note.edit({ content: cmd.content, template: cmd.template }, now);
    note.sign(now);
    await this.notes.persist(note, userId, 'SESSION_NOTE_SIGNED');
    return { note, appointment };
  }
}

/** POST /appointments/:id/note/addenda — RF14: correction of a signed note, audited. */
@Injectable()
export class AddNoteAddendumUseCase {
  constructor(private readonly notes: SessionNotes) {}

  async execute(cmd: { appointmentId: string; content: string }): Promise<Addendum> {
    const { tenantId, userId } = this.notes.actor();
    await this.notes.appointment(tenantId, cmd.appointmentId);
    const note = await this.notes.existing(tenantId, cmd.appointmentId);
    const addendum = note.addAddendum({ authorId: userId, content: cmd.content }, this.notes.clock.now());
    await this.notes.persist(note, userId, 'SESSION_NOTE_ADDENDUM_ADDED');
    return addendum;
  }
}
