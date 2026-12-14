import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { GetSettingsUseCase } from '../../application/use-cases/get-settings.use-case';
import { UpdateSettingsUseCase } from '../../application/use-cases/update-settings.use-case';
import type { Tenant } from '../../domain/tenant.entity';
import { WHATSAPP_PLACEHOLDERS } from '../../domain/whatsapp-template';
import { SettingsResponseDto, UpdateSettingsDto } from './dto/settings.dto';

/** RF03 — practice settings (consultório). */
@ApiTags('settings')
@ApiBearerAuth()
@Controller('settings')
export class SettingsController {
  constructor(
    private readonly getSettings: GetSettingsUseCase,
    private readonly updateSettings: UpdateSettingsUseCase,
  ) {}

  @Get()
  @ZodResponse({ status: 200, type: SettingsResponseDto })
  async get() {
    return present(await this.getSettings.execute());
  }

  @Patch()
  @ZodResponse({ status: 200, type: SettingsResponseDto, description: 'Somente o responsável (OWNER)' })
  async update(@Body() body: UpdateSettingsDto) {
    return present(await this.updateSettings.execute(body));
  }
}

function present(t: Tenant) {
  return {
    name: t.name,
    defaultSessionPriceCents: t.defaultSessionPriceCents,
    defaultDurationMin: t.defaultDurationMin,
    timezone: t.timezone,
    chargeNoShow: t.chargeNoShow,
    whatsappTemplate: t.effectiveWhatsappTemplate,
    whatsappTemplateIsDefault: t.whatsappTemplate === null,
    whatsappPlaceholders: [...WHATSAPP_PLACEHOLDERS],
    autoReminders: t.autoReminders,
    taxId: t.taxId,
    addressLine: t.addressLine,
    agendaStartHour: t.agendaStartHour,
    agendaEndHour: t.agendaEndHour,
  };
}
