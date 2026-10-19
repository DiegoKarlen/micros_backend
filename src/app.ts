import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { contextoSolicitud } from './middleware/contextoSolicitud';
import { manejadorErrores } from './middleware/manejadorErrores';
import { rutasAdmin } from './routes/adminRoutes';
import { rutasApp, rutasDispositivos } from './routes/appRoutes';
import { rutasAuth } from './routes/authRoutes';
import { rutasAusencias } from './routes/ausenciasRoutes';
import { rutasAvisos } from './routes/avisosRoutes';
import { rutasEmpresa } from './routes/empresaRoutes';
import { rutasInvitaciones } from './routes/invitacionesRoutes';
import { rutasMensajes, rutasMensajesRapidos } from './routes/mensajesRoutes';
import { rutasPasajeros } from './routes/pasajerosRoutes';
import { rutasPerfil } from './routes/perfilRoutes';
import { rutasRecorridos } from './routes/recorridosRoutes';
import { rutasSalud } from './routes/saludRoutes';
import { rutasViajes } from './routes/viajesRoutes';
import { configuracion, esProduccion } from './utils/configuracion';
import { ErrorHttp } from './utils/errores';

export function crearApp() {
  const app = express();

  // Cabeceras de seguridad estándar; la API solo devuelve JSON, la CSP no aporta.
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(contextoSolicitud);
  // En desarrollo se acepta cualquier origen; en producción, solo el frontend.
  app.use(
    cors({
      origin: esProduccion ? configuracion.FRONTEND_URL : true,
      exposedHeaders: ['x-request-id'],
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  app.use('/health', rutasSalud);
  app.use('/api/auth', rutasAuth);
  app.use('/api/perfil', rutasPerfil);
  app.use('/api/invitaciones', rutasInvitaciones);
  app.use('/api/pasajeros', rutasPasajeros);
  app.use('/api/viajes', rutasViajes);
  app.use('/api/recorridos', rutasRecorridos);
  app.use('/api/ausencias', rutasAusencias);
  app.use('/api/avisos', rutasAvisos);
  app.use('/api/mensajes', rutasMensajes);
  app.use('/api/mensajes-rapidos', rutasMensajesRapidos);
  app.use('/api/admin', rutasAdmin);
  app.use('/api/dispositivos', rutasDispositivos);
  app.use('/api/app', rutasApp);
  app.use('/api', rutasEmpresa);

  app.use(() => {
    throw new ErrorHttp(404, 'Ruta inexistente', 'RUTA_INEXISTENTE');
  });
  app.use(manejadorErrores);

  return app;
}
