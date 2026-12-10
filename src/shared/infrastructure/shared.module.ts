import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { AUDIT_TRAIL } from '../application/ports/audit-trail.port';
import { CLOCK } from '../application/ports/clock.port';
import { EVENT_BUS, EVENT_SUBSCRIBER } from '../application/ports/event-bus.port';
import { MAILER } from '../application/ports/mailer.port';
import { TENANT_CONTEXT } from '../application/ports/tenant-context.port';
import { UNIT_OF_WORK } from '../application/ports/unit-of-work.port';
import { PrismaAuditTrail } from './audit/prisma-audit-trail';
import { SystemClock } from './clock/system-clock';
import { OutboxEventBus } from './events/outbox-event-bus';
import { HealthController } from './http/health.controller';
import { LogMailer } from './mail/log-mailer';
import { SmtpMailer } from './mail/smtp-mailer';
import { PrismaUnitOfWork } from './prisma/prisma-unit-of-work';
import { PrismaService } from './prisma/prisma.service';
import { AlsTenantContext } from './tenant/als-tenant-context';

@Global()
@Module({
  controllers: [HealthController],
  providers: [
    PrismaService,
    AlsTenantContext,
    { provide: TENANT_CONTEXT, useExisting: AlsTenantContext },
    { provide: CLOCK, useClass: SystemClock },
    { provide: UNIT_OF_WORK, useClass: PrismaUnitOfWork },
    OutboxEventBus,
    { provide: AUDIT_TRAIL, useClass: PrismaAuditTrail },
    { provide: EVENT_BUS, useExisting: OutboxEventBus },
    { provide: EVENT_SUBSCRIBER, useExisting: OutboxEventBus },
    {
      provide: MAILER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const smtpUrl = config.get('SMTP_URL', { infer: true });
        return smtpUrl ? new SmtpMailer(smtpUrl, config.get('MAIL_FROM', { infer: true })) : new LogMailer();
      },
    },
  ],
  exports: [PrismaService, AlsTenantContext, TENANT_CONTEXT, CLOCK, UNIT_OF_WORK, MAILER, EVENT_BUS, EVENT_SUBSCRIBER, AUDIT_TRAIL],
})
export class SharedModule {}
