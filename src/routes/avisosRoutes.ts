import { Router } from 'express';
import {
  esquemaMarcarLeidos,
  esquemaPreferencias,
  guardarPreferencias,
  listarAvisos,
  listarPreferencias,
  marcarLeidos,
} from '../controllers/avisosController';
import { requireAuth } from '../middleware/autenticacion';
import { validar } from '../middleware/validar';

// Avisos del usuario: son suyos en todas sus empresas (no usan x-empresa-id)
export const rutasAvisos = Router();
rutasAvisos.use(requireAuth);
rutasAvisos.get('/', listarAvisos);
rutasAvisos.post('/leidos', validar({ body: esquemaMarcarLeidos }), marcarLeidos);
rutasAvisos.get('/preferencias', listarPreferencias);
rutasAvisos.put('/preferencias', validar({ body: esquemaPreferencias }), guardarPreferencias);
