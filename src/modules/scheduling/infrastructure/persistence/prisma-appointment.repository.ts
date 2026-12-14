import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import type { Appointment } from '../../domain/appointment.entity';
import { BLOCKING_STATUSES } from '../../domain/appointment-status';
import { AppointmentConflict } from '../../domain/errors/scheduling.errors';
import type { AppointmentRepository, OccupiedSlot } from '../../domain/scheduling.repository';
import type { TimeSlot } from '../../domain/time-slot.vo';
import { appointmentData, appointmentToDomain } from './appointment.mapper';

@Injectable()
export class PrismaAppointmentRepository implements AppointmentRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(tenantId: string, id: string): Promise<Appointment | null> {
    const row = await this.prisma.db.appointment.findFirst({ where: { id, tenantId } });
    return row ? appointmentToDomain(row) : null;
  }

  async findByIdForUpdate(tenantId: string, id: string): Promise<Appointment | null> {
    await this.prisma.db.$queryRaw`SELECT id FROM appointments WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
    return this.findById(tenantId, id);
  }

  async findByConfirmationToken(token: string): Promise<Appointment | null> {
    const row = await this.prisma.db.appointment.findUnique({ where: { confirmationTokenId: token } });
    return row ? appointmentToDomain(row) : null;
  }

  async findOverlapping(tenantId: string, slots: TimeSlot[], ignoreIds: string[] = []): Promise<OccupiedSlot[]> {
    if (slots.length === 0) return [];
    return this.prisma.db.appointment.findMany({
      where: {
        tenantId,
        status: { in: [...BLOCKING_STATUSES] },
        ...(ignoreIds.length ? { id: { notIn: ignoreIds } } : {}),
        OR: slots.map((s) => ({ startsAt: { lt: s.endsAt }, endsAt: { gt: s.startsAt } })),
      },
      select: { id: true, startsAt: true, endsAt: true },
      orderBy: { startsAt: 'asc' },
    });
  }

  async findOpenByRecurrence(tenantId: string, recurrenceId: string, from: Date): Promise<Appointment[]> {
    const rows = await this.prisma.db.appointment.findMany({
      where: { tenantId, recurrenceId, status: { in: ['SCHEDULED', 'CONFIRMED'] }, startsAt: { gte: from } },
      orderBy: { startsAt: 'asc' },
    });
    return rows.map(appointmentToDomain);
  }

  async findDueForReminder(from: Date, to: Date, limit: number) {
    const rows = await this.prisma.db.appointment.findMany({
      where: {
        status: { in: ['SCHEDULED', 'CONFIRMED'] },
        confirmationStatus: { in: ['PENDING', 'SENT'] },
        reminderSentAt: null,
        startsAt: { gt: from, lte: to },
        tenant: { autoReminders: true, deletedAt: null },
      },
      orderBy: { startsAt: 'asc' },
      take: limit,
      select: { id: true, tenantId: true },
    });
    return rows.map((r) => ({ tenantId: r.tenantId, appointmentId: r.id }));
  }

  async claimReminder(appointmentId: string, at: Date): Promise<boolean> {
    const { count } = await this.prisma.db.appointment.updateMany({ where: { id: appointmentId, reminderSentAt: null }, data: { reminderSentAt: at } });
    return count === 1;
  }

  async releaseReminder(appointmentId: string): Promise<void> {
    await this.prisma.db.appointment.updateMany({ where: { id: appointmentId }, data: { reminderSentAt: null } });
  }

  async save(...appointments: Appointment[]): Promise<void> {
    try {
      await this.prisma.inTransaction(async () => {
        for (const a of appointments) {
          const data = appointmentData(a);
          await this.prisma.db.appointment.upsert({
            where: { id: a.id },
            create: {
              id: a.id,
              tenantId: a.tenantId,
              patientId: a.patientId,
              recurrenceId: a.recurrenceId,
              rescheduledFromId: a.rescheduledFromId,
              createdAt: a.createdAt,
              ...data,
            },
            update: data,
          });
        }
      });
    } catch (e) {
      // Concurrent booking slipped past findOverlapping(): the exclusion constraint is the final guard.
      if (isOverlapViolation(e)) throw new AppointmentConflict([]);
      throw e;
    }
  }
}

function isOverlapViolation(e: unknown): boolean {
  for (let cur: unknown = e, depth = 0; cur && depth < 5; depth++) {
    const err = cur as { code?: unknown; message?: unknown; meta?: unknown; cause?: unknown };
    const text = `${String(err.code ?? '')} ${String(err.message ?? '')} ${JSON.stringify(err.meta ?? {})}`;
    if (text.includes('23P01') || text.includes('appointments_no_overlap')) return true;
    cur = err.cause;
  }
  return false;
}
