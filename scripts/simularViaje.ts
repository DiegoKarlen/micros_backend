/**
 * Simula un viaje en vivo contra la API, como lo haría la app del conductor: entra con el
 * conductor, inicia el viaje de un recorrido del día (o sigue el que ya está en curso), arranca
 * un poco antes de la primera parada (para ver los avisos de "llegando"), recorre las paradas en orden mandando un lote de posiciones cada pocos segundos, marca a los chicos
 * en su parada, avisa la llegada al destino y termina el viaje.
 *
 *   npm run simular -- [opciones]
 *
 *   --recorrido=<nombre o id>  por defecto, el primero del día ("Ida escuela" del seed)
 *   --url=http://localhost:3000
 *   --email=conductor@ejemplo.local  --contrasena=Micros2026!
 *   --intervalo=5              segundos entre lotes (la app manda cada 5–10 s)
 *   --velocidad=40             km/h
 *   --desde=2000               metros antes de la primera parada donde arranca el micro (0: arranca en la parada)
 *   --sin-marcar               no marca a los pasajeros
 *   --sin-terminar             deja el viaje en curso al llegar
 *   --marca-el-conductor       el conductor usa la app: inicia el viaje, marca a los chicos, avisa
 *                              la llegada y termina; el simulador solo mueve el micro (espera a que
 *                              lo inicie y, en cada parada, a que los marque). En la app del
 *                              conductor, EXPO_PUBLIC_GPS_SIMULADO=true para que no mande su GPS.
 *
 * Los recorridos del seed van de lunes a viernes: un fin de semana no hay recorridos del día.
 */

type Parada = { id: string; orden: number; tipo: string; direccion: string; lat: number; lng: number; pasajeros: { id: string; nombre: string; ausente: boolean }[] };
type Recorrido = { id: string; nombre: string; paradas: Parada[]; viaje: { id: string; estado: string } | null };
type Punto = { lat: number; lng: number };

const argumentos = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [clave, ...valor] = arg.replace(/^--/, '').split('=');
    return [clave, valor.length ? valor.join('=') : 'si'];
  }),
);

const URL_API = argumentos.url ?? process.env.URL_API ?? 'http://localhost:3000';
const EMAIL = argumentos.email ?? 'conductor@ejemplo.local';
const CONTRASENA = argumentos.contrasena ?? process.env.CONTRASENA_SEMILLA ?? 'Micros2026!';
const INTERVALO_S = Number(argumentos.intervalo ?? 5);
const VELOCIDAD_KMH = Number(argumentos.velocidad ?? 40);
const DESDE_M = Number(argumentos.desde ?? 2000);
const PASO_S = 1; // un punto por segundo, como el GPS del celular
const ESPERA_EN_PARADA_S = 10;
const MARCA_EL_CONDUCTOR = Boolean(argumentos['marca-el-conductor']);
// Cada cuánto mira si el conductor ya marcó (con --marca-el-conductor)
const CONSULTA_S = 3;

type Detalle = {
  estado: string;
  llegadaDestinoEn: string | null;
  pasajeros: { id: string; nombre: string; paradaId: string | null; estado: string }[];
};

// El conductor terminó (o canceló) el viaje desde la app
class ViajeTerminado extends Error {}

let token = '';
const esperar = (ms: number) => new Promise((listo) => setTimeout(listo, ms));
const hora = () => new Date().toLocaleTimeString('es-AR', { hour12: false });

