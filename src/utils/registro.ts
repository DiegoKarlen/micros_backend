// Logger mínimo: una línea JSON por evento, para que lo levante cualquier colector de logs.
type Nivel = 'info' | 'warn' | 'error';

function escribir(nivel: Nivel, mensaje: string, datos: Record<string, unknown> = {}) {
  if (process.env.NODE_ENV === 'test' && nivel !== 'error') return;
  const linea = JSON.stringify({ nivel, mensaje, fecha: new Date().toISOString(), ...datos });
  if (nivel === 'error') console.error(linea);
  else if (nivel === 'warn') console.warn(linea);
  else console.log(linea);
}

export const registro = {
  info: (mensaje: string, datos?: Record<string, unknown>) => escribir('info', mensaje, datos),
  advertencia: (mensaje: string, datos?: Record<string, unknown>) => escribir('warn', mensaje, datos),
  error: (mensaje: string, datos?: Record<string, unknown>) => escribir('error', mensaje, datos),
};
