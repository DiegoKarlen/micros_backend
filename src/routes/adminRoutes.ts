import { Router } from 'express';
import {
  actualizarEmpresa,
  cambiarEstadoEmpresa,
  crearEmpresa,
  esquemaActualizarEmpresa,
  esquemaCrearEmpresa,
  esquemaInvitarResponsable,
  invitarResponsable,
  listarEmpresas,
  obtenerEmpresa,
} from '../controllers/adminEmpresasController';
import { actualizarFranja, crearFranja, eliminarFranja, esquemaFranja, listarFranjas } from '../controllers/franjasController';
import {
  esquemaPagar,
  esquemaParamsPeriodo,
  listarSuscripciones,
  marcarPagado,
  cerrarPeriodoManual,
  esquemaParamsCierre,
} from '../controllers/suscripcionesController';
import { listarViajesEnCursoTodas } from '../controllers/viajesController';
import { requireAdminSistema, requireAuth } from '../middleware/autenticacion';
import { validar } from '../middleware/validar';
import { esquemaParamsId } from '../utils/esquemas';

// Todo /api/admin es solo para el admin del sistema.
export const rutasAdmin = Router();
rutasAdmin.use(requireAuth, requireAdminSistema);

const conId = validar({ params: esquemaParamsId });

rutasAdmin.get('/empresas', listarEmpresas);
rutasAdmin.post('/empresas', validar({ body: esquemaCrearEmpresa }), crearEmpresa);
rutasAdmin.get('/empresas/:id', conId, obtenerEmpresa);
rutasAdmin.put('/empresas/:id', conId, validar({ body: esquemaActualizarEmpresa }), actualizarEmpresa);
rutasAdmin.post('/empresas/:id/suspender', conId, cambiarEstadoEmpresa('suspendida'));
rutasAdmin.post('/empresas/:id/reactivar', conId, cambiarEstadoEmpresa('activa'));
rutasAdmin.post('/empresas/:id/baja', conId, cambiarEstadoEmpresa('baja'));
rutasAdmin.post('/empresas/:id/responsables', conId, validar({ body: esquemaInvitarResponsable }), invitarResponsable);

rutasAdmin.get('/franjas', listarFranjas);
rutasAdmin.post('/franjas', validar({ body: esquemaFranja }), crearFranja);
rutasAdmin.put('/franjas/:id', conId, validar({ body: esquemaFranja }), actualizarFranja);
rutasAdmin.delete('/franjas/:id', conId, eliminarFranja);

rutasAdmin.get('/suscripciones', listarSuscripciones);
rutasAdmin.post('/suscripciones/:periodo/cerrar', validar({ params: esquemaParamsCierre }), cerrarPeriodoManual);
rutasAdmin.post(
  '/suscripciones/:empresaId/:periodo/pagar',
  validar({ params: esquemaParamsPeriodo, body: esquemaPagar }),
  marcarPagado,
);
rutasAdmin.get('/viajes-en-curso', listarViajesEnCursoTodas);
