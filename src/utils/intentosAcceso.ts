// Bloqueo de login y de pedidos de recuperación por intentos, en memoria.
// Con más de una instancia de la API habría que moverlo a una base compartida.
export const VENTANA_MS = 15 * 60 * 1000;
export const MAXIMO_POR_EMAIL = 5;
export const MAXIMO_POR_IP = 30;
const MAXIMO_RECUPERACIONES = 3;

type Registro = { fallos: number[]; bloqueadoHasta: number };
const almacen = new Map<string, Registro>();

function leer(clave: string, ahora: number) {
  const registro = almacen.get(clave);
  if (!registro) return { bloqueado: false, segundosRestantes: 0 };
  if (registro.bloqueadoHasta > ahora) {
    return { bloqueado: true, segundosRestantes: Math.ceil((registro.bloqueadoHasta - ahora) / 1000) };
  }
  registro.fallos = registro.fallos.filter((momento) => ahora - momento < VENTANA_MS);
  return { bloqueado: false, segundosRestantes: 0 };
}

function sumar(clave: string, maximo: number, ahora: number) {
  const registro = almacen.get(clave) ?? { fallos: [], bloqueadoHasta: 0 };
  registro.fallos = registro.fallos.filter((momento) => ahora - momento < VENTANA_MS);
  registro.fallos.push(ahora);
  if (registro.fallos.length >= maximo) registro.bloqueadoHasta = ahora + VENTANA_MS;
  almacen.set(clave, registro);
}

export function verificarLogin(email: string, ip: string, ahora = Date.now()) {
  const porEmail = leer(`login:email:${email}`, ahora);
  const porIp = leer(`login:ip:${ip}`, ahora);
  return {
    bloqueado: porEmail.bloqueado || porIp.bloqueado,
    segundosRestantes: Math.max(porEmail.segundosRestantes, porIp.segundosRestantes),
  };
}

export function registrarFalloLogin(email: string, ip: string, ahora = Date.now()) {
  sumar(`login:email:${email}`, MAXIMO_POR_EMAIL, ahora);
  sumar(`login:ip:${ip}`, MAXIMO_POR_IP, ahora);
}

export function limpiarFallosLogin(email: string) {
  almacen.delete(`login:email:${email}`);
}

export function permitirRecuperacion(email: string, ip: string, ahora = Date.now()) {
  return !leer(`recuperacion:email:${email}`, ahora).bloqueado && !leer(`recuperacion:ip:${ip}`, ahora).bloqueado;
}

export function registrarRecuperacion(email: string, ip: string, ahora = Date.now()) {
  sumar(`recuperacion:email:${email}`, MAXIMO_RECUPERACIONES, ahora);
  sumar(`recuperacion:ip:${ip}`, MAXIMO_RECUPERACIONES * 3, ahora);
}

export function reiniciarIntentos() {
  almacen.clear();
}
