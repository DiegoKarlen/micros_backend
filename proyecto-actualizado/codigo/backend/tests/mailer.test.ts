import nodemailer from 'nodemailer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { systemClock } from '../src/lib/clock';
import { createMailer, MemoryMailer } from '../src/lib/mailer';
import { memoryLogger } from './helpers/app';

const SMTP = { SMTP_PORT: 587, SMTP_SECURE: false, MAIL_FROM: 'MICROS <no-reply@micros.test>' };
const mail = { to: 'ana@test.local', subject: 'Hola', text: 'link secreto' };

describe('mailer', () => {
  it('keeps the mails in memory', async () => {
    const mailer = new MemoryMailer();
    await mailer.send(mail);
    await mailer.send({ ...mail, subject: 'Segundo' });

    expect(mailer.outbox).toHaveLength(2);
    expect(mailer.lastTo('ana@test.local')?.subject).toBe('Segundo');
    expect(mailer.lastTo('otro@test.local')).toBeUndefined();
  });

  it('[RNF-10] without a mail server, logs only the subject', async () => {
    const { logger, lines } = memoryLogger();
    await createMailer(SMTP, logger).send(mail);

    expect(lines[0]).toMatchObject({ subject: 'Hola', msg: 'mail kept in memory (no SMTP_HOST)' });
    expect(JSON.stringify(lines)).not.toContain('link secreto');
  });

  it('in development, logs the text so the link can be used without a mail server', async () => {
    const { logger, lines } = memoryLogger();
    await createMailer(SMTP, logger, { logBody: true }).send(mail);

    expect(lines[0]?.text).toBe('link secreto');
  });

  afterEach(() => vi.restoreAllMocks());

  it('[RNF-10] with a mail server, sends from MAIL_FROM with the SMTP settings', async () => {
    const sendMail = vi.fn(async () => ({}));
    const createTransport = vi
      .spyOn(nodemailer, 'createTransport')
      .mockReturnValue({ sendMail } as unknown as ReturnType<typeof nodemailer.createTransport>);
    const { logger } = memoryLogger();

    await createMailer({ ...SMTP, SMTP_HOST: 'smtp.test', SMTP_USER: 'u', SMTP_PASSWORD: 'p' }, logger).send(mail);
    expect(createTransport).toHaveBeenLastCalledWith({
      host: 'smtp.test',
      port: 587,
      secure: false,
      auth: { user: 'u', pass: 'p' },
    });
    expect(sendMail).toHaveBeenCalledWith({ from: 'MICROS <no-reply@micros.test>', ...mail });

    // Sin usuario, sin autenticación.
    await createMailer({ ...SMTP, SMTP_HOST: 'smtp.test' }, logger).send(mail);
    expect(createTransport).toHaveBeenLastCalledWith({ host: 'smtp.test', port: 587, secure: false });
  });

  it('sends through SMTP when there is a server', async () => {
    const { logger } = memoryLogger();
    const mailer = createMailer(
      { ...SMTP, SMTP_HOST: '127.0.0.1', SMTP_PORT: 1, SMTP_USER: 'u', SMTP_PASSWORD: 'p' },
      logger,
    );

    await expect(mailer.send(mail)).rejects.toThrow();
  });
});

describe('clock', () => {
  it('the system clock gives the current time', () => {
    const before = Date.now();
    const now = systemClock().getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});
