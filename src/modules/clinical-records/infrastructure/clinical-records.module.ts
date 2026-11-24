import { Module } from '@nestjs/common';
import { RECORDS_DIRECTORY } from '../application/ports/records-directory.port';
import { RECORD_TIMELINE_QUERY } from '../application/queries/record-timeline.query';
import { GetAnamnesisUseCase, SaveAnamnesisUseCase } from '../application/use-cases/anamnesis.use-cases';
import { GetPatientRecordUseCase } from '../application/use-cases/get-patient-record.use-case';
import {
  AddNoteAddendumUseCase,
  GetSessionNoteUseCase,
  SaveSessionNoteDraftUseCase,
  SessionNotes,
  SignSessionNoteUseCase,
} from '../application/use-cases/session-note.use-cases';
import { ANAMNESIS_REPOSITORY, SESSION_NOTE_REPOSITORY } from '../domain/clinical.repository';
import { ClinicalCipher } from './crypto/clinical-cipher';
import { KeyWrapper, LocalKeyWrapper } from './crypto/key-wrapper';
import { ClinicalRecordsController } from './http/clinical-records.controller';
import { PrismaAnamnesisRepository } from './persistence/prisma-anamnesis.repository';
import { PrismaRecordTimelineQuery } from './persistence/prisma-record-timeline.query';
import { PrismaRecordsDirectory } from './persistence/prisma-records-directory';
import { PrismaSessionNoteRepository } from './persistence/prisma-session-note.repository';

@Module({
  controllers: [ClinicalRecordsController],
  providers: [
    SessionNotes,
    GetSessionNoteUseCase,
    SaveSessionNoteDraftUseCase,
    SignSessionNoteUseCase,
    AddNoteAddendumUseCase,
    GetAnamnesisUseCase,
    SaveAnamnesisUseCase,
    GetPatientRecordUseCase,
    ClinicalCipher,
    { provide: KeyWrapper, useClass: LocalKeyWrapper },
    { provide: SESSION_NOTE_REPOSITORY, useClass: PrismaSessionNoteRepository },
    { provide: ANAMNESIS_REPOSITORY, useClass: PrismaAnamnesisRepository },
    { provide: RECORDS_DIRECTORY, useClass: PrismaRecordsDirectory },
    { provide: RECORD_TIMELINE_QUERY, useClass: PrismaRecordTimelineQuery },
  ],
})
export class ClinicalRecordsModule {}
