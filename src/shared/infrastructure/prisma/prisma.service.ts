import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Prisma } from '../../../generated/prisma/client';
import type { Env } from '../../../config/env';

export type PrismaTx = Prisma.TransactionClient;

/**
 * Wraps PrismaClient (composition, not inheritance: Prisma 7 model delegates are not
 * reachable through a subclass `this`). Repositories must always go through `db`, so
 * they transparently join a transaction opened by the UnitOfWork.
 */
@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  readonly client: PrismaClient;
  private readonly txStorage = new AsyncLocalStorage<PrismaTx>();

  constructor(config: ConfigService<Env, true>) {
    this.client = new PrismaClient({
      adapter: new PrismaPg({ connectionString: config.get('DATABASE_URL', { infer: true }) }),
    });
  }

  /** The active transaction if any, otherwise the root client. */
  get db(): PrismaTx {
    return this.txStorage.getStore() ?? this.client;
  }

  async inTransaction<T>(work: () => Promise<T>): Promise<T> {
    if (this.txStorage.getStore()) return work(); // already inside a transaction: join it
    return this.client.$transaction((tx) => this.txStorage.run(tx, work));
  }

  async onModuleInit(): Promise<void> {
    await this.client.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.$disconnect();
  }
}
