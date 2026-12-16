import nodemailer from 'nodemailer';
import type { Logger } from './logger';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/** Bandeja en memoria: en desarrollo y en los tests los mails quedan acá, no salen. */
export class MemoryMailer implements Mailer {
  readonly outbox: Mail[] = [];

  async send(mail: Mail): Promise<void> {
    this.outbox.push(mail);
  }

  /** El último mail mandado a esa dirección. */
  lastTo(to: string): Mail | undefined {
    return this.outbox.filter((mail) => mail.to === to).at(-1);
  }
}

export interface SmtpConfig {
  SMTP_HOST?: string | undefined;
  SMTP_PORT: number;
  SMTP_SECURE: boolean;
  SMTP_USER?: string | undefined;
  SMTP_PASSWORD?: string | undefined;
  MAIL_FROM: string;
}

/**
 * Mails por SMTP (nodemailer). Sin SMTP_HOST (solo fuera de producción) los guarda en una bandeja
 * en memoria y lo avisa en el log. En desarrollo (`logBody`) el log trae el texto, para poder usar
 * el link de recuperar contraseña sin servidor de correo.
 */
export function createMailer(config: SmtpConfig, logger: Logger, options: { logBody?: boolean } = {}): Mailer {
  if (!config.SMTP_HOST) {
    const memory = new MemoryMailer();
    return {
      async send(mail) {
        await memory.send(mail);
        logger.info(
          { subject: mail.subject, ...(options.logBody && { text: mail.text }) },
          'mail kept in memory (no SMTP_HOST)',
        );
      },
    };
  }
  const transport = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    ...(config.SMTP_USER && { auth: { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } }),
  });
  return {
    async send(mail) {
      await transport.sendMail({ from: config.MAIL_FROM, ...mail });
    },
  };
}
