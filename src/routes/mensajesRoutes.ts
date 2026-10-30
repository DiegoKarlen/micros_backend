import { Router } from 'express';
import {
  actualizarMensajeRapido,
  crearMensajeRapido,
  eliminarMensajeRapido,
  enviarMensaje,
  esquemaEnviarMensaje,
  esquemaMensajeRapido,
  esquemaResponder,
  listarMensajes,
  listarMensajesRapidos,
  marcarMensajeLeido,
  responderMensaje,
  avisarALaEmpresa,
  esquemaAvisarEmpresa,
} from '../controllers/mensajesController';
import { accesoEmpresa } from '../middleware/autenticacion';
import { validar } from '../middleware/validar';
import { esquemaParamsId } from '../utils/esquemas';

const conId = validar({ params: esquemaParamsId });

export const rutasMensajes = Router();
rutasMensajes.get('/', accesoEmpresa('empresa', 'conductor', 'padre'), listarMensajes);
rutasMensajes.post('/', accesoEmpresa('empresa', 'conductor'), validar({ body: esquemaEnviarMensaje }), enviarMensaje);
// Un padre les escribe a los responsables de la empresa ("Avisar a la empresa" en la app)
rutasMensajes.post('/a-la-empresa', accesoEmpresa('padre'), validar({ body: esquemaAvisarEmpresa }), avisarALaEmpresa);
rutasMensajes.post('/:id/respuestas', accesoEmpresa('empresa', 'conductor', 'padre'), validar({ params: esquemaParamsId, body: esquemaResponder }), responderMensaje);
rutasMensajes.post('/:id/leido', accesoEmpresa('empresa', 'conductor', 'padre'), conId, marcarMensajeLeido);

export const rutasMensajesRapidos = Router();
rutasMensajesRapidos.get('/', accesoEmpresa('empresa', 'conductor'), listarMensajesRapidos);
rutasMensajesRapidos.post('/', accesoEmpresa('empresa'), validar({ body: esquemaMensajeRapido }), crearMensajeRapido);
rutasMensajesRapidos.put('/:id', accesoEmpresa('empresa'), validar({ params: esquemaParamsId, body: esquemaMensajeRapido }), actualizarMensajeRapido);
rutasMensajesRapidos.delete('/:id', accesoEmpresa('empresa'), conId, eliminarMensajeRapido);
