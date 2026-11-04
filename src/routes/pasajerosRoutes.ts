import { Router } from 'express';
import {
  actualizarAsignacion,
  actualizarPasajero,
  asignarRecorrido,
  crearPasajero,
  darDeBajaPasajero,
  desvincularPadre,
  esquemaActualizarAsignacion,
  esquemaActualizarPasajero,
  esquemaAsignacion,
  esquemaCrearPasajero,
  esquemaParamsAsignacion,
  esquemaParamsPadre,
  esquemaVincularPadre,
  listarPasajeros,
  obtenerPasajero,
  quitarAsignacion,
  vincularPadre,
  esquemaFijarRecorridos,
  fijarRecorridosDelPasajero,
} from '../controllers/pasajerosController';
import { accesoEmpresa } from '../middleware/autenticacion';
import { validar } from '../middleware/validar';
import { esquemaParamsId } from '../utils/esquemas';

/**
 * Cada uno ve los pasajeros que le corresponden (ver visibilidadService).
 * La empresa administra todo; el conductor da de alta pasajeros y los asigna solo en sus recorridos.
 */
export const rutasPasajeros = Router();

const empresa = accesoEmpresa('empresa');
const empresaYConductor = accesoEmpresa('empresa', 'conductor');
const todos = accesoEmpresa('empresa', 'conductor', 'padre');
const conId = validar({ params: esquemaParamsId });

rutasPasajeros.get('/', todos, listarPasajeros);
rutasPasajeros.get('/:id', todos, conId, obtenerPasajero);
rutasPasajeros.post('/', empresaYConductor, validar({ body: esquemaCrearPasajero }), crearPasajero);
rutasPasajeros.put('/:id', empresa, conId, validar({ body: esquemaActualizarPasajero }), actualizarPasajero);
rutasPasajeros.delete('/:id', empresa, conId, darDeBajaPasajero);

rutasPasajeros.post('/:id/padres', empresa, conId, validar({ body: esquemaVincularPadre }), vincularPadre);
rutasPasajeros.delete('/:id/padres/:padreId', empresa, validar({ params: esquemaParamsPadre }), desvincularPadre);

rutasPasajeros.post('/:id/recorridos', empresaYConductor, conId, validar({ body: esquemaAsignacion }), asignarRecorrido);
// Los recorridos en que va (tildados): la parada sale de su casa
rutasPasajeros.put('/:id/recorridos', empresaYConductor, conId, validar({ body: esquemaFijarRecorridos }), fijarRecorridosDelPasajero);
rutasPasajeros.put(
  '/:id/recorridos/:asignacionId',
  empresa,
  validar({ params: esquemaParamsAsignacion, body: esquemaActualizarAsignacion }),
  actualizarAsignacion,
);
rutasPasajeros.delete(
  '/:id/recorridos/:asignacionId',
  empresa,
  validar({ params: esquemaParamsAsignacion }),
  quitarAsignacion,
);
