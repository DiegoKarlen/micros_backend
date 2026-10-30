import { Router } from 'express';
import {
  aceptarInvitacion,
  cancelarInvitacion,
  consultarInvitacion,
  crearInvitacion,
  esquemaAceptarInvitacion,
  esquemaCrearInvitacion,
  esquemaTokenInvitacion,
  listarInvitaciones,
  nuevoLinkDeInvitacion,
} from '../controllers/invitacionesController';
import { accesoEmpresa } from '../middleware/autenticacion';
import { validar } from '../middleware/validar';
import { esquemaParamsId } from '../utils/esquemas';

export const rutasInvitaciones = Router();

// Admin del sistema y empresa invitan cualquier rol; el conductor, padres de sus pasajeros
// (se valida en el controlador). Es el alta de responsables, conductores y padres.
const empresaYConductor = accesoEmpresa('empresa', 'conductor');

rutasInvitaciones.get('/', empresaYConductor, listarInvitaciones);
rutasInvitaciones.post('/', empresaYConductor, validar({ body: esquemaCrearInvitacion }), crearInvitacion);
// Públicas: las usa quien recibió el link, todavía sin sesión
rutasInvitaciones.post('/aceptar', validar({ body: esquemaAceptarInvitacion }), aceptarInvitacion);
rutasInvitaciones.get('/:token', validar({ params: esquemaTokenInvitacion }), consultarInvitacion);
rutasInvitaciones.delete('/:id', empresaYConductor, validar({ params: esquemaParamsId }), cancelarInvitacion);
// Un link nuevo para compartir una pendiente (por WhatsApp); el anterior deja de andar
rutasInvitaciones.post('/:id/link', empresaYConductor, validar({ params: esquemaParamsId }), nuevoLinkDeInvitacion);
