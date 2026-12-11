# 8 · Diseño de la API

8 de diciembre de 2026 · Documento técnico. Sale de los documentos 1 a 7 y todavía no está programado.

## Para qué sirve

Define cómo se organiza la API propia (D-14) antes de programarla: módulos, controladores, servicios y cada endpoint. El objetivo es que no haya endpoints mezclados ni duplicados. Cada endpoint cita la funcionalidad (documento 3) o la regla (documento 5) que atiende, y las tablas son las del documento 7.

## Reglas de organización

Estas reglas son obligatorias. Un endpoint que no las cumple no entra.

1. **Un recurso, un controlador.** Cada recurso (pasajeros, recorridos, viajes…) vive en un solo controlador, en una sola ruta base. No hay dos endpoints que hagan lo mismo.
2. **La ruta dice el recurso, no el rol.** No hay rutas por rol (`/conductor/...`, `/padre/...`). Los permisos de cada rol los decide el servicio con la matriz de permisos (A-11), y la respuesta trae solo lo que ese rol puede ver. Hay dos excepciones, con un motivo claro:
   - `/seguimiento`: la vista de la familia de un viaje en curso, que por privacidad tiene otra forma (RN-26).
   - `/admin`: lo que hace el administrador del sistema entre todas las empresas.
3. **Capas fijas.** Ruta → controlador → servicio → repositorio.
   - El **controlador** valida la entrada con Zod, llama a un servicio y arma la respuesta. No tiene reglas de negocio ni toca la base.
   - El **servicio** tiene las reglas de negocio y los permisos. Puede usar otros servicios.
   - El **repositorio** es el único que usa Prisma.
4. **Empresa activa.** La empresa con la que trabaja el usuario viaja en el token (A-04). Cada repositorio filtra por ella. Un dato de otra empresa responde 404 (RN-08).
5. **Acciones que no son altas ni cambios** se escriben como sub-ruta con verbo en infinitivo y `POST`: `/viajes/:id/terminar`, `/invitaciones/aceptar`.
6. **Sin señal.** Lo que manda el celular del conductor acepta lotes y un `idCliente` por elemento. Repetir un envío no duplica nada (V-07, V-13).
7. **Los avisos no se piden.** Ningún endpoint "manda un aviso" suelto: los avisos salen de los servicios cuando pasa el hecho (una marca, un pago), a través del servicio de avisos.

## Convenciones

- **Base:** `/api/v1`. JSON en `camelCase`. Rutas en español, en plural y con guiones (`/mensajes-rapidos`).
- **Autenticación:** `Authorization: Bearer <token de acceso>`. El token de acceso dura 15 minutos y se renueva con el de renovación (A-06).
- **Listas:** paginadas con `?pagina=1&porPagina=50` y filtros por query. Responden `{ datos: [...], total }`.
- **Errores:** `{ error: { codigo, mensaje, campos? } }`, con el mensaje listo para mostrar en lenguaje simple (UX-09). Códigos HTTP: 400 datos inválidos, 401 sin sesión, 403 sin permiso, 404 no existe o es de otra empresa, 409 conflicto con una regla (por ejemplo, un viaje ya en curso), 429 demasiados intentos.
- **Fechas:** con hora en ISO 8601 UTC. Sin hora, como `AAAA-MM-DD` en la zona horaria de la empresa.

## Roles

| Sigla | Rol |
|---|---|
| AS | Administrador del sistema |
| AE | Administrador de la empresa |
| CO | Conductor |
| RE | Responsable del pasajero |
| AU | Autorizado |
| Todos | Cualquier usuario con sesión |
| Público | Sin sesión |

## Mapa de módulos

