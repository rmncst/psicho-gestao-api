import { Inject, Injectable } from '@nestjs/common';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { ValidationError } from '../../../../shared/domain/domain-error';
import {
  PATIENT_REPOSITORY,
  type PatientPage,
  type PatientRepository,
  type PatientSearchCriteria,
} from '../../domain/patient.repository';

export const PATIENT_PAGE_MAX = 100;
export const PATIENT_PAGE_DEFAULT = 20;

/** RF05 — search by name, filter by status and last session; cursor-paginated, ordered by name. */
@Injectable()
export class ListPatientsUseCase {
  constructor(
    @Inject(PATIENT_REPOSITORY) private readonly patients: PatientRepository,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
  ) {}

  async execute(query: Partial<PatientSearchCriteria>): Promise<PatientPage> {
    const { tenantId } = this.ctx.require();
    const limit = Math.min(Math.max(query.limit ?? PATIENT_PAGE_DEFAULT, 1), PATIENT_PAGE_MAX);
    if (query.lastSessionFrom && query.lastSessionTo && query.lastSessionFrom > query.lastSessionTo) {
      throw new ValidationError('INVALID_RANGE', 'O início do período deve ser anterior ao fim.');
    }
    const search = query.search?.trim() || undefined;
    return this.patients.search(tenantId, { ...query, search, limit });
  }
}
