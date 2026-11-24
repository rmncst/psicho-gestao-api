import type { UniqueId } from '../../../shared/domain/unique-id';
import type { Charge } from './charge.entity';

export interface ChargeRepository {
  findById(tenantId: UniqueId, id: UniqueId): Promise<Charge | null>;
  findByAppointment(tenantId: UniqueId, appointmentId: UniqueId): Promise<Charge | null>;
  /** Upserts the charge and appends `pullNewPayments()` (payments are never updated). */
  save(charge: Charge): Promise<void>;
}
export const CHARGE_REPOSITORY = Symbol('ChargeRepository');