| N.º | Módulo | Ruta base | Controlador | Servicios |
|---|---|---|---|---|
| 1 | Autenticación | `/auth` | AuthController | AuthService, SesionService, GoogleAppleService |
| 2 | Mi cuenta | `/yo` | CuentaController | UsuarioService, DispositivoService, PreferenciaAvisoService |
| 3 | Términos | `/terminos` | TerminosController | TerminosService |
| 4 | Empresas | `/empresas` | EmpresaController | EmpresaService |
| 5 | Miembros | `/miembros` | MiembroController | MiembroService |
| 6 | Invitaciones | `/invitaciones` | InvitacionController | InvitacionService |
| 7 | Vehículos | `/vehiculos` | VehiculoController | VehiculoService |
| 8 | Destinos | `/destinos` | DestinoController | DestinoService |
| 9 | Pasajeros | `/pasajeros` | PasajeroController | PasajeroService, AusenciaService, PlanSemanalService |
| 10 | Familias y domicilios | `/familias`, `/domicilios` | FamiliaController, DomicilioController | FamiliaService, DomicilioService |
| 11 | Recorridos | `/recorridos` | RecorridoController | RecorridoService, ParadaService, AsignacionService, PlanDelDiaService |
| 12 | Viajes | `/viajes` | ViajeController | ViajeService, MarcaService, UbicacionService |
| 13 | Seguimiento | `/seguimiento` | SeguimientoController | SeguimientoService |
| 14 | Avisos | `/avisos` | AvisoController | AvisoService, PushService |
| 15 | Mensajes | `/mensajes`, `/mensajes-rapidos` | MensajeController, MensajeRapidoController | MensajeService |
| 16 | Mensualidades | `/cuotas` | CuotaController | CuotaService, RecordatorioCuotaService |
| 17 | Membresía | `/membresia` | MembresiaController | MembresiaService, FranjaService |
| 18 | Registro de cambios | `/registro-cambios` | RegistroCambioController | RegistroCambioService |
| 19 | Administración del sistema | `/admin` | AdminEmpresaController, AdminMembresiaController, AdminSistemaController | EmpresaService, MembresiaService, FranjaService, ParametroService, TerminosService, PushService |

Hay además **servicios transversales**, sin controlador propio, que usan los demás:

| Servicio | Qué hace |
|---|---|
| PermisoService | Matriz de permisos: qué rol puede hacer qué sobre qué (A-11). |
| AvisoService | Crea el aviso, respeta las preferencias, lo manda en vivo y por push (N-09). |
| PushService | Habla con Firebase y Apple, guarda cada envío y limpia tokens inválidos (N-14). |
| RegistroCambioService | Guarda cada baja y cambio importante (E-09, RN-71). |
| ParametroService | Lee los parámetros configurables, con caché (P-09). |
| ZonaHorariaService | "Hoy", horarios y vencimientos en la zona de cada empresa (RNF-19). |
| CorreoService | Mails de recuperación de contraseña e invitaciones por mail (A-08). |
| ExportarService | Exporta listados a Excel (C-05, H-07). |

## Endpoints por módulo

### 1. Autenticación · `/auth`

**AuthController** → AuthService, SesionService, GoogleAppleService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| POST | `/auth/registro` | Crea una cuenta con email y contraseña. Si viene un token de invitación, la acepta en el mismo paso. | Público | F-01, A-01 |
| POST | `/auth/ingreso` | Entra con email y contraseña. Devuelve token de acceso, de renovación y empresas. | Público | A-05, A-07 |
| POST | `/auth/google` | Entra o crea la cuenta con Google. Misma cuenta si el email ya existe. | Público | A-17, RN-74 |
| POST | `/auth/apple` | Igual, con Apple (iPhone). | Público | A-17 |
| POST | `/auth/renovar` | Renueva la sesión. Si el token ya se usó, cierra todas las sesiones de esa familia. | Público | A-06 |
| POST | `/auth/salir` | Cierra la sesión actual y borra el token de push del dispositivo. | Todos | A-12 |
| POST | `/auth/salir-de-todos` | Cierra todas las sesiones salvo la actual. | Todos | A-14 |
| POST | `/auth/olvide-contrasena` | Manda el link de recuperación por mail. Responde igual exista o no el email. | Público | A-08 |
| POST | `/auth/restablecer-contrasena` | Cambia la contraseña con el link. Cierra las otras sesiones. | Público | A-08 |
| POST | `/auth/empresa-activa` | Cambia la empresa activa y devuelve un token nuevo. | Todos | A-04 |

### 2. Mi cuenta · `/yo`

