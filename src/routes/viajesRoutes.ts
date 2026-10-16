import { Router } from 'express';
import { listarViajes } from '../controllers/viajesController';
import { requireAuth, requireEmpresaScope, requireRol } from '../middleware/autenticacion';

export const rutasViajes = Router();

rutasViajes.get('/', requireAuth, requireEmpresaScope, requireRol('empresa', 'conductor', 'padre'), listarViajes);
