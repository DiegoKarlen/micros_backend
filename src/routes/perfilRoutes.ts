import { Router } from 'express';
import {
  actualizarPerfil,
  cambiarContrasena,
  eliminarCuenta,
  esquemaActualizarPerfil,
  esquemaCambiarContrasena,
  esquemaEliminarCuenta,
  obtenerPerfil,
} from '../controllers/perfilController';
import { requireAuth } from '../middleware/autenticacion';
import { validar } from '../middleware/validar';

export const rutasPerfil = Router();

rutasPerfil.get('/', requireAuth, obtenerPerfil);
rutasPerfil.put('/', requireAuth, validar({ body: esquemaActualizarPerfil }), actualizarPerfil);
rutasPerfil.put('/contrasena', requireAuth, validar({ body: esquemaCambiarContrasena }), cambiarContrasena);
rutasPerfil.delete('/', requireAuth, validar({ body: esquemaEliminarCuenta }), eliminarCuenta);
