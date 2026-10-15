import { Router } from 'express';
import { obtenerSalud } from '../controllers/saludController';

export const rutasSalud = Router();

rutasSalud.get('/', obtenerSalud);
