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
  email: string;
  telefono?: string | null;
  rol: RolMembresia;
  invitadoPor: { id: string; nombre: string; apellido: string };
  // solo rol padre
  pasajeroId?: string | null;
  parentesco?: string | null;
};

/**
 * Crea la invitación y manda el email con el link. El token en claro viaja solo en el
 * email; en la base queda su sha256. Lo usan el alta de empresa (responsable),
 * conductores y padres.
 */
export async function crearYEnviarInvitacion(datos: DatosInvitacion) {
  const prisma = obtenerPrisma();
  const empresa = await prisma.empresa.findUniqueOrThrow({ where: { id: datos.empresaId } });
  if (empresa.estado !== 'activa') throw new ErrorHttp(409, 'La empresa no está activa', 'EMPRESA_INACTIVA');

  const token = generarToken();
  const invitacion = await prisma.invitacion.create({
    data: {
      empresaId: datos.empresaId,
      email: datos.email,
      telefono: datos.telefono ?? null,
      rol: datos.rol,
      token: hashearToken(token),
      invitadoPorId: datos.invitadoPor.id,
      pasajeroId: datos.rol === 'padre' ? (datos.pasajeroId ?? null) : null,
      parentesco: datos.rol === 'padre' ? (datos.parentesco ?? null) : null,
      venceEn: new Date(Date.now() + DIAS_VIGENCIA_INVITACION * DIA_MS),
    },
  });

  const link = `${configuracion.FRONTEND_URL}/invitacion?token=${encodeURIComponent(token)}`;
  await enviarCorreo({
    para: datos.email,
    asunto: `Te invitaron a ${empresa.razonSocial}`,
    texto:
      `${datos.invitadoPor.nombre} ${datos.invitadoPor.apellido} te invitó a sumarte a ${empresa.razonSocial} ` +
      `como ${NOMBRES_ROL[datos.rol]}.\n\nPara aceptar entrá a este link (vence en ${DIAS_VIGENCIA_INVITACION} días):\n${link}`,
  });

  return invitacion;
}

export const datosInvitacion = (invitacion: {
  id: string;
  email: string | null;
  telefono: string | null;
  rol: RolMembresia;
  pasajeroId: string | null;
  venceEn: Date;
  aceptadaEn: Date | null;
  creadaEn: Date;
}) => ({
  id: invitacion.id,
  email: invitacion.email,
  telefono: invitacion.telefono,
  rol: invitacion.rol,
  pasajeroId: invitacion.pasajeroId,
  venceEn: invitacion.venceEn,
  aceptadaEn: invitacion.aceptadaEn,
  creadaEn: invitacion.creadaEn,
  vencida: !invitacion.aceptadaEn && invitacion.venceEn <= new Date(),
});
