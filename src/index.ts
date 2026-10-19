import { programarTareas } from './services/tareasService';
import { crearServidor } from './servidor';
import { configuracion } from './utils/configuracion';

const { servidorHttp } = crearServidor();

servidorHttp.listen(configuracion.PUERTO, () => {
  console.log(`API escuchando en el puerto ${configuracion.PUERTO}`);
  programarTareas();
});
