import type { Prisma } from '../generated/prisma/client';
import type { RolMembresia } from '../generated/prisma/enums';
import { enviarCorreo } from './correoService';
import { configuracion } from '../utils/configuracion';
import { ErrorHttp } from '../utils/errores';
import { obtenerPrisma } from '../utils/prisma';
import { generarToken, hashearToken } from '../utils/tokens';

export const DIAS_VIGENCIA_INVITACION = 7;
const DIA_MS = 24 * 60 * 60 * 1000;

const NOMBRES_ROL: Record<RolMembresia, string> = {
  empresa: 'administrador de la empresa',
  conductor: 'conductor',
  padre: 'padre, madre o tutor',
};

type DatosInvitacion = {
  empresaId: string;
  // Cómo se llama (para mostrarla mientras no acepta)
  nombre?: string | null;
  // Sin email, la invitación se comparte con el link (WhatsApp) y el email se pide al aceptarla
  email?: string | null;
  telefono?: string | null;
  rol: RolMembresia;
  invitadoPor: { id: string; nombre: string; apellido: string };
  // solo rol padre
  pasajeroId?: string | null;
  parentesco?: string | null;
  // solo rol conductor: queda como chofer habitual de esta camioneta
  camionetaId?: string | null;
};

export const linkDeInvitacion = (token: string) => `${configuracion.FRONTEND_URL}/invitacion?token=${encodeURIComponent(token)}`;

/**
 * Guarda la invitación y devuelve el link para compartirla. El token en claro solo está en el
 * link; en la base queda su sha256. Recibe el cliente (o la transacción) donde crearla.
 */
export async function guardarInvitacion(prisma: Prisma.TransactionClient, datos: DatosInvitacion) {
  const token = generarToken();
  const invitacion = await prisma.invitacion.create({
    data: {
      empresaId: datos.empresaId,
      nombre: datos.nombre ?? null,
      email: datos.email ?? null,
      telefono: datos.telefono ?? null,
      rol: datos.rol,
      token: hashearToken(token),
      invitadoPorId: datos.invitadoPor.id,
      pasajeroId: datos.rol === 'padre' ? (datos.pasajeroId ?? null) : null,
      parentesco: datos.rol === 'padre' ? (datos.parentesco ?? null) : null,
      camionetaId: datos.rol === 'conductor' ? (datos.camionetaId ?? null) : null,
      venceEn: new Date(Date.now() + DIAS_VIGENCIA_INVITACION * DIA_MS),
    },
  });
  return { invitacion, link: linkDeInvitacion(token) };
}

// El email con el link (si la invitación tiene email)
export async function mandarEmailDeInvitacion(
  datos: Pick<DatosInvitacion, 'email' | 'rol' | 'invitadoPor'>,
  razonSocial: string,
  link: string,
) {
  if (!datos.email) return;
  await enviarCorreo({
    para: datos.email,
    asunto: `Te invitaron a ${razonSocial}`,
    texto:
      `${datos.invitadoPor.nombre} ${datos.invitadoPor.apellido} te invitó a sumarte a ${razonSocial} ` +
      `como ${NOMBRES_ROL[datos.rol]}.

Para aceptar entrá a este link (vence en ${DIAS_VIGENCIA_INVITACION} días):
${link}`,
  });
}

/**
 * Crea la invitación, manda el email (si tiene) y la devuelve con el link para compartir por
 * WhatsApp. Lo usan el alta de empresa (responsable), conductores y padres.
 */
export async function crearYEnviarInvitacion(datos: DatosInvitacion) {
  const prisma = obtenerPrisma();
  const empresa = await prisma.empresa.findUniqueOrThrow({ where: { id: datos.empresaId } });
  if (empresa.estado !== 'activa') throw new ErrorHttp(409, 'La empresa no está activa', 'EMPRESA_INACTIVA');

  const { invitacion, link } = await guardarInvitacion(prisma, datos);
  await mandarEmailDeInvitacion(datos, empresa.razonSocial, link);
  return { ...invitacion, link };
}

export const datosInvitacion = (invitacion: {
  id: string;
  nombre?: string | null;
  email: string | null;
  telefono: string | null;
  rol: RolMembresia;
  pasajeroId: string | null;
  venceEn: Date;
  aceptadaEn: Date | null;
  creadaEn: Date;
}) => ({
  id: invitacion.id,
  nombre: invitacion.nombre ?? null,
  email: invitacion.email,
  telefono: invitacion.telefono,
  rol: invitacion.rol,
  pasajeroId: invitacion.pasajeroId,
  venceEn: invitacion.venceEn,
  aceptadaEn: invitacion.aceptadaEn,
  creadaEn: invitacion.creadaEn,
  vencida: !invitacion.aceptadaEn && invitacion.venceEn <= new Date(),
});
