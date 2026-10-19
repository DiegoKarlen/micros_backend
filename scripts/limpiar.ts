// Corre la limpieza de 30 días a mano: npm run limpiar
import { limpiar } from '../src/services/limpiezaService';
import { desconectarPrisma } from '../src/utils/prisma';

limpiar()
  .then((resultado) => console.log('Limpieza:', resultado))
  .catch((error: Error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => void desconectarPrisma());
