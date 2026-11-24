import { describe, expect, it } from 'vitest';
import type { RecordAppointment, RecordsDirectory } from '../../src/modules/clinical-records/application/ports/records-directory.port';
import { GetAnamnesisUseCase, SaveAnamnesisUseCase } from '../../src/modules/clinical-records/application/use-cases/anamnesis.use-cases';
import {
  AddNoteAddendumUseCase,
  GetSessionNoteUseCase,
  SaveSessionNoteDraftUseCase,
  SessionNotes,
  SignSessionNoteUseCase,
} from '../../src/modules/clinical-records/application/use-cases/session-note.use-cases';
import { Anamnesis, type AnamnesisProps } from '../../src/modules/clinical-records/domain/anamnesis.entity';
import type { AnamnesisRepository, SessionNoteRepository } from '../../src/modules/clinical-records/domain/clinical.repository';
import {
  AnamnesisNotFound,
  AppointmentNotCompleted,
  ClinicalAccessDenied,
  SessionNoteNotSigned,
  SessionNoteSigned,
} from '../../src/modules/clinical-records/domain/errors/clinical.errors';
import { SessionNote, type SessionNoteProps } from '../../src/modules/clinical-records/domain/session-note.entity';
import { ClinicalCipher } from '../../src/modules/clinical-records/infrastructure/crypto/clinical-cipher';
import { KeyWrapper } from '../../src/modules/clinical-records/infrastructure/crypto/key-wrapper';
import type { RequestIdentity, TenantContext } from '../../src/shared/application/ports/tenant-context.port';
import { ValidationError } from '../../src/shared/domain/domain-error';
import { FakeClock, RecordingAudit, passthroughUow } from '../identity/fakes';
import { RecordingEventBus } from '../scheduling/fakes';

/** Snapshot storage: a signed row is never overwritten (mirrors the DB trigger). */
class InMemoryNotes implements SessionNoteRepository {
  rows = new Map<string, Omit<SessionNoteProps, never>>();
  async findByAppointment(tenantId: string, appointmentId: string) {
    const row = [...this.rows.values()].find((r) => r.tenantId === tenantId && r.appointmentId === appointmentId);
    return row ? SessionNote.restore(structuredClone(row)) : null;
  }
  async save(n: SessionNote) {
    const stored = this.rows.get(n.id);
    const added = n.pullNewAddenda();
    if (stored?.status === 'SIGNED') {
      stored.addenda.push(...structuredClone(added));
      return;
    }
    this.rows.set(n.id, {
      id: n.id, tenantId: n.tenantId, appointmentId: n.appointmentId, patientId: n.patientId, authorId: n.authorId, status: n.status,
      template: n.template, content: n.content, signedAt: n.signedAt, addenda: structuredClone([...n.addenda]), createdAt: n.createdAt, updatedAt: n.updatedAt,
    });
  }
}

class InMemoryAnamneses implements AnamnesisRepository {
  rows = new Map<string, AnamnesisProps>();
  async findByPatient(tenantId: string, patientId: string) {
    const row = [...this.rows.values()].find((r) => r.tenantId === tenantId && r.patientId === patientId);
    return row ? Anamnesis.restore(structuredClone(row)) : null;
  }
  async save(a: Anamnesis) {
    this.rows.set(a.id, { id: a.id, tenantId: a.tenantId, patientId: a.patientId, content: a.content, updatedById: a.updatedById, createdAt: a.createdAt, updatedAt: a.updatedAt });
  }
}

