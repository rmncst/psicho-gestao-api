import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../config/env';
import { SendDueRemindersUseCase } from '../application/use-cases/send-due-reminders.use-case';

/**
 * RF23 — runs the reminder job every REMINDER_INTERVAL_SECONDS when REMINDERS_ENABLED=true.
 * In-process timer (no Redis needed); multi-instance safe because reminders are claimed atomically.
 */
@Injectable()
export class ReminderScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ReminderScheduler.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly job: SendDueRemindersUseCase,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.get('REMINDERS_ENABLED', { infer: true })) return;
    const everyMs = this.config.get('REMINDER_INTERVAL_SECONDS', { infer: true }) * 1000;
    this.timer = setInterval(() => void this.tick(), everyMs);
    this.timer.unref();
    this.logger.log(`Automatic reminders on (every ${everyMs / 1000}s, ${this.config.get('REMINDER_LEAD_HOURS', { infer: true })}h ahead)`);
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const r = await this.job.execute();
      if (r.sent || r.failed) this.logger.log(r, 'Reminder run');
    } catch (err) {
      this.logger.error({ err }, 'Reminder run failed');
    } finally {
      this.running = false;
    }
  }
}
