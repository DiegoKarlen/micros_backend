import nodemailer, { type Transporter } from 'nodemailer';
import { configuracion } from '../utils/configuracion';
import { registro } from '../utils/registro';

export type Correo = { para: string; asunto: string; texto: string };

// Sin SMTP configurado (desarrollo) y siempre en tests, los correos no salen:
// quedan en el log y en esta bandeja.
const bandejaDeSalida: Correo[] = [];
let transporte: Transporter | null | undefined;

function obtenerTransporte(): Transporter | null {
  if (transporte !== undefined) return transporte;
  const usarSmtp = configuracion.NODE_ENV !== 'test' && Boolean(configuracion.SMTP_HOST);
  transporte = usarSmtp
    ? nodemailer.createTransport({
        host: configuracion.SMTP_HOST,
        port: configuracion.SMTP_PUERTO,
        secure: configuracion.SMTP_SEGURO === 'true',
        auth: configuracion.SMTP_USUARIO
          ? { user: configuracion.SMTP_USUARIO, pass: configuracion.SMTP_CLAVE }
          : undefined,
      })
    : null;
  return transporte;
}

export async function enviarCorreo(correo: Correo): Promise<void> {
  const smtp = obtenerTransporte();
  if (!smtp) {
    bandejaDeSalida.push(correo);
    registro.info('Correo no enviado (sin SMTP)', { para: correo.para, asunto: correo.asunto, texto: correo.texto });
    return;
  }
  await smtp.sendMail({
    from: configuracion.CORREO_REMITENTE,
    to: correo.para,
    subject: correo.asunto,
    text: correo.texto,
  });
}

export const correosEnviados = (): readonly Correo[] => bandejaDeSalida;

export function vaciarBandejaDeSalida() {
  bandejaDeSalida.length = 0;
}
