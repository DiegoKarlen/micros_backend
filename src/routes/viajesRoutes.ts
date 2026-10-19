import { Router } from 'express';
import {
  cancelarViaje,
  esquemaIniciarViaje,
  esquemaMarcarPasajero,
  esquemaParamsPasajeroViaje,
  esquemaUbicaciones,
  iniciarViaje,
  listarViajes,
  listarViajesEnCurso,
  marcarLlegada,
  marcarPasajero,
  obtenerViaje,
  recibirUbicaciones,
  terminarViaje,
} from '../controllers/viajesController';
import { exportarHistorial, historialViajes } from '../controllers/historialController';
import { accesoEmpresa } from '../middleware/autenticacion';
import { validar } from '../middleware/validar';
import { esquemaParamsId } from '../utils/esquemas';

export const rutasViajes = Router();

const conId = validar({ params: esquemaParamsId });
const conductor = accesoEmpresa('conductor');

rutasViajes.get('/', accesoEmpresa('empresa', 'conductor', 'padre'), listarViajes);
rutasViajes.get('/en-curso', accesoEmpresa('empresa'), listarViajesEnCurso);
rutasViajes.get('/historial', accesoEmpresa('empresa', 'conductor'), historialViajes);
rutasViajes.get('/historial/exportar', accesoEmpresa('empresa', 'conductor'), exportarHistorial);
rutasViajes.post('/', conductor, validar({ body: esquemaIniciarViaje }), iniciarViaje);
rutasViajes.get('/:id', accesoEmpresa('empresa', 'conductor', 'padre'), conId, obtenerViaje);
rutasViajes.post('/:id/llegada', conductor, conId, marcarLlegada);
rutasViajes.post('/:id/terminar', conductor, conId, terminarViaje);
rutasViajes.post('/:id/cancelar', conductor, conId, cancelarViaje);
rutasViajes.put(
  '/:id/pasajeros/:pasajeroId',
  conductor,
  validar({ params: esquemaParamsPasajeroViaje, body: esquemaMarcarPasajero }),
  marcarPasajero,
);
rutasViajes.post('/:id/ubicaciones', conductor, validar({ params: esquemaParamsId, body: esquemaUbicaciones }), recibirUbicaciones);
