import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiConflictResponse, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { CancelAppointmentUseCase } from '../../application/use-cases/cancel-appointment.use-case';
import { CancelRecurrenceUseCase } from '../../application/use-cases/cancel-recurrence.use-case';
import { ChangeAppointmentStatusUseCase } from '../../application/use-cases/change-appointment-status.use-case';
import { GenerateConfirmationLinkUseCase } from '../../application/use-cases/generate-confirmation-link.use-case';
import { GetAppointmentUseCase } from '../../application/use-cases/get-appointment.use-case';
import { ListAgendaUseCase } from '../../application/use-cases/list-agenda.use-case';
import { RescheduleAppointmentUseCase } from '../../application/use-cases/reschedule-appointment.use-case';
import { ScheduleAppointmentUseCase } from '../../application/use-cases/schedule-appointment.use-case';
import { UpdateAppointmentUseCase } from '../../application/use-cases/update-appointment.use-case';
import type { AppointmentStatus } from '../../domain/appointment-status';
import { presentAgendaItem, presentAppointment, presentSchedule } from './appointment.presenter';
import {
  AgendaItemDto,
  AgendaResponseDto,
  AppointmentResponseDto,
  CancelAppointmentDto,
  CancelRecurrenceDto,
  CancelRecurrenceResponseDto,
  CreateAppointmentDto,
  ListAppointmentsQueryDto,
  RescheduleAppointmentDto,
  ScheduleResponseDto,
  UpdateAppointmentDto,
} from './dto/appointment.dto';
import { ConfirmationLinkResponseDto } from './dto/confirmation.dto';

const CONFLICT_DOC = { description: 'APPOINTMENT_CONFLICT — horário ocupado; `details.conflicts` lista os horários' };

/** RF06 (agendar/editar/remarcar/cancelar), RF07 (recorrência), RF08 (visões + conflito), RF09 (status). */
@ApiTags('appointments')
@ApiBearerAuth()
@Controller('appointments')
export class AppointmentsController {
  constructor(
    private readonly schedule: ScheduleAppointmentUseCase,
    private readonly updateAppointment: UpdateAppointmentUseCase,
    private readonly rescheduleAppointment: RescheduleAppointmentUseCase,
    private readonly cancelAppointment: CancelAppointmentUseCase,
    private readonly changeStatus: ChangeAppointmentStatusUseCase,
    private readonly getAppointment: GetAppointmentUseCase,
    private readonly listAgenda: ListAgendaUseCase,
    private readonly generateConfirmationLink: GenerateConfirmationLinkUseCase,
  ) {}

  @Get()
  @ZodResponse({ status: 200, type: AgendaResponseDto, description: 'Agenda do período, ordenada por início' })
  async list(@Query() q: ListAppointmentsQueryDto) {
    const page = await this.listAgenda.execute({
      view: q.view,
      date: q.date,
      from: q.from ? new Date(q.from) : undefined,
      to: q.to ? new Date(q.to) : undefined,
      patientId: q.patientId,
      statuses: q.status ? (q.status.split(',') as AppointmentStatus[]) : undefined,
    });
    return {
      from: page.from.toISOString(),
      to: page.to.toISOString(),
      timezone: page.timezone,
      items: page.items.map(presentAgendaItem),
    };
  }

  @Post()
  @ZodResponse({ status: 201, type: ScheduleResponseDto, description: 'Sessão avulsa ou série recorrente' })
  @ApiConflictResponse(CONFLICT_DOC)
  async create(@Body() body: CreateAppointmentDto) {
    const result = await this.schedule.execute({ ...body, startsAt: new Date(body.startsAt) });
    return presentSchedule(result);
  }

  @Get(':id')
  @ZodResponse({ status: 200, type: AgendaItemDto })
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return presentAgendaItem(await this.getAppointment.execute({ id }));
  }

  @Patch(':id')
  @ZodResponse({ status: 200, type: AppointmentResponseDto, description: 'Modalidade e valor. Para mudar o horário use /reschedule' })
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateAppointmentDto) {
    return presentAppointment(await this.updateAppointment.execute({ id, patch: body }));
  }

  @Post(':id/reschedule')
  @ZodResponse({ status: 201, type: AppointmentResponseDto, description: 'Cancela a original e cria a nova (rescheduledFromId)' })
  @ApiConflictResponse(CONFLICT_DOC)
  async reschedule(@Param('id', ParseUUIDPipe) id: string, @Body() body: RescheduleAppointmentDto) {
    const next = await this.rescheduleAppointment.execute({ id, ...body, startsAt: new Date(body.startsAt) });
    return presentAppointment(next);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ status: 200, type: AppointmentResponseDto })
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Body() body: CancelAppointmentDto) {
    return presentAppointment(await this.cancelAppointment.execute({ id, reason: body.reason }));
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ status: 200, type: AppointmentResponseDto, description: 'Realizada (só depois do início)' })
  async complete(@Param('id', ParseUUIDPipe) id: string) {
    return presentAppointment(await this.changeStatus.execute({ id, action: 'complete' }));
  }

  @Post(':id/no-show')
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ status: 200, type: AppointmentResponseDto, description: 'Faltou (só depois do início)' })
  async noShow(@Param('id', ParseUUIDPipe) id: string) {
    return presentAppointment(await this.changeStatus.execute({ id, action: 'noShow' }));
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ status: 200, type: AppointmentResponseDto, description: 'Confirmação manual pelo profissional' })
  async confirm(@Param('id', ParseUUIDPipe) id: string) {
    return presentAppointment(await this.changeStatus.execute({ id, action: 'confirm' }));
  }

  /** RF10 — "Enviar WhatsApp" / "Reenviar lembrete". A new link invalidates the previous one. */
  @Post(':id/confirmation-link')
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ status: 200, type: ConfirmationLinkResponseDto, description: 'Gera link público + URL wa.me; confirmation passa a SENT' })
  async confirmationLink(@Param('id', ParseUUIDPipe) id: string, @Headers('origin') origin?: string) {
    const r = await this.generateConfirmationLink.execute({ id, origin });
    return {
      appointment: presentAppointment(r.appointment),
      confirmationUrl: r.confirmationUrl,
      message: r.message,
      whatsappUrl: r.whatsappUrl,
      expiresAt: r.expiresAt.toISOString(),
    };
  }
}

/** RF07 — operations on a whole series. */
@ApiTags('appointments')
@ApiBearerAuth()
@Controller('recurrences')
export class RecurrencesController {
  constructor(private readonly cancelRecurrence: CancelRecurrenceUseCase) {}

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ status: 200, type: CancelRecurrenceResponseDto, description: 'Encerra a série e cancela as sessões em aberto a partir de `from`' })
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Body() body: CancelRecurrenceDto) {
    return this.cancelRecurrence.execute({ id, reason: body.reason, from: body.from ? new Date(body.from) : undefined });
  }
}
