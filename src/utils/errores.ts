// Error con status HTTP y un código estable que los clientes pueden interpretar.
// El mensaje de los 4xx es para el usuario; los 5xx nunca exponen detalles.
export class ErrorHttp extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly codigo?: string,
  ) {
    super(message);
  }
}

export const noAutenticado = (mensaje = 'Necesitás iniciar sesión', codigo = 'NO_AUTENTICADO') =>
  new ErrorHttp(401, mensaje, codigo);

export const sinPermiso = (mensaje = 'No tenés permiso para esta acción', codigo = 'SIN_PERMISO') =>
  new ErrorHttp(403, mensaje, codigo);