**CuentaController** → UsuarioService, DispositivoService, PreferenciaAvisoService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/yo` | Mis datos, mis empresas y roles, y la empresa activa. | Todos | A-02, A-09 |
| PATCH | `/yo` | Cambia nombre, apellido y teléfono. | Todos | A-09 |
| PUT | `/yo/contrasena` | Cambia la contraseña. Cierra las otras sesiones. | Todos | A-09 |
| DELETE | `/yo` | Borrado lógico de la cuenta, con las restricciones de RN-07. | Todos | A-10 |
| POST | `/yo/dispositivos` | Registra o actualiza el token de push del celular. | Todos | A-12 |
| DELETE | `/yo/dispositivos/:token` | Quita un token de push. | Todos | A-12 |
| GET | `/yo/preferencias-avisos` | Tipos de aviso prendidos y minutos de "llegando". | Todos | F-13 |
| PUT | `/yo/preferencias-avisos` | Los cambia. | Todos | F-13 |

### 3. Términos · `/terminos`

**TerminosController** → TerminosService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/terminos/vigentes` | Versiones vigentes de términos, privacidad y consentimiento, y si el usuario ya las aceptó. | Público, Todos | A-15, F-02 |
| POST | `/terminos/:id/aceptar` | Registra que el usuario aceptó esa versión. | Todos | F-02, RN-72 |

### 4. Empresas · `/empresas`

**EmpresaController** → EmpresaService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| POST | `/empresas` | Registra una empresa. El usuario queda como primer administrador y la empresa en prueba. | Todos | P-01, P-14, RN-01 |
| GET | `/empresas/actual` | Datos de la empresa activa. | AE, CO | E-01 |
| PATCH | `/empresas/actual` | Cambia nombre, contacto, país y zona horaria. | AE | E-01 |

### 5. Miembros · `/miembros`

Administradores y conductores de la empresa (tabla `vinculo_empresa`). Un solo controlador para los dos roles, con filtro por rol, para no duplicar "conductores" y "administradores".

**MiembroController** → MiembroService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/miembros?rol=CONDUCTOR` | Lista de administradores o conductores. | AE | E-02 |
| GET | `/miembros/:id` | Un miembro, con sus recorridos asignados. | AE | E-02 |
| PATCH | `/miembros/:id` | Cambia datos del miembro en la empresa. | AE | E-02 |
| DELETE | `/miembros/:id` | Baja lógica del vínculo. Falla con 409 si tiene un viaje en curso; sus recorridos quedan sin conductor y se avisa. | AE | E-02, RN-09 |
| POST | `/miembros/yo-manejo` | Suma el rol conductor al administrador que lo pide. | AE | E-02 |

### 6. Invitaciones · `/invitaciones`

**InvitacionController** → InvitacionService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| POST | `/invitaciones` | Crea una invitación: rol, nombre, celular y, para familias, el pasajero. Devuelve el link y el texto para WhatsApp. | AE, RE | A-01, E-06, F-15, RN-03 |
| GET | `/invitaciones?estado=PENDIENTE` | Invitaciones de la empresa: pendientes, aceptadas o vencidas. | AE | E-08 |
| POST | `/invitaciones/:id/reenviar` | Genera un link nuevo para una pendiente o vencida. | AE, RE | E-08, E-12 |
| DELETE | `/invitaciones/:id` | Cancela una pendiente. | AE | E-08 |
| GET | `/invitaciones/por-token/:token` | Datos para mostrar antes de aceptar (empresa, rol, pasajero). | Público | A-16 |
| POST | `/invitaciones/aceptar` | Acepta con el token y vincula al usuario. | Todos | F-01, A-01 |

### 7. Vehículos · `/vehiculos`

**VehiculoController** → VehiculoService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/vehiculos` | Lista, con filtro de activos. | AE | E-03 |
| POST | `/vehiculos` | Crea un vehículo (también desde el asistente de recorrido). | AE | E-03 |
| GET | `/vehiculos/:id` | Un vehículo. | AE | E-03 |
| PATCH | `/vehiculos/:id` | Cambia matrícula, lugares o conductor habitual. | AE | E-03 |
| POST | `/vehiculos/:id/desactivar` | Lo desactiva (no se borra). | AE | RN-33 |
| POST | `/vehiculos/:id/activar` | Lo vuelve a activar. | AE | E-03 |