function build() {
  const clock = new FakeClock(new Date('2026-11-25T18:00:00Z'));
  const audit = new RecordingAudit();
  const events = new RecordingEventBus();
  const notes = new InMemoryNotes();
  const anamneses = new InMemoryAnamneses();
  const appointments = new Map<string, RecordAppointment & { tenantId: string }>();
  const add = (id: string, status: RecordAppointment['status'], tenantId = 't-1') =>
    appointments.set(id, { id, tenantId, patientId: 'p-1', status, startsAt: new Date('2026-11-25T17:00:00Z'), endsAt: new Date('2026-11-25T17:50:00Z'), modality: 'IN_PERSON' });
  add('a-done', 'COMPLETED');
  add('a-future', 'SCHEDULED');
  const directory: RecordsDirectory = {
    findAppointment: async (t, id) => { const a = appointments.get(id); return a?.tenantId === t ? a : null; },
    patientExists: async (t, id) => t === 't-1' && id === 'p-1',
  };
  let identity: RequestIdentity = { userId: 'u-owner', tenantId: 't-1', role: 'OWNER' };
  const ctx: TenantContext & { set(i: RequestIdentity): void } = { get: () => identity, require: () => identity, set: (i) => { identity = i; } };
  const helper = new SessionNotes(notes, directory, ctx, clock, passthroughUow, audit, events);
  return {
    clock, audit, events, notes, ctx,
    get: new GetSessionNoteUseCase(helper),
    draft: new SaveSessionNoteDraftUseCase(helper),
    sign: new SignSessionNoteUseCase(helper),
    addendum: new AddNoteAddendumUseCase(helper),
    getAnamnesis: new GetAnamnesisUseCase(anamneses, directory, ctx, audit),
    saveAnamnesis: new SaveAnamnesisUseCase(anamneses, directory, ctx, clock, passthroughUow, audit),
  };
}

describe('Session notes (RF12/RF14)', () => {
  it('drafts only for completed sessions; autosave updates the draft', async () => {
    const s = build();
    await expect(s.draft.execute({ appointmentId: 'a-future', content: 'x' })).rejects.toBeInstanceOf(AppointmentNotCompleted);
    const first = await s.draft.execute({ appointmentId: 'a-done', content: '<p>Chegou ansiosa</p>', template: 'SOAP_LIKE' });
    expect(first.note).toMatchObject({ status: 'DRAFT', template: 'SOAP_LIKE', patientId: 'p-1', authorId: 'u-owner' });
    s.clock.advance(2000);
    const second = await s.draft.execute({ appointmentId: 'a-done', content: '<p>Chegou ansiosa, saiu calma</p>' });
    expect(second.note.id).toBe(first.note.id);
    expect(second.note.content).toBe('<p>Chegou ansiosa, saiu calma</p>');
    expect(second.note.template).toBe('SOAP_LIKE');
    expect(s.audit.actions()).toEqual(['SESSION_NOTE_CREATED']); // autosaves are not audited one by one
  });

  it('signing makes the note immutable; corrections are audited addenda', async () => {
    const s = build();
    await s.draft.execute({ appointmentId: 'a-done', content: '' });
    await expect(s.sign.execute({ appointmentId: 'a-done' })).rejects.toBeInstanceOf(ValidationError); // empty
    await expect(s.addendum.execute({ appointmentId: 'a-done', content: 'x' })).rejects.toBeInstanceOf(SessionNoteNotSigned);

    const signed = await s.sign.execute({ appointmentId: 'a-done', content: '<p>Texto final</p>' });
    expect(signed.note).toMatchObject({ status: 'SIGNED', content: '<p>Texto final</p>' });
    expect(signed.note.signedAt).toEqual(s.clock.now());
    expect(s.events.types()).toEqual(['SessionNoteSigned']);

    await expect(s.draft.execute({ appointmentId: 'a-done', content: 'mudar' })).rejects.toBeInstanceOf(SessionNoteSigned);
    await expect(s.sign.execute({ appointmentId: 'a-done' })).rejects.toBeInstanceOf(SessionNoteSigned);

    await s.addendum.execute({ appointmentId: 'a-done', content: 'Correção: era terça.' });
    const read = await s.get.execute({ appointmentId: 'a-done' });
    expect(read.note.content).toBe('<p>Texto final</p>');
    expect(read.note.addenda.map((a) => a.content)).toEqual(['Correção: era terça.']);
    expect(s.audit.actions()).toEqual(['SESSION_NOTE_CREATED', 'SESSION_NOTE_SIGNED', 'SESSION_NOTE_ADDENDUM_ADDED', 'SESSION_NOTE_READ']);
    expect(s.audit.entries.every((e) => !JSON.stringify(e).includes('Texto'))).toBe(true);
  });

  it('assistants never read or write clinical content (CONTEXT §14.9)', async () => {
    const s = build();
    await s.draft.execute({ appointmentId: 'a-done', content: 'x' });
    s.ctx.set({ userId: 'u-sec', tenantId: 't-1', role: 'ASSISTANT' });
    for (const run of [
      () => s.get.execute({ appointmentId: 'a-done' }),
      () => s.draft.execute({ appointmentId: 'a-done', content: 'y' }),
      () => s.sign.execute({ appointmentId: 'a-done' }),
      () => s.getAnamnesis.execute({ patientId: 'p-1' }),
      () => s.saveAnamnesis.execute({ patientId: 'p-1', content: 'z' }),
    ]) {
      await expect(run()).rejects.toBeInstanceOf(ClinicalAccessDenied);
    }
  });

  it('other tenants cannot reach the note', async () => {
    const s = build();
    await s.draft.execute({ appointmentId: 'a-done', content: 'x' });
    s.ctx.set({ userId: 'u-x', tenantId: 't-2', role: 'OWNER' });
    await expect(s.get.execute({ appointmentId: 'a-done' })).rejects.toMatchObject({ code: 'APPOINTMENT_NOT_FOUND' });
  });
});

