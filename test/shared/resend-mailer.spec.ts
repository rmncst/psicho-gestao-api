import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResendMailer } from '../../src/shared/infrastructure/mail/resend-mailer';

const FROM = 'PsichoGestão <nao-responda@psichogestao.com.br>';

function mockFetch(response: Response) {
  const fn = vi.fn<typeof fetch>().mockResolvedValue(response);
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('ResendMailer', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('posts the message to the Resend API', async () => {
    const fetchMock = mockFetch(new Response(JSON.stringify({ id: 'abc' }), { status: 200 }));
    const mailer = new ResendMailer('re_test', FROM, 'https://api.resend.test/');

    await mailer.send({ to: 'ana@email.com', subject: 'Olá', text: 'texto', html: '<p>texto</p>' });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.resend.test/emails');
    expect(init?.method).toBe('POST');
    expect((init?.headers as Record<string, string>).authorization).toBe('Bearer re_test');
    expect(JSON.parse(init?.body as string)).toEqual({
      from: FROM,
      to: ['ana@email.com'],
      subject: 'Olá',
      text: 'texto',
      html: '<p>texto</p>',
    });
  });

  it('omits html when absent', async () => {
    const fetchMock = mockFetch(new Response('{}', { status: 200 }));
    await new ResendMailer('re_test', FROM).send({ to: 'ana@email.com', subject: 'Olá', text: 'texto' });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.resend.com/emails');
    expect(JSON.parse(init?.body as string)).not.toHaveProperty('html');
  });

  it('throws on API errors without leaking the recipient', async () => {
    mockFetch(new Response(JSON.stringify({ name: 'validation_error', message: 'domain not verified' }), { status: 403 }));
    const send = new ResendMailer('re_test', FROM).send({ to: 'ana@email.com', subject: 'Olá', text: 'texto' });

    await expect(send).rejects.toThrow('Resend API 403 (validation_error: domain not verified)');
    await expect(send).rejects.not.toThrow(/ana@email\.com/);
  });
});
