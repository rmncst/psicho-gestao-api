import { Inject, Injectable } from '@nestjs/common';
import { PATIENT_REPOSITORY, type PatientRepository } from '../../domain/patient.repository';

/** Keeps the denormalized `lastSessionAt` (RF05 filter) in sync with completed appointments. */
@Injectable()
export class RecordPatientSessionUseCase {
  constructor(@Inject(PATIENT_REPOSITORY) private readonly patients: PatientRepository) {}

  async execute(cmd: { tenantId: string; patientId: string; startsAt: Date }): Promise<void> {
    await this.patients.recordCompletedSession(cmd.tenantId, cmd.patientId, cmd.startsAt);
  }
}
