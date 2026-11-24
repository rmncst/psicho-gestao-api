import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import type { Charge as ChargeRow, Payment as PaymentRow } from '../../../../generated/prisma/client';
import { Charge } from '../../domain/charge.entity';
import type { ChargeRepository } from '../../domain/charge.repository';

const toDate = (d: string) => new Date(`${d}T00:00:00.000Z`);

export function chargeToDomain(row: ChargeRow & { payments: PaymentRow[] }): Charge {
  return Charge.restore({
    id: row.id,
    tenantId: row.tenantId,
    patientId: row.patientId,
    appointmentId: row.appointmentId,
    amountCents: row.amount,
    dueDate: row.dueDate.toISOString().slice(0, 10),
    status: row.status,
    reference: row.reference,
    payments: row.payments
      .sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime())
      .map((p) => ({ id: p.id, amountCents: p.amount, paidAt: p.paidAt, method: p.method, notes: p.notes, createdById: p.createdById, createdAt: p.createdAt })),
    waivedAt: row.waivedAt,
    canceledAt: row.canceledAt,
    createdAt: row.createdAt,
  });
}

@Injectable()
export class PrismaChargeRepository implements ChargeRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(tenantId: string, id: string): Promise<Charge | null> {
    const row = await this.prisma.db.charge.findFirst({ where: { id, tenantId }, include: { payments: true } });
    return row ? chargeToDomain(row) : null;
  }

  async findByAppointment(tenantId: string, appointmentId: string): Promise<Charge | null> {
    const row = await this.prisma.db.charge.findFirst({ where: { tenantId, appointmentId }, include: { payments: true } });
    return row ? chargeToDomain(row) : null;
  }

  async save(c: Charge): Promise<void> {
    const db = this.prisma.db;
    const data = { amount: c.amountCents, dueDate: toDate(c.dueDate), status: c.status, reference: c.reference, waivedAt: c.waivedAt, canceledAt: c.canceledAt };
    await db.charge.upsert({
      where: { id: c.id },
      create: { id: c.id, tenantId: c.tenantId, patientId: c.patientId, appointmentId: c.appointmentId, createdAt: c.createdAt, ...data },
      update: data,
    });
    for (const p of c.pullNewPayments()) {
      await db.payment.create({
        data: { id: p.id, tenantId: c.tenantId, chargeId: c.id, amount: p.amountCents, paidAt: p.paidAt, method: p.method, notes: p.notes, createdById: p.createdById, createdAt: p.createdAt },
      });
    }
  }
}
