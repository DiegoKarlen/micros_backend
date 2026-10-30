import { Router } from 'express';
import {
  actualizarCamioneta,
  crearCamioneta,
  eliminarCamioneta,
  esquemaCamioneta,
  listarCamionetas,
  obtenerCamioneta,
} from '../controllers/camionetasController';
import {
  actualizarDestino,
  crearDestino,
  eliminarDestino,
  esquemaDestino,
  listarDestinos,
  obtenerDestino,
} from '../controllers/destinosController';
import { buscarDireccion, sugerirLugaresDeTexto } from '../controllers/geocodificacionController';
import {
  cambiarMembresia,
  esquemaCambiarActiva,
  esquemaParamsUsuario,
  listarConductores,
  listarPadres,
} from '../controllers/miembrosController';
import { verMiSuscripcion } from '../controllers/suscripcionesController';
import { accesoEmpresa } from '../middleware/autenticacion';
import { validar } from '../middleware/validar';
import { esquemaParamsId } from '../utils/esquemas';

/**
 * Administración de la empresa activa: camionetas, destinos, conductores, padres,
 * suscripción y búsqueda de direcciones. Recorridos, pasajeros e invitaciones tienen su router.
 */
export const rutasEmpresa = Router();

const empresa = accesoEmpresa('empresa');
const empresaYConductor = accesoEmpresa('empresa', 'conductor');
const conId = validar({ params: esquemaParamsId });

rutasEmpresa.get('/camionetas', empresa, listarCamionetas);
rutasEmpresa.get('/camionetas/:id', empresa, conId, obtenerCamioneta);
rutasEmpresa.post('/camionetas', empresa, validar({ body: esquemaCamioneta }), crearCamioneta);
rutasEmpresa.put('/camionetas/:id', empresa, conId, validar({ body: esquemaCamioneta }), actualizarCamioneta);
rutasEmpresa.delete('/camionetas/:id', empresa, conId, eliminarCamioneta);

rutasEmpresa.get('/destinos', empresa, listarDestinos);
rutasEmpresa.get('/destinos/:id', empresa, conId, obtenerDestino);
rutasEmpresa.post('/destinos', empresa, validar({ body: esquemaDestino }), crearDestino);
rutasEmpresa.put('/destinos/:id', empresa, conId, validar({ body: esquemaDestino }), actualizarDestino);
rutasEmpresa.delete('/destinos/:id', empresa, conId, eliminarDestino);

rutasEmpresa.get('/conductores', empresa, listarConductores);
rutasEmpresa.patch(
  '/conductores/:usuarioId',
  empresa,
  validar({ params: esquemaParamsUsuario, body: esquemaCambiarActiva }),
  cambiarMembresia('conductor'),
);

rutasEmpresa.get('/padres', empresaYConductor, listarPadres);
rutasEmpresa.patch(
  '/padres/:usuarioId',
  empresa,
  validar({ params: esquemaParamsUsuario, body: esquemaCambiarActiva }),
  cambiarMembresia('padre'),
);

rutasEmpresa.get('/suscripcion', empresa, verMiSuscripcion);
rutasEmpresa.get('/geocodificacion', empresaYConductor, buscarDireccion);
rutasEmpresa.get('/geocodificacion/sugerencias', empresaYConductor, sugerirLugaresDeTexto);
