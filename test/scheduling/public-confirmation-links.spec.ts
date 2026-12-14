import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { describe, expect, it } from 'vitest';
import { isConfirmationCode, newConfirmationCode } from '../../src/modules/scheduling/domain/confirmation-code';
import { PublicConfirmationLinks } from '../../src/modules/scheduling/infrastructure/adapters/public-confirmation-links';

function build() {
  const config = new ConfigService({
    JWT_ACCESS_SECRET: 'x'.repeat(32),
    APP_URL: 'https://app.exemplo.com.br/',
    CORS_ORIGINS: ['https://app.exemplo.com.br', 'https://clinica.outro.com.br'],
  });
  return new PublicConfirmationLinks(new JwtService(), config as never);
}

describe('confirmation code', () => {
  it('is 16 alphanumeric chars and unique', () => {
    const codes = new Set(Array.from({ length: 1000 }, newConfirmationCode));
    expect(codes.size).toBe(1000);
    for (const c of codes) expect(isConfirmationCode(c)).toBe(true);
    expect(isConfirmationCode('eyJhbGci.eyJzdWIi.sig')).toBe(false);
  });
});

describe('PublicConfirmationLinks', () => {
  it('uses the request origin when it is an allowed one', () => {
    expect(build().url('Ab12Cd34Ef56Gh78', 'https://clinica.outro.com.br')).toBe('https://clinica.outro.com.br/c/Ab12Cd34Ef56Gh78');
  });

  it('falls back to APP_URL without an origin or with an unknown one', () => {
    const links = build();
    expect(links.url('Ab12Cd34Ef56Gh78')).toBe('https://app.exemplo.com.br/c/Ab12Cd34Ef56Gh78');
    expect(links.url('Ab12Cd34Ef56Gh78', 'https://evil.example')).toBe('https://app.exemplo.com.br/c/Ab12Cd34Ef56Gh78');
    expect(links.url('Ab12Cd34Ef56Gh78', 'null')).toBe('https://app.exemplo.com.br/c/Ab12Cd34Ef56Gh78');
  });

  it('rejects garbage as a legacy link', async () => {
    await expect(build().verifyLegacy('a.b.c')).resolves.toEqual({ status: 'invalid' });
  });
});
