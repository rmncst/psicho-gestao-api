import type { Appointment } from '../../domain/appointment.entity';
import { AppointmentNotFound } from '../../domain/errors/scheduling.errors';
import type { AppointmentRepository } from '../../domain/scheduling.repository';

export async function loadAppointment(repo: AppointmentRepository, tenantId: string, id: string): Promise<Appointment> {
  const appointment = await repo.findById(tenantId, id);
  if (!appointment) throw new AppointmentNotFound();
  return appointment;
}
