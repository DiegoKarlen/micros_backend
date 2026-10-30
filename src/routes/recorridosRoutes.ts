import { Router } from 'express';
import {
  actualizarParada,
  actualizarRecorrido,
  agregarParada,
  crearRecorrido,
  eliminarParada,
  eliminarRecorrido,
  esquemaOrdenParadas,
  esquemaParada,
  esquemaParamsParada,
  esquemaRecorrido,
  listarRecorridos,
  obtenerRecorrido,
  reordenarParadas,
} from '../controllers/recorridosController';
import { crearConAsistente, esquemaAsistenteRecorrido } from '../controllers/asistenteRecorridoController';
import { accesoEmpresa } from '../middleware/autenticacion';
import { validar } from '../middleware/validar';
import { esquemaParamsId } from '../utils/esquemas';

// El conductor ve sus recorridos; solo la empresa los crea y edita.
export const rutasRecorridos = Router();

const empresa = accesoEmpresa('empresa');
const empresaYConductor = accesoEmpresa('empresa', 'conductor');
const conId = validar({ params: esquemaParamsId });
const conParada = validar({ params: esquemaParamsParada });

rutasRecorridos.get('/', empresaYConductor, listarRecorridos);
rutasRecorridos.get('/:id', empresaYConductor, conId, obtenerRecorrido);
rutasRecorridos.post('/', empresa, validar({ body: esquemaRecorrido }), crearRecorrido);
// Asistente: la ida y la vuelta con sus casas, chicos e invitaciones, en un solo paso
rutasRecorridos.post('/asistente', empresa, validar({ body: esquemaAsistenteRecorrido }), crearConAsistente);
rutasRecorridos.put('/:id', empresa, conId, validar({ body: esquemaRecorrido }), actualizarRecorrido);
rutasRecorridos.delete('/:id', empresa, conId, eliminarRecorrido);

rutasRecorridos.post('/:id/paradas', empresa, conId, validar({ body: esquemaParada }), agregarParada);
rutasRecorridos.put('/:id/paradas/orden', empresa, conId, validar({ body: esquemaOrdenParadas }), reordenarParadas);
rutasRecorridos.put('/:id/paradas/:paradaId', empresa, conParada, validar({ body: esquemaParada }), actualizarParada);
rutasRecorridos.delete('/:id/paradas/:paradaId', empresa, conParada, eliminarParada);
