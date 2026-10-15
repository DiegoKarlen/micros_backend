import express from 'express';
import { rutasSalud } from './routes/saludRoutes';
import { manejadorErrores } from './middleware/manejadorErrores';

export function crearApp() {
  const app = express();

  app.use(express.json());
  app.use('/health', rutasSalud);
  app.use(manejadorErrores);

  return app;
}
