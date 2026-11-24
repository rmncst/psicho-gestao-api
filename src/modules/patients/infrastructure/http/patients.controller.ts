import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { GetPatientUseCase } from '../../application/use-cases/get-patient.use-case';
import { InactivatePatientUseCase } from '../../application/use-cases/inactivate-patient.use-case';
import { ListPatientsUseCase } from '../../application/use-cases/list-patients.use-case';
import { RegisterPatientUseCase } from '../../application/use-cases/register-patient.use-case';
import { UpdatePatientUseCase } from '../../application/use-cases/update-patient.use-case';
import type { PatientStatus } from '../../domain/patient.entity';
import {
  CreatePatientDto,
  ListPatientsQueryDto,
  PatientListResponseDto,
  PatientResponseDto,
  UpdatePatientDto,
} from './dto/patient.dto';
import { presentPatient, presentPatientSummary } from './patient.presenter';

/** RF04 (CRUD) and RF05 (search/filter). */
@ApiTags('patients')
@ApiBearerAuth()
@Controller('patients')
export class PatientsController {
  constructor(
    private readonly registerPatient: RegisterPatientUseCase,
    private readonly updatePatient: UpdatePatientUseCase,
    private readonly getPatient: GetPatientUseCase,
    private readonly listPatients: ListPatientsUseCase,
    private readonly inactivatePatient: InactivatePatientUseCase,
  ) {}

  @Get()
  @ZodResponse({ status: 200, type: PatientListResponseDto, description: 'Ordenado por nome; paginação por cursor' })
  async list(@Query() q: ListPatientsQueryDto) {
    const page = await this.listPatients.execute({
      search: q.search,
      statuses: q.status ? (q.status.split(',') as PatientStatus[]) : undefined,
      lastSessionFrom: q.lastSessionFrom ? new Date(q.lastSessionFrom) : undefined,
      lastSessionTo: q.lastSessionTo ? new Date(q.lastSessionTo) : undefined,
      noSessionSince: q.noSessionSince ? new Date(q.noSessionSince) : undefined,
      limit: q.limit,
      cursor: q.cursor,
    });
    return { items: page.items.map(presentPatientSummary), nextCursor: page.nextCursor };
  }

  @Post()
  @ZodResponse({ status: 201, type: PatientResponseDto })
  async create(@Body() body: CreatePatientDto) {
    return presentPatient(await this.registerPatient.execute(body));
  }

  @Get(':id')
  @ZodResponse({ status: 200, type: PatientResponseDto })
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return presentPatient(await this.getPatient.execute({ id }));
  }

  @Patch(':id')
  @ZodResponse({ status: 200, type: PatientResponseDto, description: 'Campos omitidos não mudam; null limpa o campo' })
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdatePatientDto) {
    return presentPatient(await this.updatePatient.execute({ id, patch: body }));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Inativa o paciente (status INACTIVE). Nenhum dado é apagado.' })
  async inactivate(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.inactivatePatient.execute({ id });
  }
}
