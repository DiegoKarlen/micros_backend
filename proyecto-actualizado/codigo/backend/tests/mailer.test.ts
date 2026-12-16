import { describe, expect, it } from 'vitest';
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

  it('sends through SMTP when there is a server', async () => {
    const { logger } = memoryLogger();
    const mailer = createMailer(
      { ...SMTP, SMTP_HOST: '127.0.0.1', SMTP_PORT: 1, SMTP_USER: 'u', SMTP_PASSWORD: 'p' },
      logger,
    );

    await expect(mailer.send(mail)).rejects.toThrow();
  });
});
