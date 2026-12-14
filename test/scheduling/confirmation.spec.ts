import { describe, expect, it } from 'vitest';
import {
  AppointmentAlreadyStarted,
  ConfirmationAlreadyAnswered,
  ConfirmationClosed,
  ConfirmationLinkExpired,
  ConfirmationLinkInvalid,
  InvalidAppointmentTransition,
} from '../../src/modules/scheduling/domain/errors/scheduling.errors';
import { renderConfirmationMessage } from '../../src/modules/scheduling/domain/confirmation-message';
import { buildScheduling } from './fakes';

const WED_14H = new Date('2026-11-25T14:00:00-03:00');
const tokenOf = (url: string) => url.split('/c/')[1]!;

async function setup(patient: Record<string, unknown> = {}) {
  const s = buildScheduling();
  s.patients.add({ id: 'p-1', name: 'Ana Maria Souza', ...patient });
  const { appointments } = await s.schedule.execute({ patientId: 'p-1', startsAt: WED_14H, modality: 'ONLINE' });
  return { s, appt: appointments[0]! };
}

describe('renderConfirmationMessage', () => {
  it('fills only the allowed placeholders, in the tenant timezone', () => {
    const msg = renderConfirmationMessage('Oi {primeiroNome}: {data}, {hora} ({modalidade}) {link} {outro}', {
      patientName: 'Ana Maria Souza', startsAt: WED_14H, timezone: 'America/Sao_Paulo', modality: 'IN_PERSON', link: 'https://x/c/t',
    });
    expect(msg).toBe('Oi Ana: quarta-feira, 25 de novembro, 14:00 (presencial) https://x/c/t {outro}');
  });
});

describe('GenerateConfirmationLink (RF10)', () => {
  it('marks SENT, renders the tenant template and builds the wa.me URL', async () => {
    const { s, appt } = await setup();
    const r = await s.sendLink.execute({ id: appt.id });

    expect(r.appointment).toMatchObject({ confirmation: 'SENT', status: 'SCHEDULED' });
    expect(r.appointment.confirmationSentAt).toEqual(s.clock.now());
    expect(r.expiresAt).toEqual(appt.startsAt);
    expect(r.message).toBe(
      `Olá, Ana! Sua sessão está marcada para quarta-feira, 25 de novembro às 14:00. Confirme sua presença aqui: ${r.confirmationUrl}`,
    );
    expect(r.message).not.toContain('Souza');
    expect(r.whatsappUrl).toBe(`https://wa.me/5511999990000?text=${encodeURIComponent(r.message)}`);
    expect(s.events.types()).toContain('ConfirmationLinkGenerated');
  });

  it('falls back to the guardian phone, or returns no wa.me URL without any phone', async () => {
    const minor = await setup({ phone: null, guardianPhone: '+5511988887777' });
    expect((await minor.s.sendLink.execute({ id: minor.appt.id })).whatsappUrl).toMatch(/^https:\/\/wa\.me\/5511988887777\?text=/);
    const none = await setup({ phone: null });
    const r = await none.s.sendLink.execute({ id: none.appt.id });
    expect(r.whatsappUrl).toBeNull();
    expect(r.message).toContain(r.confirmationUrl);
  });

  it('uses the custom template; keeps CONFIRMED when resent as a reminder', async () => {
    const { s, appt } = await setup();
    s.settings.value = { ...s.settings.value, whatsappTemplate: 'Lembrete {data} {hora} ({modalidade}): {link}' };
    await s.status.execute({ id: appt.id, action: 'confirm' });
    const r = await s.sendLink.execute({ id: appt.id });
    expect(r.message).toBe(`Lembrete quarta-feira, 25 de novembro 14:00 (online): ${r.confirmationUrl}`);
    expect(r.appointment.confirmation).toBe('CONFIRMED');
  });

  it('refuses final or already-started sessions', async () => {
    const { s, appt } = await setup();
    s.clock.current = WED_14H;
    await expect(s.sendLink.execute({ id: appt.id })).rejects.toBeInstanceOf(AppointmentAlreadyStarted);
    await s.cancel.execute({ id: appt.id, reason: 'PATIENT' });
    await expect(s.sendLink.execute({ id: appt.id })).rejects.toBeInstanceOf(InvalidAppointmentTransition);
  });
});

