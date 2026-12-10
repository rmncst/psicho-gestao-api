import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import { Logger } from 'nestjs-pino';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { API_PREFIX, APP_NAME } from './config/app.constants';
import type { Env } from './config/env';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  app.useLogger(app.get(Logger));
  // Behind Nginx on the same host: trust X-Forwarded-* only from loopback, so req.ip
  // (throttling, audit trail) is the real client IP and can't be spoofed by clients.
  app.set('trust proxy', 'loopback');
  // Behind a managed edge (e.g. DigitalOcean App Platform), the edge overwrites this header
  // with the real client IP; registered before any module middleware reads req.ip.
  const clientIpHeader = config.get('CLIENT_IP_HEADER', { infer: true });
  if (clientIpHeader) {
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const ip = req.headers[clientIpHeader];
      if (typeof ip === 'string' && ip.trim()) Object.defineProperty(req, 'ip', { value: ip.trim(), configurable: true });
      next();
    });
  }
  app.setGlobalPrefix(API_PREFIX);
  app.use(cookieParser());
  app.enableCors({ origin: config.get('CORS_ORIGINS', { infer: true }), credentials: true });
  app.enableShutdownHooks();

  if (config.get('NODE_ENV', { infer: true }) !== 'production') {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle(`${APP_NAME} API`)
        .setVersion('1')
        .addBearerAuth()
        .addCookieAuth('pg_refresh')
        .build(),
    );
    SwaggerModule.setup(`${API_PREFIX}/docs`, app, cleanupOpenApiDoc(document), {
      jsonDocumentUrl: `${API_PREFIX}/openapi.json`,
    });
  }

  await app.listen(config.get('PORT', { infer: true }));
}

void bootstrap();