### 8. Destinos · `/destinos`

**DestinoController** → DestinoService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/destinos?buscar=` | Destinos de la empresa, por nombre. | AE | R-14 |
| POST | `/destinos` | Crea un destino elegido en el mapa. | AE | R-14 |
| PATCH | `/destinos/:id` | Cambia nombre o ubicación. | AE | R-14 |
| POST | `/destinos/:id/desactivar` | Lo desactiva (no se borra). | AE | RN-33 |
| POST | `/destinos/:id/activar` | Lo vuelve a activar. | AE | R-14 |

### 9. Pasajeros · `/pasajeros`

**PasajeroController** → PasajeroService, AusenciaService, PlanSemanalService.

Para la familia, `GET /pasajeros` devuelve solo sus hijos ("Mis hijos"). No hay otra ruta para eso.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/pasajeros` | Lista con filtros (estado, destino, recorrido). La familia ve solo los suyos, con su estado del día. | AE, RE, AU | E-12, F-03 |
| POST | `/pasajeros` | Alta: nombre, destino, ida y vuelta, y responsable. Crea o reutiliza la familia y la invitación. | AE | E-04, E-06 |
| GET | `/pasajeros/:id` | Ficha del pasajero. El autorizado no recibe domicilios ni cuotas. | AE, RE, AU | E-15, RN-25 |
| PATCH | `/pasajeros/:id` | Cambia nombre, destino por defecto, ida y vuelta. | AE | E-15 |
| PUT | `/pasajeros/:id/documento` | Carga o cambia el documento. Si ya existe en la empresa, 409 y aviso de posible duplicado. | AE, RE | F-16, E-13, RN-20 |
| DELETE | `/pasajeros/:id` | Baja lógica. Sale de sus recorridos. | AE | E-16, RN-14 |
| GET | `/pasajeros/:id/familiares` | Responsables y autorizados del pasajero. | AE, RE | F-14, E-07 |
| DELETE | `/pasajeros/:id/familiares/:usuarioId` | Quita a un autorizado (o a un responsable, si lo hace la empresa). | AE, RE | F-14 |
| GET | `/pasajeros/:id/plan-semanal` | Plan semanal. | AE, RE | R-09 |
| PUT | `/pasajeros/:id/plan-semanal` | Lo carga o reemplaza entero. | AE, RE | R-09, F-16, E-13 |
| GET | `/pasajeros/:id/domicilio-por-fecha` | Cambios de domicilio por fecha, desde hoy. | AE, RE, CO | F-19 |
| POST | `/pasajeros/:id/domicilio-por-fecha` | Crea un cambio para uno o varios días y sentido, con un domicilio ya cargado. Avisa a la empresa y al conductor. | RE | F-19, RN-27 |
| DELETE | `/pasajeros/:id/domicilio-por-fecha/:cambioId` | Lo cancela, hasta que empieza el viaje de ese día. | RE | F-19 |
| GET | `/pasajeros/:id/ausencias` | Ausencias desde hoy. | AE, RE, AU, CO | F-11, V-11 |
| POST | `/pasajeros/:id/ausencias` | Crea una ausencia (hoy, mañana o rango; ida, vuelta o ambos). La familia o la empresa (R-11). | AE, RE | F-11, R-11, N-08 |
| PATCH | `/pasajeros/:id/ausencias/:ausenciaId` | Acorta un rango. | AE, RE | F-11 |
| DELETE | `/pasajeros/:id/ausencias/:ausenciaId` | La cancela ("Sí viaja"), hasta la parada anterior a la suya. | AE, RE | F-11, RN-46 |
| GET | `/pasajeros/:id/asistencia?desde=&hasta=` | Viajes, "no está" y ausencias del período. | AE | H-03 |

### 10. Familias y domicilios · `/familias`, `/domicilios`

