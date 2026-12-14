import { describe, expect, it } from 'vitest';
import { ForbiddenError, ValidationError } from '../../src/shared/domain/domain-error';
import { DEFAULT_WHATSAPP_TEMPLATE } from '../../src/modules/identity/domain/whatsapp-template';
import { buildIdentity } from './fakes';

async function signedIn() {
  const id = buildIdentity();
  const { session } = await id.register.execute({ name: 'Ana Souza', email: 'ana@email.com', password: 'segredo123' });
  id.ctx.set(session.identity);
  return id;
}

describe('Settings', () => {
  it('starts with sensible defaults', async () => {
    const id = await signedIn();
    const t = await id.getSettings.execute();
    expect(t.defaultDurationMin).toBe(50);
    expect(t.defaultSessionPriceCents).toBeNull();
    expect(t.timezone).toBe('America/Sao_Paulo');
    expect(t.chargeNoShow).toBe(false);
    expect(t.whatsappTemplate).toBeNull();
    expect(t.effectiveWhatsappTemplate).toBe(DEFAULT_WHATSAPP_TEMPLATE);
    expect(t.agendaStartHour).toBe(7);
    expect(t.agendaEndHour).toBe(21);
  });

  it('updates the agenda window, one side at a time', async () => {
    const id = await signedIn();
    await id.updateSettings.execute({ agendaStartHour: 6, agendaEndHour: 23 });
    await id.updateSettings.execute({ agendaEndHour: 24 });
    const t = await id.getSettings.execute();
    expect(t).toMatchObject({ agendaStartHour: 6, agendaEndHour: 24 });
  });

  it('updates price, duration, timezone and template', async () => {
    const id = await signedIn();
    const template = 'Oi {primeiroNome}, sessão {data} às {hora} ({modalidade}). Confirme: {link}';
    await id.updateSettings.execute({
      defaultSessionPriceCents: 18000,
      defaultDurationMin: 60,
      timezone: 'America/Manaus',
      chargeNoShow: true,
      whatsappTemplate: `  ${template} `,
    });
    const t = await id.getSettings.execute();
    expect(t).toMatchObject({ defaultSessionPriceCents: 18000, defaultDurationMin: 60, timezone: 'America/Manaus', chargeNoShow: true });
    expect(t.whatsappTemplate).toBe(template);

    await id.updateSettings.execute({ whatsappTemplate: null, defaultSessionPriceCents: null });
    const reset = await id.getSettings.execute();
    expect(reset.effectiveWhatsappTemplate).toBe(DEFAULT_WHATSAPP_TEMPLATE);
    expect(reset.defaultSessionPriceCents).toBeNull();
    expect(reset.defaultDurationMin).toBe(60); // untouched fields keep their value
  });

  it.each([
    ['unknown timezone', { timezone: 'Mars/Olympus' }],
    ['too short duration', { defaultDurationMin: 5 }],
    ['negative price', { defaultSessionPriceCents: -1 }],
    ['fractional price', { defaultSessionPriceCents: 10.5 }],
    ['template without {link}', { whatsappTemplate: 'Olá {primeiroNome}' }],
    ['template with unknown placeholder', { whatsappTemplate: 'Olá {nomeCompleto} {link}' }],
    ['blank name', { name: '   ' }],
    ['agenda ending before it starts', { agendaStartHour: 18, agendaEndHour: 9 }],
    ['agenda start after the current end', { agendaStartHour: 21 }],
    ['agenda end past midnight', { agendaEndHour: 25 }],
    ['fractional agenda hour', { agendaStartHour: 7.5 }],
  ])('rejects %s and changes nothing', async (_, patch) => {
    const id = await signedIn();
    await expect(id.updateSettings.execute({ timezone: 'America/Recife', ...patch })).rejects.toBeInstanceOf(ValidationError);
    expect((await id.getSettings.execute()).timezone).toBe('America/Sao_Paulo');
  });

  it('only the OWNER can change settings', async () => {
    const id = await signedIn();
    id.ctx.set({ ...id.ctx.require(), role: 'ASSISTANT' });
    await expect(id.updateSettings.execute({ defaultDurationMin: 45 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(id.getSettings.execute()).resolves.toBeDefined();
  });
});
