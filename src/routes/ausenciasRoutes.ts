import { Router } from 'express';
import { cancelarAusencia, crearAusencia, esquemaCrearAusencia, listarAusencias } from '../controllers/ausenciasController';
import { accesoEmpresa } from '../middleware/autenticacion';
import { validar } from '../middleware/validar';
import { esquemaParamsId } from '../utils/esquemas';

// Avisos de "no viaja" de los padres
export const rutasAusencias = Router();
rutasAusencias.use(accesoEmpresa('padre'));
rutasAusencias.get('/', listarAusencias);
rutasAusencias.post('/', validar({ body: esquemaCrearAusencia }), crearAusencia);
rutasAusencias.delete('/:id', validar({ params: esquemaParamsId }), cancelarAusencia);