**FamiliaController** → FamiliaService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/familias/:id` | Familia con sus pasajeros, responsables y domicilios. | AE, RE | F-16 |
| POST | `/familias/:id/confirmar-datos` | Último paso del asistente: confirma los datos. Pasa los pasajeros a "Listo para asignar" y avisa a la empresa. | RE, AE | F-16, N-18 |

**DomicilioController** → DomicilioService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/familias/:id/domicilios` | Domicilios de la familia. | AE, RE | E-05 |
| POST | `/familias/:id/domicilios` | Agrega un domicilio. | AE, RE | F-16, E-13 |
| PATCH | `/domicilios/:id` | Cambia un domicilio. Si un pasajero asignado lo usa, crea un cambio pendiente y no lo aplica. | AE, RE | E-14, RN-23 |
| DELETE | `/domicilios/:id` | Lo desactiva, si ningún plan lo usa. | AE, RE | E-05 |
| GET | `/domicilios/cambios-pendientes` | Cambios esperando que la empresa los acepte. | AE | E-14 |
| POST | `/domicilios/cambios-pendientes/:id/aceptar` | Lo acepta y recalcula la parada desde el próximo viaje. | AE | E-14 |
| POST | `/domicilios/cambios-pendientes/:id/rechazar` | Lo rechaza y avisa a la familia. | AE | E-14 |

### 11. Recorridos · `/recorridos`

**RecorridoController** → RecorridoService, ParadaService, AsignacionService, PlanDelDiaService.

El asistente (R-04) no tiene endpoints propios: crea un recorrido en borrador y lo va completando con los mismos endpoints que se usan para editar.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/recorridos` | Lista con filtros (estado, destino, conductor, día). | AE, CO | R-17 |
| POST | `/recorridos` | Crea un borrador. Con `idaYVuelta: true` crea los dos sentidos enlazados. | AE | R-04, R-05 |
| GET | `/recorridos/:id` | Recorrido completo: destinos, paradas con sus pasajeros, días, horario, vehículo y conductor. | AE, CO | R-03 |
| PATCH | `/recorridos/:id` | Cambia nombre, días, horario, vehículo, conductor y paso del asistente. | AE | R-06, R-07 |
| PUT | `/recorridos/:id/destinos` | Reemplaza la lista ordenada de destinos, con sus horarios. | AE | R-12 |
| GET | `/recorridos/:id/pasajeros` | Pasajeros asignados, con fechas desde y hasta. | AE | R-08 |
| POST | `/recorridos/:id/pasajeros` | Asigna pasajeros (solo "Listos para asignar"). Crea o reutiliza su parada con menos desvío. | AE | R-02, R-08, RN-22, RN-31 |
| PATCH | `/recorridos/:id/pasajeros/:pasajeroId` | Cambia sus fechas desde y hasta. | AE | R-08 |
| DELETE | `/recorridos/:id/pasajeros/:pasajeroId` | Lo saca del recorrido. Borra la parada si queda vacía y nunca se usó. | AE | RN-32 |
| PUT | `/recorridos/:id/paradas/orden` | Guarda el orden nuevo y recalcula las horas. | AE | R-01 |
| POST | `/recorridos/:id/paradas` | Crea una parada a mano. | AE | R-16 |
| PATCH | `/recorridos/:id/paradas/:paradaId` | Cambia nombre, ubicación u hora estimada. | AE | R-06, R-16 |
| DELETE | `/recorridos/:id/paradas/:paradaId` | Borra una parada vacía. | AE | RN-32 |
| GET | `/recorridos/:id/dia?fecha=` | Cómo queda el recorrido ese día: paradas y destinos del plan, ausencias y ocupación por tramo. | AE, CO | R-15, R-10 |
| POST | `/recorridos/:id/confirmar` | Pasa un borrador a activo, después de revisar. | AE | R-04 |
| POST | `/recorridos/:id/activar` | Vuelve a activar. | AE | R-17 |
| POST | `/recorridos/:id/desactivar` | Lo desactiva. | AE | R-17 |
| DELETE | `/recorridos/:id` | Borra un borrador o un recorrido sin viajes. Con viajes, 409. | AE | RN-32 |

### 12. Viajes · `/viajes`

**ViajeController** → ViajeService, MarcaService, UbicacionService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/viajes/hoy` | Recorridos de hoy del conductor, con "Iniciar" o "Seguir" y cuántos no viajan. | CO | V-01, V-11 |
| POST | `/viajes` | Inicia un viaje (`recorridoId`, `idCliente`). Copia paradas y pasajeros del día. 409 si ya hay uno en curso. | CO | V-02, V-03, RN-40, RN-41 |
| GET | `/viajes/:id` | Viaje completo para el conductor: paradas, pasajeros y estados. | CO, AE | V-04 |
| POST | `/viajes/:id/marcas` | Lote de marcas (`viajePasajeroId`, `estado`, `idCliente`, `tomadaEn`, `corrigeMarcaId?`). Valida RN-47 y dispara los avisos. | CO | V-05, V-06, V-07, V-13 |
| POST | `/viajes/:id/paradas/:viajeParadaId/llegada` | "Llegué a [destino]": marca bajados a los de ese destino. | CO | V-08, RN-43 |
| POST | `/viajes/:id/paradas/:viajeParadaId/salida` | "Salí de [destino]": abre el seguimiento de esas familias. 409 si falta marcar a alguien. | CO | V-18, RN-47 |
| POST | `/viajes/:id/ubicaciones` | Lote de puntos del GPS. Los atrasados se aceptan aunque el viaje esté terminado. | CO | V-12, V-13, RN-44 |
| GET | `/viajes/:id/pendientes` | Lo que quedó sin marcar, para la confirmación de terminar. | CO | V-09 |
| POST | `/viajes/:id/terminar` | Termina el viaje. | CO, AE | V-09, RN-44 |
| POST | `/viajes/:id/cancelar` | Cancela, con motivo opcional, y avisa a las familias. | CO, AE | V-10 |
| GET | `/viajes` | Historial con filtros (fechas, recorrido, destino, conductor). El conductor ve solo los suyos. | AE, CO | V-16, H-07 |
| GET | `/viajes/exportar` | El historial filtrado, en Excel. | AE | H-07 |
| GET | `/viajes/:id/ubicaciones` | Camino recorrido, kilómetros y duración. | AE | H-01 |
| GET | `/viajes/en-curso` | Flota en vivo de la empresa. | AE | E-10 |

