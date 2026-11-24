import { Module } from '@nestjs/common';
import { GetPatientUseCase } from '../application/use-cases/get-patient.use-case';
import { InactivatePatientUseCase } from '../application/use-cases/inactivate-patient.use-case';
import { ListPatientsUseCase } from '../application/use-cases/list-patients.use-case';
import { RegisterPatientUseCase } from '../application/use-cases/register-patient.use-case';
import { RecordPatientSessionUseCase } from '../application/use-cases/record-patient-session.use-case';
import { UpdatePatientUseCase } from '../application/use-cases/update-patient.use-case';
import { PATIENT_REPOSITORY } from '../domain/patient.repository';
import { AppointmentCompletedSubscriber } from './events/appointment-completed.subscriber';
import { PatientsController } from './http/patients.controller';
import { PrismaPatientRepository } from './persistence/prisma-patient.repository';

@Module({
  controllers: [PatientsController],
  providers: [
    RegisterPatientUseCase,
    UpdatePatientUseCase,
    GetPatientUseCase,
    ListPatientsUseCase,
    InactivatePatientUseCase,
    RecordPatientSessionUseCase,
    AppointmentCompletedSubscriber,
    { provide: PATIENT_REPOSITORY, useClass: PrismaPatientRepository },
  ],
  // Used by Scheduling to register a patient while booking.
  exports: [RegisterPatientUseCase],
})
export class PatientsModule {}
