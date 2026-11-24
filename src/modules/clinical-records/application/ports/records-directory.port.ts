import type { UniqueId } from '../../../../shared/domain/unique-id';

/** What ClinicalRecords needs from Scheduling/Patients, by ID only. */
export interface RecordAppointment {
  id: UniqueId;
  patientId: UniqueId;
  status: 'SCHEDULED' | 'CONFIRMED' | 'CANCELED' | 'COMPLETED' | 'NO_SHOW';
  startsAt: Date;
  endsAt: Date;
  modality: 'IN_PERSON' | 'ONLINE';
}

export interface RecordsDirectory {
  findAppointment(tenantId: UniqueId, id: UniqueId): Promise<RecordAppointment | null>;
  patientExists(tenantId: UniqueId, id: UniqueId): Promise<boolean>;
}
export const RECORDS_DIRECTORY = Symbol('RecordsDirectory');
