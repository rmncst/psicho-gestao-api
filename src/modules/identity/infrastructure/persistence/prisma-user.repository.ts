import { Injectable } from '@nestjs/common';
import { Email } from '../../../../shared/domain/value-objects/email.vo';
import { Phone } from '../../../../shared/domain/value-objects/phone.vo';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import { Prisma, type User as UserRow } from '../../../../generated/prisma/client';
import { EmailAlreadyInUse } from '../../domain/errors/identity.errors';
import type { UserRepository } from '../../domain/repositories';
import { User } from '../../domain/user.entity';
import { Crp } from '../../domain/value-objects/crp.vo';

@Injectable()
export class PrismaUserRepository implements UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<User | null> {
    const row = await this.prisma.db.user.findFirst({ where: { id, deletedAt: null } });
    return row ? toDomain(row) : null;
  }

  async findByEmail(email: Email): Promise<User | null> {
    const row = await this.prisma.db.user.findFirst({ where: { email: email.value, deletedAt: null } });
    return row ? toDomain(row) : null;
  }

  async existsByEmail(email: Email): Promise<boolean> {
    return (await this.prisma.db.user.count({ where: { email: email.value } })) > 0;
  }

  async save(user: User): Promise<void> {
    const data = {
      email: user.email.value,
      passwordHash: user.passwordHash,
      name: user.name,
      crp: user.crp?.value ?? null,
      phone: user.phone?.value ?? null,
    };
    try {
      await this.prisma.db.user.upsert({
        where: { id: user.id },
        create: { id: user.id, createdAt: user.createdAt, ...data },
        update: data,
      });
    } catch (e) {
      // Race between existsByEmail() and insert: the unique index is the final guard.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new EmailAlreadyInUse();
      throw e;
    }
  }
}

function toDomain(row: UserRow): User {
  return User.restore({
    id: row.id,
    email: Email.create(row.email),
    passwordHash: row.passwordHash,
    name: row.name,
    crp: row.crp ? Crp.create(row.crp) : null,
    phone: row.phone ? Phone.create(row.phone) : null,
    createdAt: row.createdAt,
  });
}
