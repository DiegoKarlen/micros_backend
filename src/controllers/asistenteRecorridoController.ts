import type { Request, Response } from 'express';
import { z } from 'zod';
import { TipoDestino } from '../generated/prisma/enums';
import { guardarInvitacion, mandarEmailDeInvitacion } from '../services/invitacionService';
import { ErrorHttp, noAutenticado } from '../utils/errores';
import { esquemaDiasSemana, esquemaEmail, esquemaHora, esquemaId, esquemaLatitud, esquemaLongitud, esquemaTelefono, esquemaTextoOpcional } from '../utils/esquemas';
import { obtenerPrisma } from '../utils/prisma';
import { esquemaCamioneta, verificarConductor } from './camionetasController';

/**
 * Asistente de recorridos: en un solo paso arma la ida y la vuelta de un grupo de chicos.
 * Crea (si hacen falta) el destino y la camioneta, los dos recorridos con sus paradas en el orden
 * que mandó la web (la ida; la vuelta es al revés), los pasajeros asignados a su parada y las
 * invitaciones de los padres y del chofer, que vuelven con su link para mandar por WhatsApp.
 * Todo o nada: si algo falla no queda nada a medias. Usa las mismas tablas que las pantallas de
 * siempre, así que lo creado se edita ahí.
 */

const esquemaContacto = z
  .object({
    nombre: z.string().trim().min(1).max(100),
    telefono: esquemaTelefono.optional(),
    email: esquemaEmail.optional(),
    parentesco: esquemaTextoOpcional(50),
  })
  .refine((c) => c.telefono || c.email, { message: 'Indicá el celular o el email', path: ['telefono'] });

export const esquemaAsistenteRecorrido = z
  .object({
    // Uno de los destinos de la empresa o uno nuevo (elegido en el buscador, con su ubicación)
    destino: z.union([
      z.object({ id: esquemaId }),
      z.object({
        nombre: z.string().trim().min(2).max(150),
        tipo: z.enum(TipoDestino),
        direccion: z.string().trim().min(3).max(255),
        lat: esquemaLatitud,
        lng: esquemaLongitud,
      }),
    ]),
    // Una camioneta de la empresa o una nueva
    camioneta: z.union([z.object({ id: esquemaId }), esquemaCamioneta.pick({ patente: true, marcaModelo: true, capacidad: true })]),
    // Quién maneja: el chofer habitual de la camioneta, yo (quien arma el recorrido), otro conductor
    // de la empresa, o alguien nuevo al que se invita
    conductor: z.discriminatedUnion('tipo', [
      z.object({ tipo: z.literal('habitual') }),
      z.object({ tipo: z.literal('yo') }),
      z.object({ tipo: z.literal('existente'), id: esquemaId }),
      z.object({ tipo: z.literal('invitar'), contacto: esquemaContacto }),
    ]),
    nombre: z.string().trim().min(2).max(140).optional(),
    diasSemana: esquemaDiasSemana,
    // Ida: a qué hora sale (primera casa) y a qué hora llega; vuelta: a qué hora sale del destino (null: sin vuelta)
    horaIda: esquemaHora,
    horaLlegada: esquemaHora.nullable().optional(),
    horaVuelta: esquemaHora.nullable(),
    // Las casas en el orden de la ida, con la hora estimada en cada sentido
    paradas: z
      .array(
        z.object({
          direccion: z.string().trim().min(3).max(255),
          lat: esquemaLatitud,
          lng: esquemaLongitud,
          horaIda: esquemaHora.nullable().optional(),
          horaVuelta: esquemaHora.nullable().optional(),
        }),
      )
      .min(1, 'Agregá al menos una casa')
      .max(60),
    chicos: z
      .array(
        z.object({
          nombre: z.string().trim().min(1).max(100),
          apellido: z.string().trim().max(100).default(''),
          // Índice en `paradas`
          parada: z.number().int().min(0),
          viaja: z.enum(['ambas', 'ida', 'vuelta']).default('ambas'),
          contacto: esquemaContacto.optional(),
        }),
      )
      .min(1, 'Agregá al menos un chico')
      .max(100),
  })
  .superRefine((datos, ctx) => {
    datos.chicos.forEach((chico, i) => {
      if (chico.parada >= datos.paradas.length) ctx.addIssue({ code: 'custom', message: 'Parada inexistente', path: ['chicos', i, 'parada'] });
      if (chico.viaja === 'vuelta' && !datos.horaVuelta) {
        ctx.addIssue({ code: 'custom', message: 'Sin hora de vuelta, nadie puede viajar solo de vuelta', path: ['chicos', i, 'viaja'] });
      }
    });
  });

