import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { GetDashboardSummaryUseCase, GetRevenueSeriesUseCase } from '../../application/dashboard.use-cases';
import { DashboardSummaryDto, RevenueQueryDto, RevenueResponseDto } from './dto/dashboard.dto';

const iso = (d: Date | null) => d?.toISOString() ?? null;

/** RF18–RF21 — painel. */
@ApiTags('dashboard')
@ApiBearerAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly summary: GetDashboardSummaryUseCase,
    private readonly revenue: GetRevenueSeriesUseCase,
  ) {}

  @Get('summary')
  @ZodResponse({ status: 200, type: DashboardSummaryDto })
  async get() {
    const s = await this.summary.execute();
    return {
      ...s,
      tomorrow: s.tomorrow.map((t) => ({ ...t, startsAt: t.startsAt.toISOString(), endsAt: t.endsAt.toISOString(), confirmationSentAt: iso(t.confirmationSentAt) })),
      pendingNotes: { ...s.pendingNotes, items: s.pendingNotes.items.map((n) => ({ ...n, startsAt: n.startsAt.toISOString() })) },
    };
  }

  @Get('revenue')
  @ZodResponse({ status: 200, type: RevenueResponseDto, description: 'RF21 — recebido × previsto por mês' })
  async series(@Query() q: RevenueQueryDto) {
    return this.revenue.execute({ months: q.months });
  }
}
