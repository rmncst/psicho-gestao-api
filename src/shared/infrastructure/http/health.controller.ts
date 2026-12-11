import { Controller, Get, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/public.decorator';
import { PrismaService } from '../prisma/prisma.service';

/** Liveness + database readiness, used by the deploy script, Nginx and uptime monitors. */
@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiServiceUnavailableResponse({ description: 'Banco de dados indisponível' })
  async check(): Promise<{ status: 'ok' }> {
    try {
      await this.prisma.client.$queryRaw`SELECT 1`;
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`health check: database query failed: ${e.message}`, e.stack);
      throw new ServiceUnavailableException('database unavailable');
    }
    return { status: 'ok' };
  }
}
