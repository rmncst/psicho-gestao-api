import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { GetAnamnesisUseCase, SaveAnamnesisUseCase } from '../../application/use-cases/anamnesis.use-cases';
import { GetPatientRecordUseCase } from '../../application/use-cases/get-patient-record.use-case';
import {
  AddNoteAddendumUseCase,
  GetSessionNoteUseCase,
  SaveSessionNoteDraftUseCase,
  SignSessionNoteUseCase,
  type SessionNoteView,
} from '../../application/use-cases/session-note.use-cases';
import type { Anamnesis } from '../../domain/anamnesis.entity';
import type { Addendum } from '../../domain/session-note.entity';
import {
  AddendumDto,
  AddendumResponseDto,
  AnamnesisDto,
  AnamnesisResponseDto,
  PatientRecordResponseDto,
  RecordQueryDto,
  SaveNoteDraftDto,
  SessionNoteResponseDto,
  SignNoteDto,
} from './dto/clinical.dto';

const FORBIDDEN = { description: 'CLINICAL_ACCESS_DENIED — só o psicólogo (OWNER); secretárias nunca acessam o prontuário' };

const presentAddendum = (a: Addendum) => ({ id: a.id, authorId: a.authorId, content: a.content, createdAt: a.createdAt.toISOString() });
const presentNote = ({ note, appointment }: SessionNoteView) => ({
  id: note.id,
  appointmentId: note.appointmentId,
  patientId: note.patientId,
  authorId: note.authorId,
  status: note.status,
  template: note.template,
  content: note.content,
  signedAt: note.signedAt?.toISOString() ?? null,
  addenda: note.addenda.map(presentAddendum),
  session: { startsAt: appointment.startsAt.toISOString(), endsAt: appointment.endsAt.toISOString(), modality: appointment.modality },
  createdAt: note.createdAt.toISOString(),
  updatedAt: note.updatedAt.toISOString(),
});
const presentAnamnesis = (a: Anamnesis) => ({
  id: a.id,
  patientId: a.patientId,
  content: a.content,
  updatedById: a.updatedById,
  createdAt: a.createdAt.toISOString(),
  updatedAt: a.updatedAt.toISOString(),
});

/** RF12 (evolução por sessão), RF13 (anamnese + histórico), RF14 (assinatura + adendo). Owner only, audited. */
@ApiTags('clinical-records')
@ApiBearerAuth()
@ApiForbiddenResponse(FORBIDDEN)
@Controller()
export class ClinicalRecordsController {
  constructor(
    private readonly getNote: GetSessionNoteUseCase,
    private readonly saveDraft: SaveSessionNoteDraftUseCase,
    private readonly signNote: SignSessionNoteUseCase,
    private readonly addAddendum: AddNoteAddendumUseCase,
    private readonly getAnamnesis: GetAnamnesisUseCase,
    private readonly saveAnamnesis: SaveAnamnesisUseCase,
    private readonly getRecord: GetPatientRecordUseCase,
  ) {}

  @Get('appointments/:id/note')
  @ZodResponse({ status: 200, type: SessionNoteResponseDto, description: 'Leitura auditada' })
  async note(@Param('id', ParseUUIDPipe) id: string) {
    return presentNote(await this.getNote.execute({ appointmentId: id }));
  }

  @Put('appointments/:id/note')
  @ZodResponse({ status: 200, type: SessionNoteResponseDto, description: 'Cria o rascunho (só sessão realizada) ou salva (autosave)' })
  async draft(@Param('id', ParseUUIDPipe) id: string, @Body() body: SaveNoteDraftDto) {
    return presentNote(await this.saveDraft.execute({ appointmentId: id, ...body }));
  }

  @Post('appointments/:id/note/sign')
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ status: 200, type: SessionNoteResponseDto, description: 'Assinar e salvar: a evolução fica imutável' })
  async sign(@Param('id', ParseUUIDPipe) id: string, @Body() body: SignNoteDto) {
    return presentNote(await this.signNote.execute({ appointmentId: id, ...body }));
  }

  @Post('appointments/:id/note/addenda')
  @ZodResponse({ status: 201, type: AddendumResponseDto, description: 'Correção de evolução assinada (auditada)' })
  async addendum(@Param('id', ParseUUIDPipe) id: string, @Body() body: AddendumDto) {
    return presentAddendum(await this.addAddendum.execute({ appointmentId: id, content: body.content }));
  }

  @Get('patients/:id/anamnesis')
  @ZodResponse({ status: 200, type: AnamnesisResponseDto })
  async anamnesis(@Param('id', ParseUUIDPipe) id: string) {
    return presentAnamnesis(await this.getAnamnesis.execute({ patientId: id }));
  }

  @Put('patients/:id/anamnesis')
  @ZodResponse({ status: 200, type: AnamnesisResponseDto })
  async putAnamnesis(@Param('id', ParseUUIDPipe) id: string, @Body() body: AnamnesisDto) {
    return presentAnamnesis(await this.saveAnamnesis.execute({ patientId: id, content: body.content }));
  }

  @Get('patients/:id/notes')
  @ZodResponse({ status: 200, type: PatientRecordResponseDto, description: 'Histórico cronológico (mais recente primeiro), sem conteúdo clínico' })
  async record(@Param('id', ParseUUIDPipe) id: string, @Query() q: RecordQueryDto) {
    const r = await this.getRecord.execute({ patientId: id, before: q.before ? new Date(q.before) : undefined, limit: q.limit });
    return {
      completedSessions: r.completedSessions,
      firstSessionAt: r.firstSessionAt?.toISOString() ?? null,
      hasAnamnesis: r.hasAnamnesis,
      items: r.items.map((i) => ({
        ...i,
        startsAt: i.startsAt.toISOString(),
        note: i.note ? { ...i.note, signedAt: i.note.signedAt?.toISOString() ?? null } : null,
      })),
      nextBefore: r.nextBefore?.toISOString() ?? null,
    };
  }
}
