import { Injectable } from '@nestjs/common';
import { DEFAULT_WHATSAPP_TEMPLATE } from '../../../identity/domain/whatsapp-template';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import type { PracticeSettings, PracticeSettingsReader } from '../../application/ports/practice-settings.port';

/** Anti-corruption adapter over the tenants table (Identity context). */
@Injectable()
export class PrismaPracticeSettings implements PracticeSettingsReader {
  constructor(private readonly prisma: PrismaService) {}

  async get(tenantId: string): Promise<PracticeSettings> {
    const row = await this.prisma.db.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { timezone: true, defaultDurationMin: true, defaultSessionPrice: true, whatsappTemplate: true },
    });
    return {
      timezone: row.timezone,
      defaultDurationMin: row.defaultDurationMin,
      defaultSessionPriceCents: row.defaultSessionPrice,
      whatsappTemplate: row.whatsappTemplate ?? DEFAULT_WHATSAPP_TEMPLATE,
    };
  }
}
