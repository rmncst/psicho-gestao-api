/**
 * Development seed: creates the initial psychologist account (User + Tenant + OWNER membership),
 * mirroring RegisterAccountUseCase so the user can log in right away.
 * Idempotent: re-running it does nothing if the user already exists.
 *
 * Run with: pnpm db:seed
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { Argon2PasswordHasher } from '../src/modules/identity/infrastructure/adapters/argon2-password-hasher';
import { newId } from '../src/shared/domain/unique-id';

const INITIAL_USER = {
  name: 'Ramon Costa',
  email: 'rmncst16@gmail.com',
  password: 'p44sw0rd',
};

async function main(): Promise<void> {
  const url = process.env['DATABASE_URL'];
  if (!url) throw new Error('DATABASE_URL is not set');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

  try {
    const email = INITIAL_USER.email.trim().toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      console.log(`Seed: user ${email} already exists, skipping.`);
      return;
    }

    const passwordHash = await new Argon2PasswordHasher().hash(INITIAL_USER.password);
    const userId = newId();
    const tenantId = newId();

    await prisma.$transaction([
      prisma.user.create({ data: { id: userId, email, passwordHash, name: INITIAL_USER.name } }),
      prisma.tenant.create({ data: { id: tenantId, name: `Consultório ${INITIAL_USER.name}` } }),
      prisma.membership.create({ data: { id: newId(), tenantId, userId, role: 'OWNER' } }),
    ]);

    console.log(`Seed: created user ${email} with tenant "Consultório ${INITIAL_USER.name}".`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
