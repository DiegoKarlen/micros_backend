import { Router } from 'express';
import { obtenerPerfil } from '../controllers/perfilController';
import { requireAuth } from '../middleware/autenticacion';

export const rutasPerfil = Router();

rutasPerfil.get('/', requireAuth, obtenerPerfil);
