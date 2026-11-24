import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/shared/domain/domain-error';
import { GuardianRequiredForMinor, PatientCpfAlreadyInUse, PatientNotFound } from '../../src/modules/patients/domain/errors/patient.errors';
import { Cpf } from '../../src/modules/patients/domain/value-objects/cpf.vo';
import { buildPatients } from './fakes';

const VALID_CPF = '529.982.247-25';
const OTHER_CPF = '111.444.777-35';

describe('Cpf', () => {
  it('normalizes and validates check digits', () => {
    expect(Cpf.create(VALID_CPF).value).toBe('52998224725');
    expect(Cpf.create('52998224725').formatted).toBe(VALID_CPF);
    for (const bad of ['529.982.247-26', '111.111.111-11', '123', '']) expect(() => Cpf.create(bad)).toThrow(ValidationError);
  });
});

describe('RegisterPatient', () => {
  it('creates an ACTIVE patient with normalized data', async () => {
    const p = buildPatients();
    const patient = await p.register.execute({
      name: '  Ana   Souza ',
      cpf: VALID_CPF,
      birthDate: '1990-05-10',
      phone: '(11) 99999-0000',
      email: 'Ana@Email.com',
      address: { zipCode: '01310-100', street: 'Av. Paulista', number: '1000', city: 'São Paulo', state: 'sp' },
      emergencyContact: { name: 'Carlos', relationship: 'irmão', phone: '11988887777' },
      referralSource: 'Indicação',
      sessionPriceCents: 18000,
      lgpdConsent: true,
    });

    expect(patient.status).toBe('ACTIVE');
    expect(patient.name).toBe('Ana Souza');
    expect(patient.cpf?.value).toBe('52998224725');
    expect(patient.phone?.value).toBe('+5511999990000');
    expect(patient.email?.value).toBe('ana@email.com');
    expect(patient.address).toMatchObject({ zipCode: '01310100', state: 'SP', complement: null });
    expect(patient.emergencyContact).toEqual({ name: 'Carlos', relationship: 'irmão', phone: '+5511988887777' });
    expect(patient.consentAt).toEqual(p.clock.now());
    expect(patient.tenantId).toBe('t-1');
  });

  it('requires a legal guardian for minors', async () => {
    const p = buildPatients();
    await expect(p.register.execute({ name: 'Pedro', birthDate: '2015-01-01' })).rejects.toBeInstanceOf(GuardianRequiredForMinor);
    const minor = await p.register.execute({ name: 'Pedro', birthDate: '2015-01-01', guardian: { name: 'Maria', relationship: 'mãe' } });
    expect(minor.guardian?.name).toBe('Maria');
    expect(minor.ageAt(p.clock.now())).toBe(11);
  });

  it('rejects a CPF already used in the same tenant, but allows it in another tenant', async () => {
    const p = buildPatients();
    await p.register.execute({ name: 'Ana', cpf: VALID_CPF });
    await expect(p.register.execute({ name: 'Bia', cpf: '52998224725' })).rejects.toBeInstanceOf(PatientCpfAlreadyInUse);
    p.ctx.set({ userId: 'u-2', tenantId: 't-2', role: 'OWNER' });
    await expect(p.register.execute({ name: 'Bia', cpf: VALID_CPF })).resolves.toBeDefined();
  });

  it.each([
    ['short name', { name: 'A' }],
    ['invalid CPF', { cpf: '123.456.789-00' }],
    ['future birth date', { birthDate: '2030-01-01' }],
    ['impossible birth date', { birthDate: '1990-02-30' }],
    ['invalid phone', { phone: '123' }],
    ['invalid e-mail', { email: 'nope' }],
    ['invalid CEP', { address: { zipCode: '123' } }],
    ['invalid UF', { address: { state: 'XX' } }],
    ['negative price', { sessionPriceCents: -100 }],
    ['emergency contact without phone', { emergencyContact: { name: 'Carlos' } }],
  ])('rejects %s', async (_, override) => {
    const p = buildPatients();
    await expect(p.register.execute({ name: 'Ana Souza', ...override })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('Update / Get / Inactivate', () => {
  it('updates only the given fields; null clears', async () => {
    const p = buildPatients();
    const created = await p.register.execute({ name: 'Ana', phone: '11999990000', email: 'ana@email.com', sessionPriceCents: 15000 });
    const updated = await p.update.execute({ id: created.id, patch: { phone: null, sessionPriceCents: 20000, status: 'DISCHARGED' } });

    expect(updated.phone).toBeNull();
    expect(updated.email?.value).toBe('ana@email.com');
    expect(updated.sessionPriceCents).toBe(20000);
    expect(updated.status).toBe('DISCHARGED');
    expect((await p.get.execute({ id: created.id })).status).toBe('DISCHARGED');
  });

  it('is all-or-nothing and keeps the minor ⇒ guardian invariant', async () => {
    const p = buildPatients();
    const minor = await p.register.execute({ name: 'Pedro', birthDate: '2015-01-01', guardian: { name: 'Maria' } });
    await expect(p.update.execute({ id: minor.id, patch: { guardian: null } })).rejects.toBeInstanceOf(GuardianRequiredForMinor);
    await expect(p.update.execute({ id: minor.id, patch: { name: 'Pedro Lima', email: 'bad' } })).rejects.toBeInstanceOf(ValidationError);
    const stored = await p.get.execute({ id: minor.id });
    expect(stored.guardian?.name).toBe('Maria');
    expect(stored.name).toBe('Pedro');
  });

  it("rejects taking another patient's CPF but allows re-saving its own", async () => {
    const p = buildPatients();
    await p.register.execute({ name: 'Ana', cpf: VALID_CPF });
    const bia = await p.register.execute({ name: 'Bia', cpf: OTHER_CPF });
    await expect(p.update.execute({ id: bia.id, patch: { cpf: VALID_CPF } })).rejects.toBeInstanceOf(PatientCpfAlreadyInUse);
    await expect(p.update.execute({ id: bia.id, patch: { cpf: OTHER_CPF, name: 'Beatriz' } })).resolves.toBeDefined();
  });

  it('inactivates instead of deleting (idempotent)', async () => {
    const p = buildPatients();
    const created = await p.register.execute({ name: 'Ana' });
    await p.inactivate.execute({ id: created.id });
    await p.inactivate.execute({ id: created.id });
    expect((await p.get.execute({ id: created.id })).status).toBe('INACTIVE');
  });

  it('never exposes patients of another tenant', async () => {
    const p = buildPatients();
    const created = await p.register.execute({ name: 'Ana' });
    p.ctx.set({ userId: 'u-2', tenantId: 't-2', role: 'OWNER' });
    await expect(p.get.execute({ id: created.id })).rejects.toBeInstanceOf(PatientNotFound);
    await expect(p.update.execute({ id: created.id, patch: { name: 'Hack' } })).rejects.toBeInstanceOf(PatientNotFound);
    await expect(p.inactivate.execute({ id: created.id })).rejects.toBeInstanceOf(PatientNotFound);
    expect((await p.list.execute({})).items).toHaveLength(0);
  });
});

describe('ListPatients', () => {
  async function seeded() {
    const p = buildPatients();
    const ana = await p.register.execute({ name: 'Ana Souza' });
    const joao = await p.register.execute({ name: 'João Álvares' });
    const bia = await p.register.execute({ name: 'Beatriz Lima' });
    const carla = await p.register.execute({ name: 'Carla Dias' });
    await p.update.execute({ id: carla.id, patch: { status: 'DISCHARGED' } });
    p.patients.setLastSession(ana.id, new Date('2026-11-20T12:00:00Z'));
    p.patients.setLastSession(joao.id, new Date('2026-09-01T12:00:00Z'));
    return { p, ana, joao, bia, carla };
  }
  const names = (page: { items: Array<{ name: string }> }) => page.items.map((i) => i.name);

  it('orders by name and searches ignoring accents and case', async () => {
    const { p } = await seeded();
    expect(names(await p.list.execute({}))).toEqual(['Ana Souza', 'Beatriz Lima', 'Carla Dias', 'João Álvares']);
    expect(names(await p.list.execute({ search: 'JOAO alv' }))).toEqual(['João Álvares']);
  });

  it('filters by status', async () => {
    const { p } = await seeded();
    expect(names(await p.list.execute({ statuses: ['DISCHARGED'] }))).toEqual(['Carla Dias']);
    expect(await p.list.execute({ statuses: ['ACTIVE', 'INACTIVE'] })).toMatchObject({ items: { length: 3 } });
  });

  it('filters by last session', async () => {
    const { p } = await seeded();
    expect(names(await p.list.execute({ lastSessionFrom: new Date('2026-11-01T00:00:00Z') }))).toEqual(['Ana Souza']);
    expect(names(await p.list.execute({ lastSessionTo: new Date('2026-10-01T00:00:00Z') }))).toEqual(['João Álvares']);
    expect(names(await p.list.execute({ noSessionSince: new Date('2026-10-01T00:00:00Z') }))).toEqual([
      'Beatriz Lima',
      'Carla Dias',
      'João Álvares',
    ]);
    await expect(
      p.list.execute({ lastSessionFrom: new Date('2026-12-01'), lastSessionTo: new Date('2026-11-01') }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('paginates with a cursor', async () => {
    const { p } = await seeded();
    const first = await p.list.execute({ limit: 3 });
    expect(names(first)).toEqual(['Ana Souza', 'Beatriz Lima', 'Carla Dias']);
    const second = await p.list.execute({ limit: 3, cursor: first.nextCursor! });
    expect(names(second)).toEqual(['João Álvares']);
    expect(second.nextCursor).toBeNull();
  });
});
