import { describe, expect, it } from 'vitest';
import type { ReminderMessage, ReminderSender } from '../../src/modules/scheduling/application/ports/reminder-sender.port';
import { SendDueRemindersUseCase } from '../../src/modules/scheduling/application/use-cases/send-due-reminders.use-case';
import { buildScheduling } from './fakes';

class FakeSender implements ReminderSender {
  sent: ReminderMessage[] = [];
  failNext = false;
  constructor(public enabled = true) {}
  async send(m: ReminderMessage) {
    if (this.failNext) { this.failNext = false; throw new Error('HTTP 500'); }
    this.sent.push(m);
  }
}

async function setup(enabled = true) {
  const s = buildScheduling(); // now = Tue 2026-11-24 09:00 São Paulo
  const sender = new FakeSender(enabled);
  const job = new SendDueRemindersUseCase(s.appointments, sender, s.clock, 24, s.sendLink);
  const book = async (iso: string, patientId = 'p-1') =>
    (await s.schedule.execute({ patientId, startsAt: new Date(iso), modality: 'ONLINE' })).appointments[0]!;
  return { s, sender, job, book };
}

describe('Automatic reminders (RF23)', () => {
  it('reminds sessions within the lead time once, with a fresh confirmation link and no clinical data', async () => {
    const { s, sender, job, book } = await setup();
    const soon = await book('2026-11-25T08:00:00-03:00');
    await book('2026-11-26T10:00:00-03:00'); // beyond 24h

    expect(await job.execute()).toEqual({ sent: 1, skipped: 0, failed: 0 });
    expect(sender.sent[0]).toEqual({
      to: '+5511999990000', firstName: 'Ana', date: 'quarta-feira, 25 de novembro', time: '08:00', modality: 'online',
      link: expect.stringMatching(/^https:\/\/app\.test\/c\//),
    });
    expect((await s.appointments.findById('t-1', soon.id))!.confirmation).toBe('SENT');

    expect(await job.execute()).toEqual({ sent: 0, skipped: 0, failed: 0 }); // not twice
  });

  it('skips confirmed/declined sessions and tenants without the opt-in; does nothing when disabled', async () => {
    const { s, sender, job, book } = await setup();
    const a = await book('2026-11-25T08:00:00-03:00');
    await s.status.execute({ id: a.id, action: 'confirm' });
    s.appointments.autoReminderTenants.clear();
    await book('2026-11-25T10:00:00-03:00', 'p-2');
    expect((await job.execute()).sent).toBe(0);

    const off = await setup(false);
    await off.book('2026-11-25T08:00:00-03:00');
    expect(await off.job.execute()).toEqual({ sent: 0, skipped: 0, failed: 0 });
    expect(sender.sent).toHaveLength(0);
  });

  it('a failed delivery is released and retried on the next run', async () => {
    const { sender, job, book } = await setup();
    await book('2026-11-25T08:00:00-03:00');
    sender.failNext = true;
    expect(await job.execute()).toEqual({ sent: 0, skipped: 0, failed: 1 });
    expect(await job.execute()).toEqual({ sent: 1, skipped: 0, failed: 0 });
  });
});
