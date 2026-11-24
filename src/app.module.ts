import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { ZodSerializerInterceptor, ZodValidationPipe } from 'nestjs-zod';
import { LoggerModule } from 'nestjs-pino';
import { validateEnv, type Env } from './config/env';
import { IdentityModule } from './modules/identity/infrastructure/identity.module';
import { PatientsModule } from './modules/patients/infrastructure/patients.module';
import { SchedulingModule } from './modules/scheduling/infrastructure/scheduling.module';
import { ClinicalRecordsModule } from './modules/clinical-records/infrastructure/clinical-records.module';
import { BillingModule } from './modules/billing/infrastructure/billing.module';
import { DashboardModule } from './modules/dashboard/infrastructure/dashboard.module';
import { JwtAuthGuard } from './shared/infrastructure/auth/jwt-auth.guard';
import { DomainErrorFilter } from './shared/infrastructure/http/domain-error.filter';
import { SharedModule } from './shared/infrastructure/shared.module';
import { TenantContextMiddleware } from './shared/infrastructure/tenant/tenant-context.middleware';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        pinoHttp: {
          level: config.get('NODE_ENV', { infer: true }) === 'production' ? 'info' : 'debug',
          transport: config.get('NODE_ENV', { infer: true }) === 'development' ? { target: 'pino-pretty' } : undefined,
          serializers: {
            // Public confirmation links carry a bearer token in the path (/public/confirmations/<jwt>).
            req: (req: { url?: string; params?: Record<string, unknown> }) => {
              if (req.url?.includes('/public/confirmations/')) {
                return { ...req, url: req.url.replace(/(\/public\/confirmations\/)[^/?#]+/, '$1[redacted]'), params: undefined };
              }
              return req;
            },
          },
          // CONTEXT §14.3: never log credentials, tokens or personal data.
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'res.headers["set-cookie"]',
              'req.body.password',
              'req.body.email',
              'req.body.phone',
              'req.body.cpf',
              'req.body.birthDate',
              'req.body.address',
              'req.body.guardian',
              'req.body.emergencyContact',
              'req.body.newPatient',
              'req.query.search',
              // Clinical content (CONTEXT §14.2) and payment notes.
              'req.body.content',
              'req.body.notes',
            ],
            censor: '[redacted]',
          },
        },
      }),
    }),
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        secret: config.get('JWT_ACCESS_SECRET', { infer: true }),
        signOptions: { expiresIn: config.get('JWT_ACCESS_TTL_SECONDS', { infer: true }), algorithm: 'HS256' },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 100 }]),
    SharedModule,
    IdentityModule,
    PatientsModule,
    SchedulingModule,
    ClinicalRecordsModule,
    BillingModule,
    DashboardModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor },
    { provide: APP_FILTER, useClass: DomainErrorFilter },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TenantContextMiddleware).forRoutes('*path');
  }
}