### 13. Seguimiento · `/seguimiento`

Vista de la familia. Solo devuelve lo que la familia puede ver: el micro, su parada, su destino, la línea de tiempo con las paradas ajenas agrupadas y cuánto falta. Fuera de la ventana de seguimiento no devuelve ubicación.

**SeguimientoController** → SeguimientoService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/seguimiento/pasajeros/:pasajeroId` | Estado del día del pasajero y, si está en su ventana, el viaje: frase, ubicación del micro, cuánto falta, línea de tiempo, conductor y vehículo. | RE, AU | F-04 a F-10, RN-26, RN-50 |

### 14. Avisos · `/avisos`

**AvisoController** → AvisoService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/avisos` | Bandeja, más nuevos primero. | Todos | F-12 |
| GET | `/avisos/no-leidos` | Cantidad de no leídos. | Todos | F-12 |
| POST | `/avisos/:id/leer` | Marca uno como leído. | Todos | F-12 |
| POST | `/avisos/leer-todos` | Marca todos como leídos. | Todos | F-12 |

### 15. Mensajes · `/mensajes`, `/mensajes-rapidos`

**MensajeController** → MensajeService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/mensajes` | Mis mensajes, mandados y recibidos. | Todos | N-10 |
| POST | `/mensajes` | Manda un mensaje con alcance: todas, recorrido, destino, familia o a la empresa (desde la familia). Valida RN-55. | AE, CO, RE | N-10, N-11, N-17, F-18, V-19 |
| GET | `/mensajes/:id` | Un mensaje con sus respuestas y, para el autor, quiénes lo leyeron. | Todos | N-13, N-19 |
| POST | `/mensajes/:id/responder` | Responde. La respuesta la ve solo el autor. | RE, AE | N-13, RN-54 |
| POST | `/mensajes/:id/leer` | Marca como leído. | Todos | N-19 |

No hay endpoint para borrar mensajes (N-20).

**MensajeRapidoController** → MensajeService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/mensajes-rapidos` | Frases generales y de la empresa. | AE, CO | N-12 |
| POST | `/mensajes-rapidos` | Agrega una frase de la empresa. | AE | N-12 |
| PATCH | `/mensajes-rapidos/:id` | La cambia o la ordena. | AE | N-12 |
| DELETE | `/mensajes-rapidos/:id` | La desactiva. | AE | N-12 |

