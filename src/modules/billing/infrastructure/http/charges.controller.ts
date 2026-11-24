import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ZodResponse } from 'nestjs-zod';
import {
  CarneLeaoReportUseCase,
  ChargesSummaryUseCase,
  CreateChargeUseCase,
  GetChargeUseCase,
  IssueReceiptUseCase,
  ListChargesUseCase,
  RegisterPaymentUseCase,
  WaiveChargeUseCase,
} from '../../application/use-cases/billing.use-cases';
import { carneLeaoCsv } from '../../domain/carne-leao';
import type { Charge, ChargeStatus } from '../../domain/charge.entity';
import {
  CarneLeaoQueryDto,
  CarneLeaoResponseDto,
  ChargeListResponseDto,
  ChargeResponseDto,
  ChargesSummaryResponseDto,
  CreateChargeDto,
  ListChargesQueryDto,
  RegisterPaymentDto,
  SummaryQueryDto,
} from './dto/billing.dto';

const presentCharge = (c: Charge, patient: { id: string; name: string }, overdue: boolean) => ({
  id: c.id,
  patient,
  appointmentId: c.appointmentId,
  reference: c.reference,
  amountCents: c.amountCents,
  paidCents: c.paidCents,
  balanceCents: c.balanceCents,
  dueDate: c.dueDate,
  status: c.status,
  overdue,
  createdAt: c.createdAt.toISOString(),
  payments: c.payments.map((p) => ({ id: p.id, amountCents: p.amountCents, paidAt: p.paidAt.toISOString(), method: p.method, notes: p.notes, createdAt: p.createdAt.toISOString() })),
});

/** RF15 (cobrança automática), RF16 (pagamentos), RF17 (listagem), RF24 (recibo PDF). */
@ApiTags('billing')
@ApiBearerAuth()
@Controller('charges')
export class ChargesController {
  constructor(
    private readonly listCharges: ListChargesUseCase,
    private readonly summary: ChargesSummaryUseCase,
    private readonly createCharge: CreateChargeUseCase,
    private readonly getCharge: GetChargeUseCase,
    private readonly registerPayment: RegisterPaymentUseCase,
    private readonly waiveCharge: WaiveChargeUseCase,
    private readonly issueReceipt: IssueReceiptUseCase,
  ) {}

  @Get()
  @ZodResponse({ status: 200, type: ChargeListResponseDto, description: 'Ordenado por vencimento (mais recente primeiro)' })
  async list(@Query() q: ListChargesQueryDto) {
    const page = await this.listCharges.execute({
      statuses: q.status ? (q.status.split(',') as ChargeStatus[]) : undefined,
      overdue: q.overdue === undefined ? undefined : q.overdue === 'true',
      patientId: q.patientId, from: q.from, to: q.to, limit: q.limit, cursor: q.cursor,
    });
    return {
      items: page.items.map((i) => ({
        ...i,
        balanceCents: i.status === 'PENDING' || i.status === 'PARTIALLY_PAID' ? i.amountCents - i.paidCents : 0,
        createdAt: i.createdAt.toISOString(),
      })),
      nextCursor: page.nextCursor,
    };
  }

  @Get('summary')
  @ZodResponse({ status: 200, type: ChargesSummaryResponseDto, description: 'Cards Recebido · A receber · Em atraso' })
  async monthSummary(@Query() q: SummaryQueryDto) {
    return this.summary.execute({ month: q.month });
  }

  @Post()
  @ZodResponse({ status: 201, type: ChargeResponseDto, description: '"Nova cobrança" manual' })
  async create(@Body() body: CreateChargeDto) {
    const charge = await this.createCharge.execute(body);
    return this.detail(charge.id);
  }

  @Get(':id')
  @ZodResponse({ status: 200, type: ChargeResponseDto })
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return this.detail(id);
  }

  @Post(':id/payments')
  @ZodResponse({ status: 201, type: ChargeResponseDto, description: 'Pagamento parcial ou total' })
  async pay(@Param('id', ParseUUIDPipe) id: string, @Body() body: RegisterPaymentDto) {
    await this.registerPayment.execute({ chargeId: id, ...body, paidAt: body.paidAt ? new Date(body.paidAt) : undefined });
    return this.detail(id);
  }

  @Post(':id/waive')
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ status: 200, type: ChargeResponseDto, description: 'Isentar (perdoa o saldo em aberto)' })
  async waive(@Param('id', ParseUUIDPipe) id: string) {
    await this.waiveCharge.execute({ chargeId: id });
    return this.detail(id);
  }

  @Get(':id/receipt')
  @ApiProduces('application/pdf')
  @ApiOkResponse({ description: 'Recibo em PDF (só cobranças pagas)' })
  async receipt(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const { filename, pdf } = await this.issueReceipt.execute({ chargeId: id });
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(pdf, { type: 'application/pdf', disposition: `attachment; filename="${filename}"` });
  }

  private async detail(id: string) {
    const d = await this.getCharge.execute({ chargeId: id });
    return presentCharge(d.charge, d.patient, d.overdue);
  }
}

/** RF24 — relatório para carnê-leão (owner only). */
@ApiTags('billing')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly carneLeao: CarneLeaoReportUseCase) {}

  @Get('carne-leao')
  @ZodResponse({ status: 200, type: CarneLeaoResponseDto, description: 'Pagamentos recebidos no ano (regime de caixa), por pagador' })
  async report(@Query() q: CarneLeaoQueryDto) {
    return this.carneLeao.execute({ year: q.year });
  }

  @Get('carne-leao.csv')
  @ApiProduces('text/csv')
  @ApiOkResponse({ description: 'Mesmo relatório em CSV (separador ;, UTF-8 com BOM)' })
  async reportCsv(@Query() q: CarneLeaoQueryDto, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const report = await this.carneLeao.execute({ year: q.year });
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(Buffer.from(carneLeaoCsv(report), 'utf8'), {
      type: 'text/csv; charset=utf-8',
      disposition: `attachment; filename="carne-leao-${q.year}.csv"`,
    });
  }
}
