import { Router } from 'express';
import {
  esquemaLogin,
  esquemaRecuperar,
  esquemaRestablecer,
  esquemaTokenRenovacion,
  login,
  logout,
  logoutTodas,
  recuperarContrasena,
  renovar,
  restablecerContrasena,
} from '../controllers/authController';
import { requireAuth } from '../middleware/autenticacion';
import { validar } from '../middleware/validar';

export const rutasAuth = Router();

rutasAuth.post('/login', validar({ body: esquemaLogin }), login);
rutasAuth.post('/renovar', validar({ body: esquemaTokenRenovacion }), renovar);
rutasAuth.post('/logout', validar({ body: esquemaTokenRenovacion }), logout);
rutasAuth.post('/logout-todas', requireAuth, logoutTodas);
rutasAuth.post('/recuperar-contrasena', validar({ body: esquemaRecuperar }), recuperarContrasena);
rutasAuth.post('/restablecer-contrasena', validar({ body: esquemaRestablecer }), restablecerContrasena);