async function entrar() {
  const respuesta = await fetch(`${URL_API}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, contrasena: CONTRASENA }),
  });
  if (!respuesta.ok) throw new Error(`No pude entrar como ${EMAIL}: ${respuesta.status} ${await respuesta.text()}`);
  token = (await respuesta.json()).tokenAcceso;
}

// Llamada a la API; si el token venció (dura 15 minutos) vuelve a entrar y reintenta
async function api<T>(metodo: string, ruta: string, cuerpo?: object, reintento = true): Promise<T> {
  const respuesta = await fetch(`${URL_API}${ruta}`, {
    method: metodo,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  if (respuesta.status === 401 && reintento) {
    await entrar();
    return api(metodo, ruta, cuerpo, false);
  }
  const texto = await respuesta.text();
  if (!respuesta.ok) throw new Error(`${metodo} ${ruta}: ${respuesta.status} ${texto}`);
  return (texto ? JSON.parse(texto) : undefined) as T;
}

// Distancia en metros entre dos puntos (haversine)
function distancia(a: Punto, b: Punto) {
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

function rumbo(a: Punto, b: Punto) {
  const rad = (g: number) => (g * Math.PI) / 180;
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

async function principal() {
  await entrar();
  const { fecha, recorridos } = await api<{ fecha: string; recorridos: Recorrido[] }>('GET', '/api/app/recorridos-del-dia');
  if (!recorridos.length) {
    throw new Error(`${EMAIL} no tiene recorridos el ${fecha} (los del seed van de lunes a viernes).`);
  }
  const buscado = argumentos.recorrido;
  const recorrido = buscado
    ? recorridos.find((r) => r.id === buscado || r.nombre.toLowerCase().includes(buscado.toLowerCase()))
    : recorridos[0];
  if (!recorrido) throw new Error(`No encontré el recorrido "${buscado}". Del día: ${recorridos.map((r) => r.nombre).join(', ')}`);

  let viajeId = recorrido.viaje?.estado === 'en_curso' ? recorrido.viaje.id : '';
  if (viajeId) {
    console.log(`[${hora()}] Sigo el viaje en curso de "${recorrido.nombre}" (${viajeId})`);
  } else if (MARCA_EL_CONDUCTOR) {
    console.log(`[${hora()}] Esperando que el conductor inicie el viaje de "${recorrido.nombre}" en la app...`);
    while (!viajeId) {
      await esperar(CONSULTA_S * 1000);
      const delDia = await api<{ recorridos: Recorrido[] }>('GET', '/api/app/recorridos-del-dia');
      const viaje = delDia.recorridos.find((r) => r.id === recorrido.id)?.viaje;
      if (viaje?.estado === 'en_curso') viajeId = viaje.id;
    }
    console.log(`[${hora()}] El conductor inició el viaje (${viajeId})`);
  } else {
    viajeId = (await api<{ id: string }>('POST', '/api/viajes', { recorridoId: recorrido.id })).id;
    console.log(`[${hora()}] Viaje iniciado en "${recorrido.nombre}" (${viajeId})`);
  }

  const paradas = [...recorrido.paradas].sort((a, b) => a.orden - b.orden);
  // Ida: los chicos suben en su casa y bajan en el destino; vuelta: al revés
  const esIda = paradas[0]?.tipo === 'casa';
  const metrosPorPaso = (VELOCIDAD_KMH / 3.6) * PASO_S;
  let lote: { lat: number; lng: number; velocidad: number; rumbo: number; registradaEn: string }[] = [];
  let ultimoEnvio = Date.now();

  const detalle = () => api<Detalle>('GET', `/api/viajes/${viajeId}`);

  const enviarLote = async () => {
    if (!lote.length) return;
    try {
      await api('POST', `/api/viajes/${viajeId}/ubicaciones`, { puntos: lote });
    } catch (error) {
      if (MARCA_EL_CONDUCTOR && (await detalle()).estado !== 'en_curso') throw new ViajeTerminado();
      throw error;
    }
    const ultimo = lote[lote.length - 1];
    console.log(`[${hora()}] ${lote.length} posiciones (última ${ultimo.lat.toFixed(5)}, ${ultimo.lng.toFixed(5)})`);
    lote = [];
    ultimoEnvio = Date.now();
  };

  const registrar = async (punto: Punto, velocidad: number, direccion: number) => {
    lote.push({ ...punto, velocidad, rumbo: Math.round(direccion), registradaEn: new Date().toISOString() });
    if (Date.now() - ultimoEnvio >= INTERVALO_S * 1000) await enviarLote();
    await esperar(PASO_S * 1000);
  };

  // Con --marca-el-conductor: el micro queda quieto en el punto, mandando su ubicación, hasta que
  // se cumpla la condición (lo que marca el conductor en la app)
  const esperarAlConductor = async (punto: Punto, mensaje: string, listo: (viaje: Detalle) => boolean) => {
    let viaje = await detalle();
    if (viaje.estado !== 'en_curso') throw new ViajeTerminado();
    if (listo(viaje)) return;
    console.log(`[${hora()}] ${mensaje}`);
    let ultimaConsulta = Date.now();
    for (;;) {
      await registrar(punto, 0, 0);
      if (Date.now() - ultimaConsulta < CONSULTA_S * 1000) continue;
      ultimaConsulta = Date.now();
      viaje = await detalle();
      if (viaje.estado !== 'en_curso') throw new ViajeTerminado();
      if (listo(viaje)) return;
    }
  };
  const nombres = (viaje: Detalle, filtro: (p: Detalle['pasajeros'][number]) => boolean) =>
    viaje.pasajeros.filter(filtro).map((p) => p.nombre).join(', ');

  // Lo que espera en cada parada: ida, que suban (o no estaban) los de la casa; vuelta, que suban
  // todos en el destino y que bajen los de cada casa
  const esperarMarcas = async (parada: Parada) => {
    if (parada.tipo === 'casa' && esIda) {
      const pendientes = (p: Detalle['pasajeros'][number]) => p.paradaId === parada.id && p.estado === 'pendiente';
      const viaje = await detalle();
      await esperarAlConductor(parada, `Esperando que marques a ${nombres(viaje, pendientes)} (subió / no estaba)`, (v) => !v.pasajeros.some(pendientes));
    } else if (parada.tipo === 'casa') {
      const arriba = (p: Detalle['pasajeros'][number]) => p.paradaId === parada.id && p.estado === 'subio';
      const viaje = await detalle();
      await esperarAlConductor(parada, `Esperando que marques que bajó ${nombres(viaje, arriba)}`, (v) => !v.pasajeros.some(arriba));
    } else if (!esIda) {
      const pendientes = (p: Detalle['pasajeros'][number]) => p.estado === 'pendiente';
      const viaje = await detalle();
      await esperarAlConductor(parada, `Esperando que marques a ${nombres(viaje, pendientes)} (subió / no estaba)`, (v) => !v.pasajeros.some(pendientes));
    }
  };

  const marcar = async (parada: Parada, estado: 'subio' | 'bajo') => {
    if (argumentos['sin-marcar']) return;
    for (const pasajero of parada.pasajeros.filter((p) => !p.ausente)) {
      await api('PUT', `/api/viajes/${viajeId}/pasajeros/${pasajero.id}`, { estado });
      console.log(`[${hora()}] ${pasajero.nombre}: ${estado === 'subio' ? 'subió' : 'bajó'}`);
    }
  };

  const recorrer = async (desde: Punto, hasta: Punto) => {
    const direccion = rumbo(desde, hasta);
    const pasos = Math.max(1, Math.ceil(distancia(desde, hasta) / metrosPorPaso));
    for (let paso = 1; paso <= pasos; paso += 1) {
      const t = paso / pasos;
      await registrar({ lat: desde.lat + (hasta.lat - desde.lat) * t, lng: desde.lng + (hasta.lng - desde.lng) * t }, VELOCIDAD_KMH, direccion);
    }
  };

  // Arranca antes de la primera parada, llegando del lado contrario a la segunda, así el padre
  // ve "El micro va a buscar a…", cuánto falta y el aviso "llegando"
  const [primera, segunda] = paradas;
  if (DESDE_M > 0 && primera) {
    const hacia = segunda ?? { lat: primera.lat + 0.001, lng: primera.lng };
    const metrosPorGradoLat = 111320;
    const metrosPorGradoLng = 111320 * Math.cos((primera.lat * Math.PI) / 180);
    const [dx, dy] = [(hacia.lng - primera.lng) * metrosPorGradoLng, (hacia.lat - primera.lat) * metrosPorGradoLat];
    const largo = Math.hypot(dx, dy) || 1;
    const inicio = { lat: primera.lat - (dy / largo) * (DESDE_M / metrosPorGradoLat), lng: primera.lng - (dx / largo) * (DESDE_M / metrosPorGradoLng) };
    console.log(`[${hora()}] Arranco a ${DESDE_M} m de la primera parada`);
    // Unos segundos quieto, para que se vea dónde arranca
    for (let s = 0; s < ESPERA_EN_PARADA_S; s += PASO_S) await registrar(inicio, 0, 0);
    await recorrer(inicio, primera);
  }

  for (let i = 0; i < paradas.length; i += 1) {
    const parada = paradas[i];
    console.log(`[${hora()}] Parada ${parada.orden} (${parada.tipo}): ${parada.direccion}`);
    // En la parada: un rato quieto mientras sube (ida) o baja (vuelta) cada chico
    for (let s = 0; s < ESPERA_EN_PARADA_S; s += PASO_S) await registrar(parada, 0, 0);
    if (MARCA_EL_CONDUCTOR) await esperarMarcas(parada);
    else if (parada.tipo === 'casa') await marcar(parada, esIda ? 'subio' : 'bajo');
    else if (!esIda) for (const casa of paradas.filter((p) => p.tipo === 'casa')) await marcar(casa, 'subio');

    const siguiente = paradas[i + 1];
    if (!siguiente) break;
    await recorrer(parada, siguiente);
  }
  await enviarLote();

  if (MARCA_EL_CONDUCTOR) {
    const ultima = paradas[paradas.length - 1];
    if (esIda) await esperarAlConductor(ultima, 'Llegamos: esperando que toques "Llegué a destino"', (v) => Boolean(v.llegadaDestinoEn));
    await esperarAlConductor(ultima, 'Esperando que termines el viaje en la app', () => false);
    return;
  }

  await api('POST', `/api/viajes/${viajeId}/llegada`);
  console.log(`[${hora()}] Llegada a destino`);
  // Ida: bajan todos en la escuela
  if (esIda) for (const parada of paradas.filter((p) => p.tipo === 'casa')) await marcar(parada, 'bajo');
  if (argumentos['sin-terminar']) {
    console.log(`[${hora()}] Listo. El viaje sigue en curso (--sin-terminar).`);
    return;
  }
  await api('POST', `/api/viajes/${viajeId}/terminar`);
  console.log(`[${hora()}] Viaje terminado`);
}

principal().catch((error: Error) => {
  if (error instanceof ViajeTerminado) {
    console.log(`[${hora()}] El conductor terminó el viaje. Listo.`);
    return;
  }
  console.error(error.message);
  process.exit(1);
});
