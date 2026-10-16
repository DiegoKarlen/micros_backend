import { Router } from 'express';
import {
  aceptarInvitacion,
  consultarInvitacion,
  crearInvitacion,
  esquemaAceptarInvitacion,
  esquemaCrearInvitacion,
  esquemaTokenInvitacion,
} from '../controllers/invitacionesController';
import { requireAuth, requireEmpresaScope, requireRol } from '../middleware/autenticacion';
import { validar } from '../middleware/validar';

export const rutasInvitaciones = Router();

// Admin del sistema y empresa invitan cualquier rol; el conductor solo padres (se valida en el controlador)
rutasInvitaciones.post(
  '/',
  requireAuth,
  requireEmpresaScope,
  requireRol('empresa', 'conductor'),
  validar({ body: esquemaCrearInvitacion }),
  crearInvitacion,
);
// Públicas: las usa quien recibió el link, todavía sin sesión
rutasInvitaciones.post('/aceptar', validar({ body: esquemaAceptarInvitacion }), aceptarInvitacion);
rutasInvitaciones.get('/:token', validar({ params: esquemaTokenInvitacion }), consultarInvitacion);
