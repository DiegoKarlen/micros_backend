import { configuracion } from '../utils/configuracion';
import { obtenerPrisma } from '../utils/prisma';
import { registro } from '../utils/registro';

/**
 * Notificaciones push por el servicio de Expo (https://exp.host/--/api/v2/push/send), que
 * las reparte a Firebase (Android) y APNs (iOS). Se mandan de a 100. Un token que Expo
 * informa como `DeviceNotRegistered` (desinstalaron la app) se borra.
 * En tests no sale nada: queda en la bandeja (`pushEnviados()`).
 */

export type Push = { para: string; titulo: string; texto: string; datos?: Record<string, unknown> };

const URL_EXPO = 'https://exp.host/--/api/v2/push/send';
const POR_PEDIDO = 100;
// Canal de Android que crea la app (src/avisos/avisos.ts)
const CANAL_ANDROID = 'default';

const bandejaDeSalida: Push[] = [];
export const pushEnviados = (): readonly Push[] => bandejaDeSalida;
export const vaciarPushEnviados = () => {
  bandejaDeSalida.length = 0;
};

type Ticket = { status: 'ok' | 'error'; message?: string; details?: { error?: string } };

// Token de Expo: ExponentPushToken[...] o ExpoPushToken[...]
export const esTokenExpo = (token: string) => /^Expo(nent)?PushToken\[.+\]$/.test(token);

export async function enviarPush(avisos: Push[]): Promise<void> {
  const validos = avisos.filter((aviso) => esTokenExpo(aviso.para));
  if (!validos.length) return;
  if (configuracion.NODE_ENV === 'test') {
    bandejaDeSalida.push(...validos);
    return;
  }

  for (let i = 0; i < validos.length; i += POR_PEDIDO) {
    const lote = validos.slice(i, i + POR_PEDIDO);
    try {
      const respuesta = await fetch(URL_EXPO, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          ...(configuracion.EXPO_ACCESS_TOKEN ? { authorization: `Bearer ${configuracion.EXPO_ACCESS_TOKEN}` } : {}),
        },
        body: JSON.stringify(
          lote.map((aviso) => ({
            to: aviso.para,
            title: aviso.titulo,
            body: aviso.texto,
            data: aviso.datos ?? {},
            sound: 'default',
            priority: 'high',
            channelId: CANAL_ANDROID,
          })),
        ),
      });
      if (!respuesta.ok) {
        registro.advertencia('Push rechazado por Expo', { status: respuesta.status, cuerpo: (await respuesta.text()).slice(0, 500) });
        continue;
      }
      const { data: tickets = [] } = (await respuesta.json()) as { data?: Ticket[] };
      const vencidos = lote.filter((_, indice) => tickets[indice]?.details?.error === 'DeviceNotRegistered').map((a) => a.para);
      if (vencidos.length) await obtenerPrisma().dispositivo.deleteMany({ where: { tokenPush: { in: vencidos } } });
      const errores = tickets.filter((t) => t.status === 'error' && t.details?.error !== 'DeviceNotRegistered');
      if (errores.length) registro.advertencia('Push con errores', { errores: errores.slice(0, 5) });
    } catch (error) {
      registro.advertencia('No se pudo mandar el push', { error: (error as Error).message });
    }
  }
}