### 16. Mensualidades · `/cuotas`

Todo el módulo responde 404 si la empresa lo tiene apagado (C-01), salvo la configuración.

**CuotaController** → CuotaService, RecordatorioCuotaService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/cuotas/configuracion` | Configuración del módulo. | AE | C-01 |
| PUT | `/cuotas/configuracion` | Prende o apaga, día por defecto, recordatorios, texto y permiso del conductor. | AE | C-01, C-06, C-07, C-12 |
| GET | `/cuotas/familias` | Listado con estado calculado (al día, por vencer, vencida) y "debe desde", filtros y resumen del mes. | AE, CO* | C-03, C-05, C-11 |
| GET | `/cuotas/familias/exportar` | El listado filtrado, en Excel. | AE | C-05 |
| GET | `/cuotas/familias/:familiaId` | Estado, vencimiento e historial de una familia. El responsable ve solo la suya. | AE, CO*, RE | C-09, C-10 |
| PATCH | `/cuotas/familias/:familiaId` | Día de vencimiento propio de la familia. | AE | C-02 |
| POST | `/cuotas/familias/:familiaId/pagos` | Registra un mes pagado. Corta los recordatorios y avisa a la familia. | AE, CO* | C-04, C-08 |
| DELETE | `/cuotas/pagos/:pagoId` | Deshace un pago. | AE, CO* | C-04 |

\* Según el permiso que la empresa le dio al conductor (C-12).

### 17. Membresía · `/membresia`

Lo que ve la empresa de su membresía con el sistema.

**MembresiaController** → MembresiaService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/membresia/plan` | "Tu plan": pasajeros activos, franja, monto, días de prueba, vencimiento y estado. | AE | P-17, P-14 |
| GET | `/membresia/meses` | Historial: cada mes pagado o no, con pasajeros, franja y monto. | AE | P-07 |

### 18. Registro de cambios · `/registro-cambios`

**RegistroCambioController** → RegistroCambioService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/registro-cambios` | Bajas y cambios de la empresa, con filtro por entidad, pasajero y fechas. | AE | E-09 |

### 19. Administración del sistema · `/admin`

Solo para el administrador del sistema. Para ver o cambiar los datos de una empresa (sus familias, recorridos y demás), entra a esa empresa (P-12) y usa los mismos endpoints de los módulos 4 a 18. Así P-10 y P-11 no necesitan endpoints propios ni hay listados duplicados.

**AdminEmpresaController** → EmpresaService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/admin/empresas` | Todas las empresas, con estado, membresía, pasajeros y conductores. | AS | P-03 |
| GET | `/admin/empresas/:id` | Una empresa. | AS | P-03 |
| PATCH | `/admin/empresas/:id/estado` | Cambia el estado (activa, suspendida, de baja). | AS | P-02 |
| POST | `/admin/empresas/:id/entrar` | Devuelve un token con esa empresa activa, marcado como del administrador. | AS | P-12, P-10, P-11 |
| GET | `/admin/viajes-en-curso` | Todos los viajes en curso de todas las empresas. | AS | P-13 |

**AdminMembresiaController** → MembresiaService, FranjaService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/admin/franjas` | Franjas vigentes e históricas. | AS | P-05 |
| POST | `/admin/franjas` | Crea una franja. 409 si se superpone. | AS | P-05, RN-11 |
| POST | `/admin/franjas/:id/cerrar` | Cierra la vigencia de una franja. | AS | RN-11 |
| GET | `/admin/membresias?mes=&estado=` | Meses de membresía de todas las empresas. | AS | P-07 |
| POST | `/admin/membresias/:id/pagos` | Registra el pago de un mes (manual). Reactiva la empresa si estaba suspendida. | AS | P-18, P-16 |

**AdminSistemaController** → ParametroService, TerminosService, PushService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/admin/parametros` | Parámetros con valor actual y por defecto. | AS | P-09 |
| PUT | `/admin/parametros/:clave` | Cambia un parámetro. | AS | P-09 |
| GET | `/admin/terminos` | Versiones publicadas. | AS | P-19 |
| POST | `/admin/terminos` | Publica una versión nueva. | AS | P-19 |
| GET | `/admin/terminos/:id/aceptaciones` | Quién aceptó esa versión y cuándo. | AS | P-19 |
| GET | `/admin/envios-push?estado=FALLIDO` | Envíos de push fallidos. | AS | N-14 |