describe('Anamnesis (RF13)', () => {
  it('create, rewrite and read are audited', async () => {
    const s = build();
    await expect(s.getAnamnesis.execute({ patientId: 'p-1' })).rejects.toBeInstanceOf(AnamnesisNotFound);
    const a = await s.saveAnamnesis.execute({ patientId: 'p-1', content: 'Queixa inicial' });
    await s.saveAnamnesis.execute({ patientId: 'p-1', content: 'Queixa inicial + histórico familiar' });
    const read = await s.getAnamnesis.execute({ patientId: 'p-1' });
    expect(read.id).toBe(a.id);
    expect(read.content).toBe('Queixa inicial + histórico familiar');
    expect(s.audit.actions()).toEqual(['ANAMNESIS_CREATED', 'ANAMNESIS_UPDATED', 'ANAMNESIS_READ']);
    await expect(s.saveAnamnesis.execute({ patientId: 'other', content: 'x' })).rejects.toMatchObject({ code: 'PATIENT_NOT_FOUND' });
  });
});

describe('ClinicalCipher (RNF07)', () => {
  class XorWrapper extends KeyWrapper {
    async wrap(k: Buffer) { return Buffer.from(k.map((b) => b ^ 0x5a)); }
    async unwrap(k: Buffer) { return Buffer.from(k.map((b) => b ^ 0x5a)); }
  }
  function cipher() {
    const keys = new Map<string, { tenantId: string; wrappedKey: Uint8Array }>();
    const tenantKey = {
      findUnique: async ({ where }: { where: { tenantId: string } }) => keys.get(where.tenantId) ?? null,
      findUniqueOrThrow: async ({ where }: { where: { tenantId: string } }) => keys.get(where.tenantId)!,
      createMany: async ({ data }: { data: Array<{ tenantId: string; wrappedKey: Uint8Array }> }) => {
        for (const d of data) if (!keys.has(d.tenantId)) keys.set(d.tenantId, d);
      },
    };
    return { c: new ClinicalCipher({ client: { tenantKey } } as never, new XorWrapper()), keys };
  }

  it('round-trips, uses a random IV, one key per tenant', async () => {
    const { c, keys } = cipher();
    const a = await c.encrypt('t-1', 'Sigilo — acentuação ok', 'session_note:1');
    const b = await c.encrypt('t-1', 'Sigilo — acentuação ok', 'session_note:1');
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
    expect(Buffer.from(a).toString('utf8')).not.toContain('Sigilo');
    expect(await c.decrypt('t-1', a, 'session_note:1')).toBe('Sigilo — acentuação ok');
    await c.encrypt('t-2', 'x', 'y');
    expect(keys.size).toBe(2);
  });

  it('rejects tampering, swapped rows and other tenants', async () => {
    const { c } = cipher();
    const blob = await c.encrypt('t-1', 'conteúdo', 'session_note:1');
    const tampered = Uint8Array.from(blob);
    tampered[tampered.length - 1]! ^= 1;
    await expect(c.decrypt('t-1', tampered, 'session_note:1')).rejects.toThrow();
    await expect(c.decrypt('t-1', blob, 'session_note:2')).rejects.toThrow();
    await c.encrypt('t-2', 'x', 'y');
    await expect(c.decrypt('t-2', blob, 'session_note:1')).rejects.toThrow();
  });
});
