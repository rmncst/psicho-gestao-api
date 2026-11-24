import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import { KeyWrapper } from './key-wrapper';

const VERSION = 1;

/**
 * RNF07 — AES-256-GCM with one data key per tenant (created on first use, stored wrapped).
 * Blob: version(1) | iv(12) | tag(16) | ciphertext. The AAD binds a ciphertext to its record
 * (e.g. "session_note:<id>"), so blobs cannot be swapped between rows or tenants.
 * Unwrapped keys are kept in process memory only; plaintext is never cached.
 */
@Injectable()
export class ClinicalCipher {
  private readonly keys = new Map<string, Promise<Buffer>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly wrapper: KeyWrapper,
  ) {}

  async encrypt(tenantId: string, plaintext: string, aad: string): Promise<Uint8Array<ArrayBuffer>> {
    const key = await this.dataKey(tenantId);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(`${tenantId}:${aad}`));
    const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return new Uint8Array(Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), ct]));
  }

  async decrypt(tenantId: string, blob: Uint8Array, aad: string): Promise<string> {
    const buf = Buffer.from(blob);
    if (buf[0] !== VERSION) throw new Error('Unsupported clinical ciphertext version');
    const key = await this.dataKey(tenantId);
    const decipher = createDecipheriv('aes-256-gcm', key, buf.subarray(1, 13));
    decipher.setAAD(Buffer.from(`${tenantId}:${aad}`));
    decipher.setAuthTag(buf.subarray(13, 29));
    return Buffer.concat([decipher.update(buf.subarray(29)), decipher.final()]).toString('utf8');
  }

  private dataKey(tenantId: string): Promise<Buffer> {
    let key = this.keys.get(tenantId);
    if (!key) {
      key = this.loadOrCreate(tenantId);
      key.catch(() => this.keys.delete(tenantId));
      this.keys.set(tenantId, key);
    }
    return key;
  }

  private async loadOrCreate(tenantId: string): Promise<Buffer> {
    // Uses the root client (not the request transaction) so a rollback never loses a key in use.
    const db = this.prisma.client;
    const existing = await db.tenantKey.findUnique({ where: { tenantId } });
    if (existing) return this.wrapper.unwrap(Buffer.from(existing.wrappedKey), tenantId);
    const wrappedKey = new Uint8Array(await this.wrapper.wrap(randomBytes(32), tenantId));
    await db.tenantKey.createMany({ data: [{ tenantId, wrappedKey }], skipDuplicates: true }); // concurrent first use: one wins
    const stored = await db.tenantKey.findUniqueOrThrow({ where: { tenantId } });
    return this.wrapper.unwrap(Buffer.from(stored.wrappedKey), tenantId);
  }
}