type DatosAsistente = z.infer<typeof esquemaAsistenteRecorrido>;
type Contacto = z.infer<typeof esquemaContacto>;

// "099 400 003" y "099400003" son el mismo celular
const claveContacto = (c: Contacto) => (c.telefono ? `t:${c.telefono.replace(/\D/g, '')}` : `e:${c.email}`);

export async function crearConAsistente(req: Request, res: Response) {
  const usuario = req.usuario;
  const empresaActiva = req.empresaActiva;
  if (!usuario || !empresaActiva) throw noAutenticado();
  const datos = req.body as DatosAsistente;
  const empresaId = empresaActiva.id;
  const prisma = obtenerPrisma();

  const empresa = await prisma.empresa.findUniqueOrThrow({ where: { id: empresaId } });
  if (empresa.estado !== 'activa') throw new ErrorHttp(409, 'La empresa no está activa', 'EMPRESA_INACTIVA');
  if (datos.conductor.tipo === 'existente') await verificarConductor(empresaId, datos.conductor.id);

  const resultado = await prisma.$transaction(async (tx) => {
    // Destino
    const destino =
      'id' in datos.destino
        ? await tx.destino.findFirst({ where: { id: datos.destino.id, empresaId } })
        : await tx.destino.create({ data: { ...datos.destino, empresaId } });
    if (!destino) throw new ErrorHttp(400, 'El destino no es de esta empresa', 'REFERENCIA_INVALIDA');

    // Camioneta
    let camioneta;
    if ('id' in datos.camioneta) {
      camioneta = await tx.camioneta.findFirst({ where: { id: datos.camioneta.id, empresaId } });
      if (!camioneta) throw new ErrorHttp(400, 'La camioneta no es de esta empresa', 'REFERENCIA_INVALIDA');
    } else {
      const repetida = await tx.camioneta.findFirst({ where: { empresaId, patente: datos.camioneta.patente } });
      if (repetida) throw new ErrorHttp(409, 'Ya hay una camioneta con esa patente', 'PATENTE_REPETIDA');
      camioneta = await tx.camioneta.create({ data: { ...datos.camioneta, empresaId } });
    }

    // Conductor
    let conductorId: string | null = null;
    if (datos.conductor.tipo === 'habitual') {
      if (!camioneta.conductorHabitualId) throw new ErrorHttp(400, 'La camioneta no tiene un chofer habitual', 'SIN_CHOFER_HABITUAL');
      conductorId = camioneta.conductorHabitualId;
    } else if (datos.conductor.tipo === 'yo') {
      // Quien arma el recorrido también maneja: se le suma el rol de conductor (o se reactiva)
      await tx.membresia.upsert({
        where: { usuarioId_empresaId_rol: { usuarioId: usuario.id, empresaId, rol: 'conductor' } },
        update: { activa: true },
        create: { usuarioId: usuario.id, empresaId, rol: 'conductor', creadaPorId: usuario.id },
      });
      conductorId = usuario.id;
    } else if (datos.conductor.tipo === 'existente') {
      conductorId = datos.conductor.id;
    }
    if (conductorId && !camioneta.conductorHabitualId) {
      camioneta = await tx.camioneta.update({ where: { id: camioneta.id }, data: { conductorHabitualId: conductorId } });
    }

    // Recorridos: la ida (casas en orden y el destino al final) y la vuelta (el destino y las casas al revés).
    // Cada sentido lleva solo las casas de los chicos que viajan en él.
    const baseNombre = datos.nombre ?? destino.nombre;
    const crearRecorrido = async (sentido: 'ida' | 'vuelta') => {
      const viajan = datos.chicos.filter((c) => c.viaja === 'ambas' || c.viaja === sentido);
      if (!viajan.length) return null;
      const usadas = [...new Set(viajan.map((c) => c.parada))].sort((a, b) => a - b);
      const casas = sentido === 'ida' ? usadas : [...usadas].reverse();
      const horaDestino = sentido === 'ida' ? (datos.horaLlegada ?? null) : datos.horaVuelta;
      const paradaDestino = { tipo: 'destino' as const, direccion: destino.direccion, lat: destino.lat, lng: destino.lng, horaEstimada: horaDestino };
      const paradasCasa = casas.map((i) => {
        const p = datos.paradas[i];
        return { tipo: 'casa' as const, direccion: p.direccion, lat: p.lat, lng: p.lng, horaEstimada: (sentido === 'ida' ? p.horaIda : p.horaVuelta) ?? null };
      });
      const enOrden = sentido === 'ida' ? [...paradasCasa, paradaDestino] : [paradaDestino, ...paradasCasa];
      const recorrido = await tx.recorrido.create({
        data: {
          empresaId,
          nombre: `${baseNombre} - ${sentido === 'ida' ? 'Ida' : 'Vuelta'}`,
          sentido,
          destinoId: destino.id,
          conductorId,
          camionetaId: camioneta.id,
          horaAproximada: sentido === 'ida' ? datos.horaIda : (datos.horaVuelta as Date),
          diasSemana: datos.diasSemana,
          paradas: { create: enOrden.map((p, i) => ({ ...p, orden: i + 1 })) },
        },
        include: { paradas: { orderBy: { orden: 'asc' } } },
      });
      // Índice de la casa en `datos.paradas` → id de su parada en este recorrido
      const paradaDe = new Map(casas.map((indice, i) => [indice, recorrido.paradas[sentido === 'ida' ? i : i + 1].id]));
      return { recorrido, paradaDe };
    };
    const ida = await crearRecorrido('ida');
    const vuelta = datos.horaVuelta ? await crearRecorrido('vuelta') : null;

    // Pasajeros, asignados a su parada en cada sentido en que viajan
    const pasajeros = [];
    for (const chico of datos.chicos) {
      const casa = datos.paradas[chico.parada];
      const pasajero = await tx.pasajero.create({
        data: { empresaId, nombre: chico.nombre, apellido: chico.apellido, direccion: casa.direccion, lat: casa.lat, lng: casa.lng },
      });
      for (const sentido of [ida, vuelta]) {
        const paradaId = sentido?.paradaDe.get(chico.parada);
        if (sentido && paradaId) await tx.pasajeroRecorrido.create({ data: { pasajeroId: pasajero.id, recorridoId: sentido.recorrido.id, paradaId } });
      }
      pasajeros.push({ chico, pasajero });
    }

    // Invitaciones: una por padre e hijo (al aceptar el primer link se vincula con todos sus hijos);
    // se devuelve un link por persona
    const porContacto = new Map<string, { contacto: Contacto; rol: 'padre' | 'conductor'; link: string; chicos: string[] }>();
    for (const { chico, pasajero } of pasajeros) {
      if (!chico.contacto) continue;
      const clave = claveContacto(chico.contacto);
      const { link } = await guardarInvitacion(tx, {
        empresaId,
        nombre: chico.contacto.nombre,
        email: chico.contacto.email ?? null,
        telefono: chico.contacto.telefono ?? null,
        rol: 'padre',
        invitadoPor: usuario,
        pasajeroId: pasajero.id,
        parentesco: chico.contacto.parentesco ?? null,
      });
      const actual = porContacto.get(clave);
      if (actual) actual.chicos.push(chico.nombre);
      else porContacto.set(clave, { contacto: chico.contacto, rol: 'padre', link, chicos: [chico.nombre] });
    }
    if (datos.conductor.tipo === 'invitar') {
      const contacto = datos.conductor.contacto;
      const { link } = await guardarInvitacion(tx, {
        empresaId,
        nombre: contacto.nombre,
        email: contacto.email ?? null,
        telefono: contacto.telefono ?? null,
        rol: 'conductor',
        invitadoPor: usuario,
        camionetaId: camioneta.id,
      });
      porContacto.set(`conductor:${claveContacto(contacto)}`, { contacto, rol: 'conductor', link, chicos: [] });
    }

    return {
      recorridos: [ida, vuelta].flatMap((s) => (s ? [{ id: s.recorrido.id, nombre: s.recorrido.nombre, sentido: s.recorrido.sentido }] : [])),
      invitaciones: [...porContacto.values()],
    };
  });

  // Los emails, fuera de la transacción (si fallan, la invitación igual se comparte por link)
  for (const invitacion of resultado.invitaciones) {
    await mandarEmailDeInvitacion({ email: invitacion.contacto.email, rol: invitacion.rol, invitadoPor: usuario }, empresa.razonSocial, invitacion.link);
  }

  res.status(201).json({
    recorridos: resultado.recorridos,
    invitaciones: resultado.invitaciones.map(({ contacto, rol, link, chicos }) => ({
      nombre: contacto.nombre,
      telefono: contacto.telefono ?? null,
      email: contacto.email ?? null,
      rol,
      chicos,
      link,
    })),
  });
}