describe('Public confirmation (RF11)', () => {
  it('shows only first name, time and modality', async () => {
    const { s, appt } = await setup();
    const token = tokenOf((await s.sendLink.execute({ id: appt.id })).confirmationUrl);
    const view = await s.publicView.execute({ token });
    expect(view).toEqual({
      firstName: 'Ana', startsAt: appt.startsAt, endsAt: appt.endsAt, timezone: 'America/Sao_Paulo',
      modality: 'ONLINE', session: 'OPEN', confirmation: 'SENT', canRespond: true,
    });
  });

  it('CONFIRM confirms the session; the link then cannot answer again', async () => {
    const { s, appt } = await setup();
    const token = tokenOf((await s.sendLink.execute({ id: appt.id })).confirmationUrl);
    const view = await s.publicRespond.execute({ token, answer: 'CONFIRM' });
    expect(view).toMatchObject({ confirmation: 'CONFIRMED', canRespond: false, session: 'OPEN' });
    const stored = (await s.appointments.findById('t-1', appt.id))!;
    expect(stored).toMatchObject({ status: 'CONFIRMED', confirmation: 'CONFIRMED' });
    expect(stored.confirmationRespondedAt).toEqual(s.clock.now());
    expect(s.events.types()).toContain('AppointmentConfirmed');

    await expect(s.publicRespond.execute({ token, answer: 'DECLINE' })).rejects.toBeInstanceOf(ConfirmationAlreadyAnswered);
    await expect(s.publicView.execute({ token })).resolves.toMatchObject({ canRespond: false });
  });

  it('DECLINE flags the session but does not cancel it', async () => {
    const { s, appt } = await setup();
    const token = tokenOf((await s.sendLink.execute({ id: appt.id })).confirmationUrl);
    await s.publicRespond.execute({ token, answer: 'DECLINE' });
    expect((await s.appointments.findById('t-1', appt.id))!).toMatchObject({ status: 'SCHEDULED', confirmation: 'DECLINED' });
    expect(s.events.types()).toContain('AppointmentConfirmationDeclined');
  });

  it('a new link supersedes the previous one', async () => {
    const { s, appt } = await setup();
    const first = tokenOf((await s.sendLink.execute({ id: appt.id })).confirmationUrl);
    const second = tokenOf((await s.sendLink.execute({ id: appt.id })).confirmationUrl);
    await expect(s.publicView.execute({ token: first })).rejects.toBeInstanceOf(ConfirmationLinkInvalid);
    await expect(s.publicRespond.execute({ token: first, answer: 'CONFIRM' })).rejects.toBeInstanceOf(ConfirmationLinkInvalid);
    await expect(s.publicRespond.execute({ token: second, answer: 'CONFIRM' })).resolves.toBeDefined();
  });

  it('resending after a decline lets the patient answer again', async () => {
    const { s, appt } = await setup();
    await s.publicRespond.execute({ token: tokenOf((await s.sendLink.execute({ id: appt.id })).confirmationUrl), answer: 'DECLINE' });
    const again = tokenOf((await s.sendLink.execute({ id: appt.id })).confirmationUrl);
    expect((await s.appointments.findById('t-1', appt.id))!.confirmation).toBe('SENT');
    await expect(s.publicRespond.execute({ token: again, answer: 'CONFIRM' })).resolves.toMatchObject({ confirmation: 'CONFIRMED' });
  });

  it('expires at the session start; canceled sessions cannot be answered', async () => {
    const { s, appt } = await setup();
    const token = tokenOf((await s.sendLink.execute({ id: appt.id })).confirmationUrl);
    await s.cancel.execute({ id: appt.id, reason: 'PROFESSIONAL' });
    await expect(s.publicView.execute({ token })).resolves.toMatchObject({ session: 'CANCELED', canRespond: false });
    await expect(s.publicRespond.execute({ token, answer: 'CONFIRM' })).rejects.toBeInstanceOf(ConfirmationClosed);
    s.clock.current = WED_14H;
    await expect(s.publicView.execute({ token })).rejects.toBeInstanceOf(ConfirmationLinkExpired);
  });

  it('issues a short alphanumeric code as the link', async () => {
    const { s, appt } = await setup();
    const { confirmationUrl } = await s.sendLink.execute({ id: appt.id });
    expect(confirmationUrl).toMatch(/^https:\/\/app\.test\/c\/[A-Za-z0-9]{16}$/);
    expect((await s.appointments.findById('t-1', appt.id))!.confirmationTokenId).toBe(tokenOf(confirmationUrl));
  });

  it('rejects unknown codes and garbage', async () => {
    const { s, appt } = await setup();
    await s.sendLink.execute({ id: appt.id });
    await expect(s.publicView.execute({ token: 'garbage' })).rejects.toBeInstanceOf(ConfirmationLinkInvalid);
    await expect(s.publicView.execute({ token: 'AAAAAAAAAAAAAAAA' })).rejects.toBeInstanceOf(ConfirmationLinkInvalid);
  });

  it('still accepts legacy signed links issued before short codes', async () => {
    const { s, appt } = await setup();
    // Simulates a row written before the change: the jti of a signed link is the current token.
    const legacyId = '0b9e3c1e-2d4f-4a8b-9c6d-1e2f3a4b5c6d';
    const a = (await s.appointments.findById('t-1', appt.id))!;
    a.issueConfirmationLink(legacyId, s.clock.now());
    await s.appointments.save(a);

    const legacy = s.links.legacyToken({ appointmentId: appt.id, tenantId: 't-1', tokenId: legacyId }, WED_14H);
    await expect(s.publicView.execute({ token: legacy })).resolves.toMatchObject({ firstName: 'Ana', canRespond: true });

    const forged = s.links.legacyToken({ appointmentId: appt.id, tenantId: 't-1', tokenId: 'guess' }, WED_14H);
    await expect(s.publicView.execute({ token: forged })).rejects.toBeInstanceOf(ConfirmationLinkInvalid);
    const otherTenant = s.links.legacyToken({ appointmentId: appt.id, tenantId: 't-2', tokenId: legacyId }, WED_14H);
    await expect(s.publicView.execute({ token: otherTenant })).rejects.toBeInstanceOf(ConfirmationLinkInvalid);

    await expect(s.publicRespond.execute({ token: legacy, answer: 'CONFIRM' })).resolves.toMatchObject({ confirmation: 'CONFIRMED' });
  });
});
