import type { UniqueId } from '../../../../shared/domain/unique-id';

/** Tenant settings used by Scheduling (RF03), read from the Identity context. */
export interface PracticeSettings {
  timezone: string;
  defaultDurationMin: number;
  defaultSessionPriceCents: number | null;
  /** Effective WhatsApp confirmation template (custom or default). */
  whatsappTemplate: string;
}

export interface PracticeSettingsReader {
  get(tenantId: UniqueId): Promise<PracticeSettings>;
}
export const PRACTICE_SETTINGS = Symbol('PracticeSettingsReader');
