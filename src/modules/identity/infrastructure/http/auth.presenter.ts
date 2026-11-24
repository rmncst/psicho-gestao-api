import type { Tenant } from '../../domain/tenant.entity';
import type { User } from '../../domain/user.entity';

export const presentUser = (u: User) => ({
  id: u.id,
  name: u.name,
  email: u.email.value,
  crp: u.crp?.value ?? null,
  phone: u.phone?.value ?? null,
});

export const presentTenant = (t: Tenant) => ({ id: t.id, name: t.name, timezone: t.timezone });
