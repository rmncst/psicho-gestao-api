import { Injectable } from '@nestjs/common';
import { ValidationError } from '../../../../shared/domain/domain-error';
import { normalizeForSearch } from '../../../../shared/domain/text';
import { Email } from '../../../../shared/domain/value-objects/email.vo';
import { Phone } from '../../../../shared/domain/value-objects/phone.vo';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import { Prisma, type Patient as PatientRow } from '../../../../generated/prisma/client';
import { PatientCpfAlreadyInUse } from '../../domain/errors/patient.errors';
import type { Address, EmergencyContact, LegalGuardian } from '../../domain/patient-details';
import { Patient } from '../../domain/patient.entity';
import type { PatientPage, PatientRepository, PatientSearchCriteria } from '../../domain/patient.repository';
import { Cpf } from '../../domain/value-objects/cpf.vo';

@Injectable()
export class PrismaPatientRepository implements PatientRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(tenantId: string, id: string): Promise<Patient | null> {
    const row = await this.prisma.db.patient.findFirst({ where: { id, tenantId, deletedAt: null } });
    return row ? toDomain(row) : null;
  }

  async findByCpf(tenantId: string, cpf: Cpf): Promise<Patient | null> {
    const row = await this.prisma.db.patient.findFirst({ where: { tenantId, cpf: cpf.value } });
    return row ? toDomain(row) : null;
  }

  async search(tenantId: string, c: PatientSearchCriteria): Promise<PatientPage> {
    const and: Prisma.PatientWhereInput[] = [];

    if (c.search) and.push({ OR: searchClauses(c.search) });
    if (c.lastSessionFrom || c.lastSessionTo) and.push({ lastSessionAt: { gte: c.lastSessionFrom, lte: c.lastSessionTo } });
    if (c.noSessionSince) and.push({ OR: [{ lastSessionAt: null }, { lastSessionAt: { lt: c.noSessionSince } }] });
    if (c.cursor) {
      const [name, id] = decodeCursor(c.cursor);
      and.push({ OR: [{ nameSearch: { gt: name } }, { nameSearch: name, id: { gt: id } }] });
    }

    const rows = await this.prisma.db.patient.findMany({
      where: {
        tenantId,
        deletedAt: null,
        ...(c.statuses?.length ? { status: { in: c.statuses } } : {}),
        AND: and,
      },
      orderBy: [{ nameSearch: 'asc' }, { id: 'asc' }],
      take: c.limit + 1,
    });

    const page = rows.slice(0, c.limit);
    const last = page.at(-1);
    return {
      items: page.map(toDomain),
      nextCursor: rows.length > c.limit && last ? encodeCursor(last.nameSearch, last.id) : null,
    };
  }

  async save(p: Patient): Promise<void> {
    const data = {
      name: p.name,
      nameSearch: p.nameSearch,
      cpf: p.cpf?.value ?? null,
      birthDate: p.birthDate ? new Date(`${p.birthDate}T00:00:00.000Z`) : null,
      phone: p.phone?.value ?? null,
      email: p.email?.value ?? null,
      address: json(p.address),
      guardian: json(p.guardian),
      emergencyContact: json(p.emergencyContact),
      referralSource: p.referralSource,
      sessionPrice: p.sessionPriceCents,
      status: p.status,
      consentAt: p.consentAt,
    };
    try {
      await this.prisma.db.patient.upsert({
        where: { id: p.id },
        create: { id: p.id, tenantId: p.tenantId, createdAt: p.createdAt, lastSessionAt: p.lastSessionAt, ...data },
        update: data, // tenantId and lastSessionAt are never changed through this aggregate
      });
    } catch (e) {
      // Race between findByCpf() and the write: the unique (tenant_id, cpf) index is the final guard.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new PatientCpfAlreadyInUse();
      throw e;
    }
  }

  async recordCompletedSession(tenantId: string, patientId: string, at: Date): Promise<void> {
    await this.prisma.db.patient.updateMany({
      where: { id: patientId, tenantId, OR: [{ lastSessionAt: null }, { lastSessionAt: { lt: at } }] },
      data: { lastSessionAt: at },
    });
  }
}

function searchClauses(term: string): Prisma.PatientWhereInput[] {
  // Prisma does not escape LIKE wildcards in `contains`.
  const name = normalizeForSearch(term).replace(/[%_\\]/g, '');
  const clauses: Prisma.PatientWhereInput[] = [];
  if (name) clauses.push({ nameSearch: { contains: name } });

  const digits = term.replace(/\D/g, '');
  if (digits.length >= 3 && /^[\d\s().+-]+$/.test(term.trim())) {
    clauses.push({ cpf: { startsWith: digits } }, { phone: { contains: digits } });
  }
  if (term.includes('@')) clauses.push({ email: { contains: term.trim().toLowerCase().replace(/[%_\\]/g, '') } });
  return clauses.length ? clauses : [{ id: { in: [] } }];
}

function encodeCursor(name: string, id: string): string {
  return Buffer.from(JSON.stringify([name, id])).toString('base64url');
}

function decodeCursor(cursor: string): [string, string] {
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(value) && value.length === 2 && value.every((v) => typeof v === 'string')) return value as [string, string];
  } catch {
    // fall through
  }
  throw new ValidationError('INVALID_CURSOR', 'Cursor de paginação inválido.');
}

function json(value: object | null): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return value === null ? Prisma.DbNull : (value as Prisma.InputJsonValue);
}

function toDomain(row: PatientRow): Patient {
  return Patient.restore({
    id: row.id,
    tenantId: row.tenantId,
    name: row.name,
    cpf: row.cpf ? Cpf.create(row.cpf) : null,
    birthDate: row.birthDate ? row.birthDate.toISOString().slice(0, 10) : null,
    phone: row.phone ? Phone.create(row.phone) : null,
    email: row.email ? Email.create(row.email) : null,
    address: (row.address as Address | null) ?? null,
    guardian: (row.guardian as LegalGuardian | null) ?? null,
    emergencyContact: (row.emergencyContact as EmergencyContact | null) ?? null,
    referralSource: row.referralSource,
    sessionPriceCents: row.sessionPrice,
    status: row.status,
    consentAt: row.consentAt,
    lastSessionAt: row.lastSessionAt,
    createdAt: row.createdAt,
  });
}