### Salud

| Método | Ruta | Qué hace | Quién |
|---|---|---|---|
| GET | `/salud` | Responde si la API y la base están bien. Para el monitoreo (RNF-16). | Público |

## Tiempo real (Socket.IO)

Una sola conexión por usuario, autenticada con el token de acceso. El servidor la suma solo a las salas que le corresponden; el cliente no elige salas.

| Sala | Quién entra | Eventos que recibe |
|---|---|---|
| `usuario:{id}` | Cada usuario | `aviso:nuevo`, `aviso:retirado`, `mensaje:nuevo` |
| `empresa:{id}` | AE | `viaje:iniciado`, `viaje:terminado`, `viaje:ubicacion` (flota en vivo, E-10) |
| `viaje:{id}:conductor` | El conductor del viaje | `pasajero:ausencia` (cambios de último momento, V-11), `pasajero:domicilio-del-dia` |
| `seguimiento:{viajeId}:{pasajeroId}` | La familia, solo dentro de su ventana | `seguimiento:ubicacion`, `seguimiento:estado` (ya filtrados, RN-26, RN-50) |

**Ida y vuelta de las posiciones.** El celular del conductor no usa el socket para mandar: marcas y ubicaciones van al servidor por HTTP en lotes, para que no se pierdan sin señal. El servidor las reenvía al instante por socket a quien corresponde: la familia, dentro de su ventana, y la empresa. El celular de la familia no pide la posición: le llega sola. Solo al abrir la pantalla del viaje la pide una vez, para mostrar dónde está el micro en ese momento.

## Tareas programadas

No son endpoints: las corre el servidor solo.

| Tarea | Cuándo | Qué hace | Ref. |
|---|---|---|---|
| Viaje demorado | Cada minuto | Avisa los viajes que no empezaron X minutos después de su hora. | N-07, RN-52 |
| Cierre de viajes viejos | Cada hora | Cierra los viajes que quedaron en curso de días anteriores. | RN-45 |
| Fin de la prueba | Cada hora | Pasa a activa la empresa cuya prueba terminó. | P-14 |
| Cierre mensual | Fin de mes de cada zona horaria | Cierra el mes de membresía de cada empresa con su franja más alta. | P-06, RN-10 |
| Vencimiento y suspensión | Cada hora | Recordatorios de membresía, aviso fijo y suspensión automática. | P-15, P-16, RN-13 |
| Recordatorios de cuotas | Cada 15 minutos | Manda los recordatorios a la hora configurada de cada empresa. | C-06 |
| Retención | Cada noche | Borra el histórico de más de 90 días y limpia tablas técnicas. | H-05, RN-70 |
| Limpieza de push | Cada noche | Borra los tokens marcados como inválidos. | N-14 |

## Control: funcionalidades sin endpoint propio

Estas funcionalidades no necesitan un endpoint propio. Se resuelven así:

| Funcionalidad | Cómo se resuelve |
|---|---|
| A-03, A-11 | PermisoService, en todos los endpoints. |
| A-13, A-15, A-16 | Pantallas de la app; usan `/terminos/vigentes` e `/invitaciones/por-token/:token`. |
| E-17, E-18 | Pantallas; usan los mismos endpoints que la web. |
| N-01 a N-08, N-15, N-16, N-18 | AvisoService, disparado por los servicios de viajes, pasajeros y domicilios. |
| N-09, N-14 | AvisoService y PushService. |
| P-04 | ZonaHorariaService. |
| P-10, P-11 | Entrar a la empresa (P-12) y usar sus endpoints. |
| R-13, R-15 | PlanDelDiaService, usado por `/recorridos/:id/dia` y al iniciar un viaje. |
| V-14, V-15, V-17 | Pantallas de la app; V-15 usa `/viajes/:id`. |
| H-05 | Tarea programada de retención. |
| H-06 | PermisoService y SeguimientoService. |
