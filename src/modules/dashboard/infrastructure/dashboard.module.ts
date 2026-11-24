import { Module } from '@nestjs/common';
import { DASHBOARD_QUERY } from '../application/dashboard.query';
import { GetDashboardSummaryUseCase, GetRevenueSeriesUseCase } from '../application/dashboard.use-cases';
import { DashboardController } from './http/dashboard.controller';
import { PrismaDashboardQuery } from './prisma-dashboard.query';

@Module({
  controllers: [DashboardController],
  providers: [GetDashboardSummaryUseCase, GetRevenueSeriesUseCase, { provide: DASHBOARD_QUERY, useClass: PrismaDashboardQuery }],
})
export class DashboardModule {}
