import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../../config/env';

/**
 * Wraps/unwraps per-tenant data keys (envelope encryption). This is the seam for a cloud KMS
 * (AWS KMS Encrypt/Decrypt with EncryptionContext = tenantId); the local implementation uses a
 * master key from CLINICAL_MASTER_KEY.
 */
export abstract class KeyWrapper {
  abstract wrap(dataKey: Buffer, tenantId: string): Promise<Buffer>;
  abstract unwrap(wrapped: Buffer, tenantId: string): Promise<Buffer>;
}

/** AES-256-GCM key wrap: iv(12) | tag(16) | ciphertext(32). AAD = tenantId. */
@Injectable()
export class LocalKeyWrapper extends KeyWrapper {
  private readonly logger = new Logger(LocalKeyWrapper.name);
  private readonly masterKey: Buffer;

  constructor(config: ConfigService<Env, true>) {
    super();
    const configured = config.get('CLINICAL_MASTER_KEY', { infer: true });
    if (configured) {
      this.masterKey = Buffer.from(configured, 'base64');
    } else {
      // Env validation requires the key in production; dev/test derive a stable one.
      this.logger.warn('CLINICAL_MASTER_KEY not set: using a key derived from JWT_ACCESS_SECRET (dev/test only)');
      this.masterKey = createHash('sha256').update(`psichogestao:dev-clinical-master:${config.get('JWT_ACCESS_SECRET', { infer: true })}`).digest();
    }
  }

  async wrap(dataKey: Buffer, tenantId: string): Promise<Buffer> {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.masterKey, iv);
    cipher.setAAD(Buffer.from(tenantId));
    const ct = Buffer.concat([cipher.update(dataKey), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), ct]);
  }

  async unwrap(wrapped: Buffer, tenantId: string): Promise<Buffer> {
    const decipher = createDecipheriv('aes-256-gcm', this.masterKey, wrapped.subarray(0, 12));
    decipher.setAAD(Buffer.from(tenantId));
    decipher.setAuthTag(wrapped.subarray(12, 28));
    return Buffer.concat([decipher.update(wrapped.subarray(28)), decipher.final()]);
  }
}
