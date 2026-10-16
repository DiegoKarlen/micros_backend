import { Router } from 'express';
import { misHijos, recorridosDelDia, viajesEnCursoDelPadre } from '../controllers/appController';
import { borrarDispositivo, esquemaBorrarDispositivo, esquemaRegistrarDispositivo, registrarDispositivo } from '../controllers/dispositivosController';
import { accesoEmpresa, requireAuth } from '../middleware/autenticacion';
import { validar } from '../middleware/validar';

// Rutas que usa la app del celular.
export const rutasDispositivos = Router();
rutasDispositivos.post('/', requireAuth, validar({ body: esquemaRegistrarDispositivo }), registrarDispositivo);
rutasDispositivos.delete('/', requireAuth, validar({ body: esquemaBorrarDispositivo }), borrarDispositivo);

export const rutasApp = Router();
rutasApp.get('/mis-hijos', accesoEmpresa('padre'), misHijos);
rutasApp.get('/recorridos-del-dia', accesoEmpresa('conductor'), recorridosDelDia);
rutasApp.get('/viajes-en-curso', accesoEmpresa('padre'), viajesEnCursoDelPadre);
