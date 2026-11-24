import type { RequestIdentity, TenantContext } from '../../src/shared/application/ports/tenant-context.port';
import { normalizeForSearch } from '../../src/shared/domain/text';
import { GetPatientUseCase } from '../../src/modules/patients/application/use-cases/get-patient.use-case';
import { InactivatePatientUseCase } from '../../src/modules/patients/application/use-cases/inactivate-patient.use-case';
import { ListPatientsUseCase } from '../../src/modules/patients/application/use-cases/list-patients.use-case';
import { RegisterPatientUseCase } from '../../src/modules/patients/application/use-cases/register-patient.use-case';
import { UpdatePatientUseCase } from '../../src/modules/patients/application/use-cases/update-patient.use-case';
import { Patient, type PatientProps } from '../../src/modules/patients/domain/patient.entity';
import type { PatientRepository, PatientSearchCriteria } from '../../src/modules/patients/domain/patient.repository';
import { Cpf } from '../../src/modules/patients/domain/value-objects/cpf.vo';
import { Email } from '../../src/shared/domain/value-objects/email.vo';
import { Phone } from '../../src/shared/domain/value-objects/phone.vo';
import { FakeClock } from '../identity/fakes';

type Row = Omit<PatientProps, 'cpf' | 'phone' | 'email'> & { cpf: string | null; phone: string | null; email: string | null };

/** Stores primitive snapshots (like a DB would), so mutations not followed by save() are not persisted. */
export class InMemoryPatients implements PatientRepository {
  rows = new Map<string, Row>();

  private load(row: Row | undefined) {
    if (!row) return null;
    const r = structuredClone(row);
    return Patient.restore({
      ...r,
      cpf: r.cpf ? Cpf.create(r.cpf) : null,
      phone: r.phone ? Phone.create(r.phone) : null,
      email: r.email ? Email.create(r.email) : null,
    });
  }

  async findById(tenantId: string, id: string) {
    const row = this.rows.get(id);
    return row?.tenantId === tenantId ? this.load(row) : null;
  }

  async findByCpf(tenantId: string, cpf: Cpf) {
    return this.load([...this.rows.values()].find((r) => r.tenantId === tenantId && r.cpf === cpf.value));
  }

  async search(tenantId: string, c: PatientSearchCriteria) {
    const term = c.search ? normalizeForSearch(c.search) : null;
    const key = (r: Row) => `${normalizeForSearch(r.name)}\u0000${r.id}`;
    const after = c.cursor ? Buffer.from(c.cursor, 'base64url').toString() : null;
    const all = [...this.rows.values()]
      .filter((r) => r.tenantId === tenantId)
      .filter((r) => !term || normalizeForSearch(r.name).includes(term))
      .filter((r) => !c.statuses?.length || c.statuses.includes(r.status))
      .filter((r) => !c.lastSessionFrom || (r.lastSessionAt !== null && r.lastSessionAt >= c.lastSessionFrom))
      .filter((r) => !c.lastSessionTo || (r.lastSessionAt !== null && r.lastSessionAt <= c.lastSessionTo))
      .filter((r) => !c.noSessionSince || r.lastSessionAt === null || r.lastSessionAt < c.noSessionSince)
      .sort((a, b) => key(a).localeCompare(key(b)))
      .filter((r) => !after || key(r) > after);
    const page = all.slice(0, c.limit);
    const last = page.at(-1);
    return {
      items: page.map((r) => this.load(r)!),
      nextCursor: all.length > c.limit && last ? Buffer.from(key(last)).toString('base64url') : null,
    };
  }

  async save(p: Patient) {
    this.rows.set(p.id, {
      id: p.id, tenantId: p.tenantId, name: p.name, birthDate: p.birthDate,
      cpf: p.cpf?.value ?? null, phone: p.phone?.value ?? null, email: p.email?.value ?? null,
      address: structuredClone(p.address), guardian: structuredClone(p.guardian),
      emergencyContact: structuredClone(p.emergencyContact), referralSource: p.referralSource,
      sessionPriceCents: p.sessionPriceCents, status: p.status, consentAt: p.consentAt,
      lastSessionAt: this.rows.get(p.id)?.lastSessionAt ?? p.lastSessionAt, createdAt: p.createdAt,
    });
  }

  async recordCompletedSession(tenantId: string, patientId: string, at: Date) {
    const row = this.rows.get(patientId);
    if (row?.tenantId === tenantId && (!row.lastSessionAt || row.lastSessionAt < at)) row.lastSessionAt = at;
  }

  /** Test helper: simulates Scheduling updating the last session date. */
  setLastSession(id: string, at: Date | null) {
    const row = this.rows.get(id);
    if (row) row.lastSessionAt = at;
  }
}

export function buildPatients() {
  const clock = new FakeClock();
  const patients = new InMemoryPatients();
  let identity: RequestIdentity | undefined = { userId: 'u-1', tenantId: 't-1', role: 'OWNER' };
  const ctx: TenantContext & { set(i: RequestIdentity): void } = {
    get: () => identity,
    require: () => { if (!identity) throw new Error('unauthenticated'); return identity; },
    set: (i) => { identity = i; },
  };
  return {
    clock, patients, ctx,
    register: new RegisterPatientUseCase(patients, ctx, clock),
    update: new UpdatePatientUseCase(patients, ctx, clock),
    get: new GetPatientUseCase(patients, ctx),
    list: new ListPatientsUseCase(patients, ctx),
    inactivate: new InactivatePatientUseCase(patients, ctx),
  };
}
