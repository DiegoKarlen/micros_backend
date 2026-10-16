import { Router } from 'express';
import { obtenerYo } from '../controllers/yoController';
import { requireAuth } from '../middleware/autenticacion';

export const rutasYo = Router();

rutasYo.get('/', requireAuth, obtenerYo);
