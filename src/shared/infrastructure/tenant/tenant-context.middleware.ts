import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { AlsTenantContext } from './als-tenant-context';

@Injectable()
export class TenantContextMiddleware implements NestMiddleware {
  constructor(private readonly ctx: AlsTenantContext) {}

  use(req: Request, _res: Response, next: NextFunction): void {
    this.ctx.runScope(next, { ip: req.ip });
  }
}
