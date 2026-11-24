import { Module } from '@nestjs/common';
import { BILLING_DIRECTORY } from '../application/ports/billing-directory.port';
import { RECEIPT_RENDERER } from '../application/ports/receipt-renderer.port';
import { CHARGES_QUERY } from '../application/queries/charges.query';
import {
  BillAppointmentUseCase,
  CancelAppointmentChargeUseCase,
  CarneLeaoReportUseCase,
  ChargesSummaryUseCase,
  ChargeWriter,
  CreateChargeUseCase,
  GetChargeUseCase,
  IssueReceiptUseCase,
  ListChargesUseCase,
  RegisterPaymentUseCase,
  WaiveChargeUseCase,
} from '../application/use-cases/billing.use-cases';
import { CHARGE_REPOSITORY } from '../domain/charge.repository';
import { PdfkitReceiptRenderer } from './adapters/pdfkit-receipt-renderer';
import { BillingSubscriber } from './events/billing.subscriber';
import { ChargesController, ReportsController } from './http/charges.controller';
import { PrismaBillingDirectory } from './persistence/prisma-billing-directory';
import { PrismaChargeRepository } from './persistence/prisma-charge.repository';
import { PrismaChargesQuery } from './persistence/prisma-charges.query';

@Module({
  controllers: [ChargesController, ReportsController],
  providers: [
    ChargeWriter,
    BillAppointmentUseCase,
    CancelAppointmentChargeUseCase,
    CreateChargeUseCase,
    RegisterPaymentUseCase,
    WaiveChargeUseCase,
    GetChargeUseCase,
    ListChargesUseCase,
    ChargesSummaryUseCase,
    IssueReceiptUseCase,
    CarneLeaoReportUseCase,
    BillingSubscriber,
    { provide: CHARGE_REPOSITORY, useClass: PrismaChargeRepository },
    { provide: CHARGES_QUERY, useClass: PrismaChargesQuery },
    { provide: BILLING_DIRECTORY, useClass: PrismaBillingDirectory },
    { provide: RECEIPT_RENDERER, useClass: PdfkitReceiptRenderer },
  ],
})
export class BillingModule {}
