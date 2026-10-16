import { Router } from 'express';
import { listarPasajeros } from '../controllers/pasajerosController';
import { requireAuth, requireEmpresaScope, requireRol } from '../middleware/autenticacion';

export const rutasPasajeros = Router();

rutasPasajeros.get('/', requireAuth, requireEmpresaScope, requireRol('empresa', 'conductor', 'padre'), listarPasajeros);
