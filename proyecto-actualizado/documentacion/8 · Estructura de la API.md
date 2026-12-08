# 8 · Estructura de la API

8 de diciembre de 2026 · Documento 8 del set. Sale de los documentos 1 a 6 y del modelo de datos (documento 7). Todavía no tiene código.

Este documento define cómo se organiza la API de MICROS: los módulos, qué servicios y controladores tiene cada uno y la lista completa de endpoints. La idea es que cada endpoint tenga **un solo lugar** y que no haya endpoints mezclados ni duplicados. Si mañana hace falta uno nuevo, primero se agrega acá y después se programa.

## 1. Tecnología

La misma de hoy (D-14): Node 20, Express 5, TypeScript, Prisma 7 con MySQL 8, Zod para validar, Socket.IO para tiempo real y push con Expo (Firebase en Android y APNs en iPhone). Todo el código en español, como hoy.

## 2. Reglas para que no se mezcle nada

Estas reglas son obligatorias. Una revisión de código que no las cumpla no se aprueba.

1. **Un endpoint, un público.** Toda ruta empieza por el público que la usa: `/publico`, `/auth`, `/cuenta`, `/mapas`, `/empresa`, `/conductor`, `/familia` o `/sistema`. El prefijo define qué controles de acceso se aplican y qué forma tiene la respuesta. No hay rutas que respondan distinto según el rol de quien llama.
2. **Un recurso, un módulo dueño.** Cada tabla tiene un solo módulo dueño (sección 5), que es el único que la escribe. Si otro módulo necesita cambiarla, llama al servicio del dueño. Así una regla de negocio vive en un solo lugar.
3. **El controlador es fino.** Valida con Zod, llama a **un** método de servicio y arma la respuesta. No usa Prisma ni decide reglas de negocio.
4. **El servicio no conoce Express.** Recibe los datos y el contexto (usuario, empresa activa) y devuelve datos o lanza un `ErrorHttp`. Así se puede probar solo.
5. **Una acción, un endpoint.** Dentro de un mismo público no hay dos endpoints que hagan lo mismo. Si dos públicos hacen la misma acción (por ejemplo, la familia y la empresa cargan un domicilio), son dos endpoints finos sobre el **mismo** método del servicio. Están todos listados en la sección 7.
6. **Mismos endpoints para la app y la web.** No hay rutas "de la app" (como el `/api/app/...` de hoy). Una pantalla de la web y una de la app que muestran lo mismo usan el mismo endpoint.
7. **Verbos con un solo significado:**
   - `GET` lee y nunca cambia nada.
   - `POST /recurso` crea. `POST /recurso/:id/<verbo>` ejecuta una acción: `cancelar`, `desactivar`, `aceptar`, `deshacer`, etc.
   - `PATCH /recurso/:id` cambia algunos campos.
   - `PUT` reemplaza un subrecurso entero: el documento, el plan semanal, la configuración, el recorrido que arma el asistente.
   - `DELETE` solo se usa para lo que se borra de verdad: un borrador o el token de push de un celular. Las bajas son lógicas (RN-71) y se hacen con una acción (`POST /:id/dar-de-baja` o `/desactivar`).
8. **Nombres.** Las URL van en español, en plural y en `kebab-case` (`/mensajes-rapidos`). El JSON va en `camelCase`.
9. **Los permisos salen de esta lista.** La matriz de permisos de los tests (A-11, RNF-18) se arma con los endpoints de este documento: cada uno se prueba con cada rol.

## 3. Convenciones de la API

| Tema | Convención |
|---|---|
| Base | `/api/v1`. Todas las rutas de este documento cuelgan de ahí. |
| Empresa activa | Header `x-empresa-id` en `/empresa` y `/conductor`. Si el usuario tiene una sola empresa, se toma esa. El administrador del sistema puede mandar cualquiera (P-12). |
| Sesión | `Authorization: Bearer <token de acceso>`. El token de acceso dura 15 minutos y se renueva con `/auth/renovar` (A-06). |
| Fechas | Fechas `AAAA-MM-DD`, horas `HH:MM` y meses `AAAA-MM`, en la zona de la empresa. Los instantes van en ISO 8601 UTC (`2026-12-08T10:30:00.000Z`). Los días de la semana van de `1` (lunes) a `7` (domingo). |
| Listas | Siempre `{ items: [...] }`. Las largas (avisos, mensajes, historial) se paginan con `?cursor=&limite=` y devuelven `siguienteCursor`. |
| Errores | `{ error: "texto para mostrar", codigo: "CODIGO", detalles? }`. Un dato de otra empresa o de otra familia responde siempre `404` (RN-08), nunca `403`. |
| Acciones sin señal | Lo que manda la cola del conductor lleva `idCliente` (un uuid que genera el celular). La misma acción con el mismo `idCliente` se registra una sola vez (V-07, V-13). |
| Excel | Los endpoints `/exportar` devuelven un `.xlsx` con los mismos filtros que la lista. |
| Mapas | El proveedor (OpenStreetMap o Google) se elige por configuración del servidor, como hoy (RNF-20). |

### Códigos de error comunes

| HTTP | Código | Cuándo |
|---|---|---|
| 400 | `DATOS_INVALIDOS` | El body o los parámetros no pasan la validación (con detalle por campo). |
| 400 | `EMPRESA_REQUERIDA` | El usuario tiene varias empresas y no mandó `x-empresa-id`. |
| 401 | `NO_AUTENTICADO` | Falta el token o no sirve. |
| 401 | `TOKEN_VENCIDO` | El único 401 que la app resuelve renovando la sesión. |
| 403 | `SIN_PERMISO` | El rol no alcanza para esa acción. |
| 403 | `EMPRESA_NO_HABILITADA` | La empresa está suspendida o de baja (RN-05). |
| 403 | `CONSENTIMIENTO_PENDIENTE` | La familia no aceptó la versión vigente del consentimiento (F-02). |
| 404 | `NO_ENCONTRADO` | No existe o es de otra empresa o familia. |
| 409 | `EN_CONFLICTO` + uno específico | Una regla de negocio lo impide: `VIAJE_EN_CURSO`, `RECORRIDO_NO_ES_HOY`, `VIAJE_CERRADO`, `VIAJE_CON_PENDIENTES`, `DOCUMENTO_DUPLICADO`, `DOMICILIO_REQUERIDO`, `ULTIMO_ADMINISTRADOR`, `CONDUCTOR_EN_VIAJE`, `CUENTA_NO_BORRABLE`, `AUSENCIA_NO_CANCELABLE`, `FUERA_DE_PLAZO`, `FRANJA_SUPERPUESTA`. |
| 410 | `INVITACION_USADA` / `INVITACION_VENCIDA` | El link ya se usó o venció (F-01). |
| 429 | `INGRESO_BLOQUEADO` | Demasiados intentos (A-07). |

## 4. Públicos y controles de acceso

Cada prefijo pasa por una cadena fija de middlewares, en este orden.

| Prefijo | Quién | Middlewares |
|---|---|---|
| `/publico` | Cualquiera, sin sesión | Límite de pedidos por IP |
| `/auth` | Cualquiera (salir y salir de todos, con sesión) | Límite de pedidos; `autenticar` donde hace falta |
| `/cuenta` | Cualquier usuario con sesión | `autenticar` |
| `/mapas` | Cualquier usuario con sesión | `autenticar` |
| `/empresa` | Administrador de la empresa; el administrador del sistema entra a cualquiera (P-12) | `autenticar` → `resolverEmpresa` → `exigirRol('administrador')` → `exigirEmpresaHabilitada` |
| `/conductor` | Conductor de la empresa activa | `autenticar` → `resolverEmpresa` → `exigirRol('conductor')` → `exigirEmpresaHabilitada` |
| `/familia` | Responsables y autorizados | `autenticar` → `cargarFamilias` → `exigirConsentimiento`. Algunos endpoints suman `exigirResponsable` (marcados con **R**). |
| `/sistema` | Administrador del sistema | `autenticar` → `exigirAdminSistema` |

Detalles que importan:

- **`/familia` no usa empresa activa.** Una familia ve a todos sus hijos aunque viajen con empresas distintas (F-03). `cargarFamilias` trae las familias activas del usuario en empresas habilitadas, y cada dato que se devuelve dice de qué empresa es.
- **Empresa suspendida con viajes en curso (P-02):** `exigirEmpresaHabilitada` deja pasar solo lo que hace falta para terminar un viaje que ya estaba en curso (eventos, ubicaciones, terminar). No deja iniciar viajes nuevos.
- **Cuotas apagadas (RN-60):** con el módulo apagado, todo endpoint de cuotas responde `404`, para cualquier público.
- **Conductor y cuotas (C-12):** `/conductor/cuotas` exige que la empresa le dé al conductor permiso de ver o de registrar.
- **Administrador del sistema dentro de una empresa (P-12):** todo lo que hace queda en `registro_auditoria` con `como_admin_sistema = true`.

## 5. Módulos y tablas de cada uno

Hay 16 módulos de negocio, más una carpeta `comun` con lo compartido.

| Módulo | Qué hace | Tablas de las que es dueño | Fichas |
|---|---|---|---|
| `auth` | Ingreso, sesiones, Google y Apple, recuperar contraseña | `token_renovacion`, `recuperacion_contrasena`, `identidad_externa` | A-05 a A-08, A-14, A-17 |
| `cuenta` | Perfil, borrar la cuenta, dispositivos, aceptaciones | `usuario`, `dispositivo`, `aceptacion_documento` | A-09, A-10, A-12, F-02 |
| `empresas` | Registro, datos, estados y equipo (administradores y conductores) | `empresa`, `vinculo_empresa` | P-01 a P-04, E-01, E-02 |
| `invitaciones` | Invitar, reenviar, cancelar y aceptar | `invitacion` | A-01, A-13, A-16, E-06, E-08, F-01, F-15 |
| `pasajeros` | Alta, ficha, documento, estado y baja | `pasajero` | E-04, E-12, E-15, E-16 |
| `familias` | Familias, integrantes, domicilios, plan semanal y cambios por fecha | `familia`, `familia_integrante`, `familia_pasajero`, `domicilio`, `solicitud_cambio_domicilio`, `plan_semanal`, `cambio_domicilio_fecha` | E-05, E-07, E-13, E-14, F-14, F-16, F-19, R-09 |
| `ausencias` | No viaja, de la familia o de la empresa | `ausencia` | F-11, R-11, RN-46 |
| `lugares` | Destinos y búsqueda en el mapa | `destino` | R-14, F-16 |
| `vehiculos` | Camionetas | `vehiculo` | E-03 |
| `recorridos` | Asistente, paradas, asignaciones y paradas del día | `recorrido`, `parada`, `parada_domicilio`, `asignacion`, `borrador_recorrido` | R-01 a R-17 |
| `viajes` | Hoy, iniciar, marcar, GPS, terminar, seguimiento e historial | `viaje`, `viaje_parada`, `viaje_pasajero`, `viaje_evento`, `ubicacion` | V-01 a V-19, F-04 a F-10, E-10, H-01, H-03, H-07, P-13 |
| `avisos` | Avisos, push y preferencias | `aviso`, `envio_push`, `preferencia_aviso` | N-01 a N-09, N-14 a N-18, F-12, F-13 |
| `mensajes` | Mensajes, respuestas, leídos y mensajes rápidos | `mensaje`, `mensaje_destinatario`, `mensaje_rapido` | N-10 a N-13, N-17, N-19, N-20, F-18, V-19 |
| `cuotas` | Mensualidades de las familias | `configuracion_cuotas`, `pago_cuota`, `recordatorio_cuota` | C-01 a C-12 |
| `membresia` | Franjas, meses, vencimiento, suspensión y prueba | `franja`, `periodo_membresia`, `pago_membresia` | P-05 a P-07, P-14 a P-18 |
| `sistema` | Parámetros, documentos legales y auditoría | `parametro`, `documento_legal`, `registro_auditoria` | P-09, P-19, E-09, A-15 |

Además hay dos carpetas que no son módulos de negocio: `tiempoReal` (Socket.IO, sección 8) y `tareas` (tareas programadas, sección 9). Ninguna de las dos tiene tablas propias: solo llaman a los servicios de los módulos.

### Estructura de carpetas

```text
src/
├── app.ts                      monta los 8 prefijos
├── servidor.ts                 HTTP + Socket.IO + tareas
├── rutas/                      un archivo por público; solo monta los routers de los módulos
│   ├── publicoRoutes.ts
│   ├── authRoutes.ts
│   ├── cuentaRoutes.ts
│   ├── mapasRoutes.ts
│   ├── empresaRoutes.ts
│   ├── conductorRoutes.ts
│   ├── familiaRoutes.ts
│   └── sistemaRoutes.ts
├── comun/
│   ├── middleware/             autenticar, resolverEmpresa, exigirRol, cargarFamilias,
│   │                           exigirConsentimiento, exigirAdminSistema, validar, manejadorErrores
│   ├── acceso/accesoService.ts qué pasajeros, recorridos y viajes puede ver cada usuario
│   ├── errores.ts              ErrorHttp y códigos
│   ├── fechas.ts               hoy en la zona de la empresa, meses, días de la semana
│   ├── esquemas.ts             esquemas Zod comunes (uuid, fecha, hora, punto)
│   ├── baseDeDatos.ts
│   └── registro.ts             log en una línea JSON
├── modulos/
│   └── <modulo>/
│       ├── controladores/      <publico><Recurso>Controller.ts, uno por público y recurso
│       ├── servicios/          <recurso>Service.ts
│       ├── <modulo>Routes.ts   un router por público, que exporta el módulo
│       └── <modulo>Esquemas.ts validaciones Zod del módulo
├── tiempoReal/
└── tareas/
```

## 6. Endpoints por módulo

En cada módulo: sus servicios, sus controladores y sus endpoints. En la columna **Ficha** está la funcionalidad del documento 6 que cubre.

### 6.1 `auth`

**Servicios**
- `sesionService`: emite, renueva y revoca tokens; detecta un token robado (A-06); cierra todas las sesiones.
- `ingresoService`: email y contraseña, bloqueo por intentos (A-07), Google y Apple (A-17). Si el email no tiene cuenta, la crea con `cuentaService`, sin vínculos (RN-74).
- `recuperacionService`: link por mail de un solo uso (A-08).

**Controladores:** `authController`.

| Método | Ruta | Qué hace | Ficha |
|---|---|---|---|
| POST | `/auth/ingresar` | Email y contraseña. Devuelve los tokens y el resumen de la cuenta. | A-05, A-07 |
| POST | `/auth/google` | Ingresa con el token de Google. Si el email es nuevo, crea la cuenta sin vínculos. | A-17 |
| POST | `/auth/apple` | Lo mismo con Apple (solo iPhone). | A-17 |
| POST | `/auth/renovar` | Rota el token de renovación. | A-06 |
| POST | `/auth/salir` | Cierra esta sesión. | A-06 |
| POST | `/auth/salir-de-todos` | Cierra todas las sesiones salvo la actual. Con sesión. | A-14 |
| POST | `/auth/recuperar-contrasena` | Manda el link por mail. Responde siempre lo mismo. | A-08 |
| POST | `/auth/restablecer-contrasena` | Cambia la contraseña con el link y cierra todas las sesiones. | A-08 |

### 6.2 `cuenta`

**Servicios**
- `cuentaService`: crea usuarios (lo usan `auth`, `empresas` e `invitaciones`), perfil, cambio de contraseña y borrado lógico con sus controles (RN-07).
- `dispositivoService`: tokens de push.
- `aceptacionService`: qué documentos legales le faltan aceptar y registrar la aceptación.

**Controladores:** `cuentaController`, `cuentaDispositivosController`.

| Método | Ruta | Qué hace | Ficha |
|---|---|---|---|
| GET | `/cuenta` | Perfil; sus empresas con sus roles (administrador, conductor, responsable, autorizado) y avisos fijos (membresía vencida); documentos legales pendientes de aceptar. | A-02, A-04, A-09, F-02 |
| PATCH | `/cuenta` | Cambia nombre, apellido y teléfono. | A-09 |
| PUT | `/cuenta/contrasena` | Cambia la contraseña y cierra las otras sesiones. | A-09 |
| POST | `/cuenta/borrar` | Borrado lógico. `409 CUENTA_NO_BORRABLE` si es el único administrador de una empresa activa o tiene un viaje en curso. | A-10 |
| POST | `/cuenta/aceptaciones` | Acepta una versión de términos, privacidad o consentimiento. | F-02, P-19 |
| POST | `/cuenta/dispositivos` | Registra el token de push del celular. | A-12 |
| DELETE | `/cuenta/dispositivos/:tokenPush` | Lo borra al cerrar sesión. | A-12 |

Los avisos del usuario también cuelgan de `/cuenta`, pero son del módulo `avisos` (6.12).

### 6.3 `empresas`

**Servicios**
- `empresaService`: registro (crea la empresa en prueba, el usuario y su vínculo de administrador, P-01), datos, cambios de estado (P-02) y listado del sistema (P-03).
- `equipoService`: administradores y conductores. "Yo manejo" (E-02), baja de un rol con sus controles (RN-09: no con un viaje en curso, recorridos sin conductor y aviso a los administradores; no al último administrador).

**Controladores:** `publicoEmpresasController`, `empresaDatosController`, `empresaEquipoController`, `sistemaEmpresasController`.

| Método | Ruta | Qué hace | Ficha |
|---|---|---|---|
| POST | `/publico/empresas` | Registrar mi empresa: empresa, país, zona horaria y la persona (email y contraseña, o token de Google o Apple). Queda en prueba. | P-01, P-14 |
| GET | `/empresa/datos` | Datos de la empresa. | E-01 |
| PATCH | `/empresa/datos` | Cambia nombre, contacto, país y zona horaria. | E-01 |
| GET | `/empresa/equipo` | Administradores y conductores, con sus roles. Filtro `?rol=`. | E-02 |
| GET | `/empresa/equipo/:usuarioId` | Una persona del equipo, con sus recorridos. | E-02 |
| PATCH | `/empresa/equipo/:usuarioId` | Cambia sus datos de contacto. | E-02 |
| POST | `/empresa/equipo/:usuarioId/dar-de-baja` | Da de baja uno de sus roles (`{ rol }`). | E-02, RN-09 |
| POST | `/empresa/equipo/yo-manejo` | Le suma el rol de conductor a quien llama. | E-02 |
| GET | `/sistema/empresas` | Empresas con estado, membresía, pasajeros activos y conductores. Filtros por estado y membresía. | P-03 |
| GET | `/sistema/empresas/:id` | Una empresa con su detalle. | P-03 |
| POST | `/sistema/empresas/:id/suspender` | La suspende. Los viajes en curso pueden terminar. | P-02 |
| POST | `/sistema/empresas/:id/reactivar` | La reactiva. | P-02 |
| POST | `/sistema/empresas/:id/dar-de-baja` | La da de baja. | P-02 |

Para ver las familias y los recorridos de una empresa (P-10, P-11), el administrador del sistema **entra a la empresa** (P-12) y usa `/empresa/familias` y `/empresa/recorridos`. No hay endpoints repetidos en `/sistema` para eso.

### 6.4 `invitaciones`

**Servicios**
- `invitacionService`: crea (valida quién puede invitar a quién, RN-03), reenvía con un link nuevo, cancela, muestra y acepta. Al aceptar crea la cuenta con `cuentaService` o usa la que ya tiene, y crea el vínculo con `equipoService` o el integrante con `familiaService`. Si el responsable ya está en la familia de un hermano, no hace falta otra invitación (E-06).

**Controladores:** `publicoInvitacionesController`, `empresaInvitacionesController`, `familiaInvitacionesController`.

| Método | Ruta | Qué hace | Ficha |
|---|---|---|---|
| GET | `/publico/invitaciones/:token` | Qué empresa invita, con qué rol y para qué pasajero; si el email ya tiene cuenta. | F-01, A-16 |
| POST | `/publico/invitaciones/:token/aceptar` | Crea la cuenta (o usa la sesión, si viene) y la vincula. | F-01, A-01 |
| POST | `/empresa/invitaciones` | Invita a un administrador, conductor, responsable o autorizado. Devuelve el link para WhatsApp. | A-01, E-06 |
| GET | `/empresa/invitaciones` | Pendientes, aceptadas y vencidas (`?estado=`). | E-08 |
| POST | `/empresa/invitaciones/:id/reenviar` | Link nuevo, con la vigencia renovada. | E-08, E-12 |
| POST | `/empresa/invitaciones/:id/cancelar` | Cancela una pendiente. | E-08 |
| POST | `/familia/invitaciones` **R** | Invita a otro responsable o a un autorizado de su familia. | F-15 |

### 6.5 `pasajeros`

**Servicios**
- `pasajeroService`: alta (crea la familia y la invitación del responsable, o suma el pasajero a la familia de un hermano, E-04, E-06), ficha, cambios, estado calculado (E-12), documento único con aviso de posible duplicado (RN-20) y baja (E-16, que finaliza sus asignaciones con `asignacionService`). Al dar de alta avisa a `membresiaService` para contar los activos (RN-10).

**Controladores:** `empresaPasajerosController`, `familiaPasajerosController`.

| Método | Ruta | Qué hace | Ficha |
|---|---|---|---|
| GET | `/empresa/pasajeros` | Lista con filtros `?estado=esperando_familia\|listo\|asignado`, `?destinoId=` y `?busqueda=`. La usa también el paso 2 del asistente. | E-12, R-04 |
| POST | `/empresa/pasajeros` | Alta corta: nombre, destino, ida y vuelta, y el responsable (o la familia de un hermano). Devuelve el link de la invitación. | E-04, E-06 |
| GET | `/empresa/pasajeros/:id` | Ficha: documento, domicilios, plan semanal, recorridos con su lugar y fechas, familia e invitaciones. | E-15 |
| PATCH | `/empresa/pasajeros/:id` | Cambia nombre, destino habitual y sentidos. | E-15 |
| PUT | `/empresa/pasajeros/:id/documento` | Carga el documento en lugar de la familia. | E-13, RN-20 |
| POST | `/empresa/pasajeros/:id/confirmar-datos` | Termina la carga en lugar de la familia: pasa a Listo para asignar. | E-13 |
| POST | `/empresa/pasajeros/:id/dar-de-baja` | Baja lógica. | E-16 |
| GET | `/familia/pasajeros` | Mis hijos, de todas sus empresas, con el estado del día y el próximo viaje. | F-03, F-04 |
| GET | `/familia/pasajeros/:id` | Un hijo: su destino, su parada, conductor y vehículo; si es responsable, también domicilios, plan semanal y documento. | F-03, F-14 |
| PUT | `/familia/pasajeros/:id/documento` **R** | Paso 1 del asistente: el documento. | F-16, RN-20 |
| POST | `/familia/pasajeros/:id/confirmar-datos` **R** | Paso final del asistente. Avisa a la empresa (N-18). | F-16 |

### 6.6 `familias`

**Servicios**
- `familiaService`: familias, integrantes y quitar autorizados (F-14).
- `domicilioService`: domicilios. Si la familia cambia uno que ya usa una parada, crea la solicitud y no mueve la parada hasta que la empresa acepta (RN-23). Al aceptar, pide a `paradaService` que recalcule.
- `planSemanalService`: plan semanal, cambios para una fecha (RN-27, se pueden hasta que empieza el viaje de ese día) y la función `domicilioDelDia(pasajero, fecha, sentido)` que usan `recorridos` y `viajes`.

**Controladores:** `empresaFamiliasController`, `empresaSolicitudesDomicilioController`, `familiaDomiciliosController`, `familiaIntegrantesController`, `familiaPlanController`.

| Método | Ruta | Qué hace | Ficha |
|---|---|---|---|
| GET | `/empresa/familias` | Familias con sus integrantes, pasajeros y estado. | E-07, P-10 |
| GET | `/empresa/familias/:id` | Una familia: integrantes, pasajeros, domicilios e invitaciones. | E-07, E-15 |
| POST | `/empresa/familias/:id/domicilios` | Carga un domicilio en lugar de la familia. | E-13 |
| PATCH | `/empresa/familias/:id/domicilios/:domicilioId` | Lo cambia. Como lo hace la empresa, se aplica directo. | E-13 |
| PUT | `/empresa/pasajeros/:id/plan-semanal` | Carga el plan semanal en lugar de la familia. | E-13, R-09 |
| GET | `/empresa/solicitudes-domicilio` | Cambios de domicilio pendientes de aceptar. | E-14 |
| POST | `/empresa/solicitudes-domicilio/:id/aceptar` | Acepta el cambio; la parada se recalcula desde el próximo viaje. | E-14 |
| GET | `/familia/domicilios` **R** | Los domicilios de su familia. | F-16 |
| POST | `/familia/domicilios` **R** | Agrega un domicilio. | F-16 |
| PATCH | `/familia/domicilios/:id` **R** | Lo cambia. Responde si quedó aplicado o pendiente de que la empresa acepte. | F-16, RN-23 |
| PUT | `/familia/pasajeros/:id/plan-semanal` **R** | Paso 3 del asistente: el plan semanal. | F-16, R-09 |
| GET | `/familia/integrantes` | Responsables y autorizados de su familia. | F-14 |
| POST | `/familia/integrantes/:id/quitar` **R** | Quita a un autorizado o a otro responsable. | F-14 |
| GET | `/familia/cambios-domicilio` **R** | Sus cambios de domicilio para una fecha. | F-19 |
| POST | `/familia/cambios-domicilio` **R** | Otro domicilio ya cargado para uno o varios días y sentido. Avisa a la empresa y al conductor. | F-19 |
| POST | `/familia/cambios-domicilio/:id/cancelar` **R** | Lo cancela, si todavía no empezó el viaje. | F-19 |

Las rutas de plan semanal cuelgan de `/pasajeros/:id` porque el plan es de cada pasajero, pero las atiende el módulo `familias`. Es el único caso en que la ruta y el módulo no coinciden, y está a propósito: el plan usa los domicilios de la familia.

### 6.7 `ausencias`

**Servicios**
- `ausenciaService`: crea (de la familia o de la empresa), acorta y cancela. Controla hasta cuándo se puede cancelar (RN-46). Si el viaje está en curso, actualiza al pasajero con `marcaService` y avisa al conductor (N-08).

**Controladores:** `familiaAusenciasController`, `empresaAusenciasController`.

| Método | Ruta | Qué hace | Ficha |
|---|---|---|---|
| GET | `/familia/ausencias` | Las ausencias de hoy en adelante de sus hijos. | F-11 |
| POST | `/familia/ausencias` **R** | No viaja: hoy, mañana o un rango; ida, vuelta o todo el día. | F-11 |
| PATCH | `/familia/ausencias/:id` **R** | Acorta un rango (cambia `hasta`). | F-11 |
| POST | `/familia/ausencias/:id/cancelar` **R** | Sí viaja: cancela todo el rango o un solo día (`{ fecha }`). `409 AUSENCIA_NO_CANCELABLE` si el micro ya pasó la parada anterior. | F-11, RN-46 |
| GET | `/empresa/ausencias` | Ausencias por pasajero o por fecha. | R-11 |
| POST | `/empresa/ausencias` | Saca a un pasajero de un viaje puntual o de un rango. | R-11 |
| POST | `/empresa/ausencias/:id/cancelar` | La cancela. | R-11 |

### 6.8 `lugares`

**Servicios**
- `destinoService`: destinos de la empresa. Nunca se borran: se desactivan (RN-33).
- `geocodificacionService`: sugerencias de lugares y dirección de un punto, con OpenStreetMap o Google (RNF-20), como hoy.

**Controladores:** `empresaDestinosController`, `mapasController`.

| Método | Ruta | Qué hace | Ficha |
|---|---|---|---|
| GET | `/empresa/destinos` | Destinos de la empresa (`?activo=`). | R-14 |
| POST | `/empresa/destinos` | Crea un destino elegido en el mapa. | R-14 |
| PATCH | `/empresa/destinos/:id` | Lo cambia. | R-14 |
| POST | `/empresa/destinos/:id/desactivar` | Lo desactiva. | R-14, RN-33 |
| POST | `/empresa/destinos/:id/activar` | Lo vuelve a activar. | R-14 |
| GET | `/mapas/sugerencias` | Lugares por nombre o dirección mientras se escribe (`?texto=&lat=&lng=`). | R-14, F-16 |
| GET | `/mapas/direccion` | La dirección de un punto (`?lat=&lng=`), para "Estoy en la puerta de la casa". | F-16 |

### 6.9 `vehiculos`

**Servicios**
- `vehiculoService`: vehículos con su conductor habitual. Se desactivan, no se borran (RN-33).

**Controladores:** `empresaVehiculosController`.

| Método | Ruta | Qué hace | Ficha |
|---|---|---|---|
| GET | `/empresa/vehiculos` | Vehículos de la empresa (`?activo=`). | E-03 |
| POST | `/empresa/vehiculos` | Crea uno (también desde el asistente). | E-03 |
| PATCH | `/empresa/vehiculos/:id` | Cambia matrícula, lugares y conductor habitual. | E-03 |
| POST | `/empresa/vehiculos/:id/desactivar` | Lo desactiva. | E-03 |
| POST | `/empresa/vehiculos/:id/activar` | Lo vuelve a activar. | E-03 |

### 6.10 `recorridos`

**Servicios**
- `recorridoService`: crea la ida y la vuelta desde el asistente (R-04, R-05), edita un sentido, activa y desactiva (R-17).
- `paradaService`: arma las paradas desde los domicilios (30 m, menor desvío, RN-31), calcula las horas estimadas (R-06), la ocupación por tramo (R-10) y crea paradas a mano (R-16). Borra las paradas vacías que nunca se usaron (RN-32).
- `asignacionService`: asignaciones con vigencia (R-08).
- `diaRecorridoService`: las paradas y pasajeros de un recorrido en una fecha (R-15). Lo usan la vista de un día, Hoy del conductor y el inicio del viaje.
- `borradorService`: el borrador del asistente.

**Controladores:** `empresaRecorridosController`, `empresaAsignacionesController`, `empresaBorradoresController`.

| Método | Ruta | Qué hace | Ficha |
|---|---|---|---|
| GET | `/empresa/recorridos` | Recorridos con filtros `?sentido=`, `?activo=`, `?destinoId=`. Con `?agrupar=destino`, agrupados por destino. | R-17, P-11 |
| GET | `/empresa/recorridos/:id` | Detalle: paradas en orden con sus pasajeros, destinos, asignaciones, ocupación por tramo y su pareja (ida o vuelta). | R-01, R-03, R-10 |
| POST | `/empresa/recorridos/calcular` | El asistente manda destinos, pasajeros, días, hora, vehículo y orden; devuelve paradas, horas estimadas, ocupación y alertas de capacidad. **No guarda nada.** | R-02, R-06, R-10 |
| POST | `/empresa/recorridos` | Confirma el asistente: crea la ida y, si corresponde, la vuelta, con sus paradas y asignaciones. Borra el borrador. | R-04, R-05, R-12 |
| PUT | `/empresa/recorridos/:id` | Confirma el asistente en modo editar: reemplaza destinos, pasajeros, días, horario, vehículo, conductor y orden de un sentido. | R-04, R-07 |
| GET | `/empresa/recorridos/:id/dia/:fecha` | Cómo queda el recorrido ese día: paradas, pasajeros, ausentes y horas. | R-15 |
| POST | `/empresa/recorridos/:id/paradas-manuales` | Crea una parada marcada en el mapa y le asigna los domicilios que suben ahí. | R-16 |
| POST | `/empresa/recorridos/:id/desactivar` | Lo desactiva: no aparece en Hoy. | R-17 |
| POST | `/empresa/recorridos/:id/activar` | Lo vuelve a activar. | R-17 |
| PATCH | `/empresa/asignaciones/:id` | Cambia las fechas desde y hasta. | R-08 |
| POST | `/empresa/asignaciones/:id/finalizar` | Saca al pasajero del recorrido desde una fecha. | R-08 |
| GET | `/empresa/borradores-recorrido` | Borradores del usuario. | R-04 |
| GET | `/empresa/borradores-recorrido/:id` | Un borrador, para seguir donde quedó. | R-04 |
| PUT | `/empresa/borradores-recorrido/:id` | Lo guarda (el id lo genera la app). | R-04, UX-10 |
| DELETE | `/empresa/borradores-recorrido/:id` | Lo descarta. | R-04 |

**Sumar un pasajero a un recorrido se hace solo con el asistente** (`POST` o `PUT /empresa/recorridos`). No hay un `POST /asignaciones` aparte: así hay un solo camino para armar las paradas. Desde la ficha del pasajero solo se cambian las fechas o se lo saca del recorrido.

### 6.11 `viajes`

**Servicios**
- `viajeService`: Hoy del conductor (V-01, V-11), iniciar con idempotencia y un solo viaje en curso (V-02, V-03), terminar con el control de pendientes (V-09), cancelar (V-10), cerrar los viajes viejos (RN-45) y avisar los demorados (N-07).
- `marcaService`: procesa en orden los eventos del conductor (marca, corrección, Llegué, Salí), aplica los botones válidos según sentido y lugar (RN-47), registra una sola vez cada `idCliente` y le pide a `avisoService` los avisos (N-03 a N-06, N-15, N-16).
- `ubicacionService`: guarda los puntos, actualiza la última posición, la manda por tiempo real y dispara "llegando" (RN-51).
- `seguimientoService`: ventana de seguimiento de cada familia (RN-50) y la vista privada del viaje (F-05 a F-10): solo su parada y su destino, el resto agrupado.
- `historialService`: historial, camino, asistencia por pasajero y Excel (H-01, H-03, H-07, V-16).

**Controladores:** `conductorViajesController`, `empresaViajesController`, `familiaViajesController`, `sistemaViajesController`.

| Método | Ruta | Qué hace | Ficha |
|---|---|---|---|
| GET | `/conductor/hoy` | Sus recorridos de hoy en orden, con cuántos viajan y cuántos no, y el viaje en curso o terminado de cada uno. | V-01, V-11 |
| POST | `/conductor/viajes` | Inicia el viaje (`{ recorridoId, idCliente, iniciadoEn }`). El mismo `idCliente` devuelve el mismo viaje. Si ya hay uno en curso, `409 VIAJE_EN_CURSO` con su id. | V-02, V-03 |
| GET | `/conductor/viajes` | Sus viajes de los últimos 90 días. | V-16 |
| GET | `/conductor/viajes/:id` | El viaje completo: paradas, pasajeros, marcas y destinos. | V-04, V-15 |
| POST | `/conductor/viajes/:id/eventos` | Lote ordenado de la cola: `marca` (subió, no está, bajó, o corrección), `llegue_destino` y `sali_destino`, cada uno con su `idCliente` y `ocurridoEn`. | V-05 a V-08, V-13, V-18 |
| POST | `/conductor/viajes/:id/ubicaciones` | Lote de puntos del GPS (1 a 500). | V-12, V-13 |
| POST | `/conductor/viajes/:id/terminar` | Termina. Si quedó algo sin marcar, `409 VIAJE_CON_PENDIENTES` con la lista, salvo que mande `{ confirmado: true }`. | V-09 |
| POST | `/conductor/viajes/:id/cancelar` | Cancela con un motivo opcional. | V-10 |
| GET | `/empresa/viajes/en-curso` | Flota en vivo: vehículos con viaje en curso y su progreso. | E-10 |
| GET | `/empresa/viajes` | Historial con filtros por fechas, recorrido y destino. | H-07 |
| GET | `/empresa/viajes/exportar` | Lo mismo en Excel. | H-07 |
| GET | `/empresa/viajes/:id` | Un viaje: paradas, marcas, km, duración, conductor y vehículo. | H-01 |
| GET | `/empresa/viajes/:id/camino` | Los puntos del GPS, para dibujarlo en el mapa. | H-01 |
| POST | `/empresa/viajes/:id/cancelar` | Cancela un viaje desde la web. | V-10 |
| GET | `/empresa/viajes/asistencia` | Asistencia de un pasajero en un período (`?pasajeroId=&desde=&hasta=`). | H-03 |
| GET | `/familia/viajes/en-curso` | Los viajes de sus hijos con la ventana de seguimiento abierta. | F-04, F-05 |
| GET | `/familia/viajes/:id` | Vista de la familia: posición, cuánto falta, su parada y su destino, línea de tiempo con las otras paradas agrupadas, conductor con teléfono y matrícula. Fuera de la ventana, `404`. | F-05 a F-10, RN-26 |
| GET | `/sistema/viajes/en-curso` | Todos los viajes en curso, con filtro `?empresaId=`. | P-13 |

### 6.12 `avisos`

**Servicios**
- `avisoService`: crea el aviso de cada destinatario, respeta los tipos apagados (RN-53), lo manda en vivo y por push, y retira el equivocado en una corrección (V-06). Si un aviso falla, no hace fallar la acción.
- `pushService`: manda con Expo, registra el resultado y borra los tokens inválidos (N-14).
- `preferenciaService`: tipos apagados y minutos de "llegando" (F-13).

**Controladores:** `cuentaAvisosController`, `sistemaPushController`.

| Método | Ruta | Qué hace | Ficha |
|---|---|---|---|
| GET | `/cuenta/avisos` | Su bandeja, con los no leídos. | F-12, N-09 |
| POST | `/cuenta/avisos/leidos` | Marca como leídos (algunos o todos). | F-12 |
| GET | `/cuenta/avisos/preferencias` | Tipos prendidos y apagados, y minutos de "llegando". | F-13 |
| PUT | `/cuenta/avisos/preferencias` | Los cambia. | F-13 |
| GET | `/sistema/push/fallos` | Pushes rechazados o con error, para revisar. | N-14 |

Los avisos no tienen endpoints para crearlos: los crean los servicios de los otros módulos cuando pasa algo.

### 6.13 `mensajes`

**Servicios**
- `mensajeService`: calcula los destinatarios según el alcance (recorrido, viaje, destino, familia, todas o la empresa) y los permisos (RN-55), guarda el mensaje y sus destinatarios, maneja las respuestas privadas (RN-54) y los leídos (N-19). Nunca borra.
- `mensajeRapidoService`: frases generales y de la empresa.

**Controladores:** `empresaMensajesController`, `conductorMensajesController`, `familiaMensajesController`, `empresaMensajesRapidosController`, `conductorMensajesRapidosController`.

| Método | Ruta | Qué hace | Ficha |
|---|---|---|---|
| POST | `/empresa/mensajes` | A un recorrido, a un destino, a una familia (solo responsables) o a todas. | N-10, N-11, N-17 |
| GET | `/empresa/mensajes` | Mandados y recibidos de las familias (`?bandeja=enviados\|recibidos`). | N-10, F-18 |
| GET | `/empresa/mensajes/:id` | Un mensaje con sus respuestas y quiénes lo leyeron. | N-13, N-19 |
| POST | `/empresa/mensajes/:id/respuestas` | Le contesta a una familia. | F-18 |
| POST | `/empresa/mensajes/:id/leido` | Lo marca leído. | N-19 |
| GET | `/empresa/mensajes-rapidos` | Frases generales y propias. | N-12 |
| POST | `/empresa/mensajes-rapidos` | Agrega una frase propia. | N-12, V-19 |
| PATCH | `/empresa/mensajes-rapidos/:id` | Cambia el texto o el orden. | N-12 |
| POST | `/empresa/mensajes-rapidos/:id/desactivar` | La saca de la lista. | N-12 |
| POST | `/conductor/mensajes` | A las familias de un recorrido suyo o a las que ven su viaje ahora (`{ recorridoId \| viajeId, texto \| mensajeRapidoId, idCliente }`). | N-10, V-19 |
| GET | `/conductor/mensajes` | Sus mensajes mandados. | N-19 |
| GET | `/conductor/mensajes/:id` | Uno, con respuestas y leídos. | N-13, N-19 |
| GET | `/conductor/mensajes-rapidos` | Las frases para el viaje. | V-19 |
| POST | `/familia/mensajes` **R** | Le escribe a la empresa sobre un hijo. | F-18 |
| GET | `/familia/mensajes` | Sus mensajes recibidos y mandados. | N-10, F-18 |
| GET | `/familia/mensajes/:id` | Uno, con sus propias respuestas. | N-13 |
| POST | `/familia/mensajes/:id/respuestas` **R** | Contesta: lo ve solo el autor. | N-13 |
| POST | `/familia/mensajes/:id/leido` | Lo marca leído. | N-19 |

### 6.14 `cuotas`

**Servicios**
- `configuracionCuotasService`: prender y apagar el módulo, vencimiento por defecto, recordatorios, texto y permiso del conductor.
- `cuotaService`: estado calculado (RN-62), listado con resumen (C-05, C-11), registrar y deshacer pagos (C-04), vencimiento propio de una familia (C-02), historial (C-10) y Excel. Al registrar el pago de una familia vencida, corta sus recordatorios y avisa a los responsables (C-08).
- `recordatorioCuotaService`: manda los recordatorios a la hora de cada empresa, solo a los responsables (RN-63).

**Controladores:** `empresaCuotasController`, `conductorCuotasController`, `familiaCuotasController`.

| Método | Ruta | Qué hace | Ficha |
|---|---|---|---|
| GET | `/empresa/cuotas/configuracion` | La configuración del módulo. Responde aunque esté apagado. | C-01 |
| PUT | `/empresa/cuotas/configuracion` | Prende o apaga el módulo y cambia vencimiento, recordatorios, texto y permiso del conductor. | C-01, C-02, C-06, C-07, C-12 |
| GET | `/empresa/cuotas` | Familias con su estado y "debe desde", más el resumen del mes. Filtros `?mes=`, `?estado=`, `?recorridoId=`. | C-05, C-11 |
| GET | `/empresa/cuotas/exportar` | Lo mismo en Excel. | C-05 |
| GET | `/empresa/cuotas/familias/:familiaId` | Una familia: vencimiento, meses pagados e historial. | C-10 |
| PUT | `/empresa/cuotas/familias/:familiaId/vencimiento` | Día de vencimiento propio, o `null` para usar el de la empresa. | C-02 |
| POST | `/empresa/cuotas/pagos` | Marca un mes como pagado (`{ familiaId, mes, nota? }`). Sin barra de espera. | C-04, C-08 |
| POST | `/empresa/cuotas/pagos/:id/deshacer` | Deshace un pago. | C-04, C-10 |
| GET | `/conductor/cuotas` | Estado de las familias de sus recorridos, si la empresa se lo permite. | C-12 |
| POST | `/conductor/cuotas/pagos` | Registra un pago, si la empresa se lo permite. | C-12, C-04 |
| POST | `/conductor/cuotas/pagos/:id/deshacer` | Deshace un pago que registró él. | C-12, C-04 |
| GET | `/familia/cuotas` **R** | Estado y próximo vencimiento de cada familia suya. | C-09 |

### 6.15 `membresia`

**Servicios**
- `franjaService`: franjas con vigencia y sin superposición (RN-11).
- `membresiaService`: el mes en curso de cada empresa, subir de franja al activar un pasajero con aviso a la empresa (RN-10, P-17), cierre mensual (P-06), vencimiento, recordatorios y suspensión o reactivación automática (P-15, P-16), y fin de la prueba (P-14).
- `pagoMembresiaService`: registrar y deshacer pagos (P-18). Al registrar, si la empresa estaba suspendida por falta de pago, la reactiva.

**Controladores:** `empresaMembresiaController`, `sistemaFranjasController`, `sistemaMembresiasController`.

| Método | Ruta | Qué hace | Ficha |
|---|---|---|---|
| GET | `/empresa/membresia` | Tu plan: pasajeros activos, franja, monto, próximo vencimiento, estado, días de prueba que quedan y el aviso fijo si está vencida. | P-14, P-16, P-17 |
| GET | `/empresa/membresia/meses` | Historial: cada mes pagado o no, con pasajeros, franja y monto. | P-07 |
| GET | `/sistema/franjas` | Franjas vigentes y pasadas. | P-05 |
| POST | `/sistema/franjas` | Crea una franja. `409 FRANJA_SUPERPUESTA` si se cruza con otra vigente. | P-05 |
| POST | `/sistema/franjas/:id/cerrar` | Le pone fin de vigencia. | P-05 |
| GET | `/sistema/membresias` | Estado de la membresía de cada empresa en un mes (`?mes=&estado=`). | P-03, P-07 |
| GET | `/sistema/membresias/empresas/:empresaId` | Historial de una empresa. | P-07 |
| POST | `/sistema/membresias/meses/:periodoId/pagos` | Registra el pago manual de un mes. | P-18, P-16 |
| POST | `/sistema/membresias/pagos/:id/deshacer` | Deshace un pago registrado por error. | P-18 |

### 6.16 `sistema`

**Servicios**
- `parametroService`: lee los parámetros con caché corta y los cambia con auditoría (P-09).
- `documentoLegalService`: publica versiones y lista quién las aceptó (P-19).
- `auditoriaService`: lo usan todos los módulos para dejar registro de bajas y cambios importantes (RN-71), y responde la consulta de la empresa (E-09).

**Controladores:** `sistemaParametrosController`, `sistemaDocumentosLegalesController`, `publicoDocumentosLegalesController`, `empresaAuditoriaController`, `saludController`.

| Método | Ruta | Qué hace | Ficha |
|---|---|---|---|
| GET | `/sistema/parametros` | Los parámetros con su valor por defecto y el actual. | P-09 |
| PUT | `/sistema/parametros/:clave` | Cambia uno. Queda auditado. | P-09 |
| GET | `/sistema/documentos-legales` | Versiones publicadas de términos, privacidad y consentimiento. | P-19 |
| POST | `/sistema/documentos-legales` | Publica una versión nueva: desde ahí se pide aceptarla. | P-19 |
| GET | `/sistema/documentos-legales/:id/aceptaciones` | Quién la aceptó y cuándo. | P-19 |
| GET | `/publico/documentos-legales/vigentes` | Privacidad y términos vigentes, para los links. | A-15 |
| GET | `/empresa/auditoria` | Bajas y cambios, filtrados por pasajero, por tipo o por fecha. | E-09 |
| GET | `/salud` | Para el monitoreo del servidor. Sin sesión. | RNF-16 |

## 7. Acciones que hacen dos públicos

Son las únicas "repeticiones" permitidas: el mismo método de servicio con un endpoint fino por público, porque cambian los permisos o la forma de la respuesta.

| Acción | Endpoints | Método de servicio | Qué cambia entre ellos |
|---|---|---|---|
| Cargar el documento | `/familia/pasajeros/:id/documento`, `/empresa/pasajeros/:id/documento` | `pasajeroService.cargarDocumento` | Quién la hace; las dos validan el documento único. |
| Cargar el plan semanal | `/familia/pasajeros/:id/plan-semanal`, `/empresa/pasajeros/:id/plan-semanal` | `planSemanalService.guardar` | Quién lo hace. |
| Confirmar los datos | `/familia/pasajeros/:id/confirmar-datos`, `/empresa/pasajeros/:id/confirmar-datos` | `pasajeroService.confirmarDatos` | El de la familia avisa a la empresa (N-18). |
| Cargar o cambiar un domicilio | `/familia/domicilios`, `/empresa/familias/:id/domicilios` | `domicilioService.crear` y `.cambiar` | El cambio de la familia con el pasajero asignado espera aprobación; el de la empresa se aplica directo. |
| Ausencia | `/familia/ausencias`, `/empresa/ausencias` | `ausenciaService.crear` y `.cancelar` | El origen queda guardado; la familia tiene el límite de RN-46. |
| Invitar | `/empresa/invitaciones`, `/familia/invitaciones` | `invitacionService.crear` | Qué roles puede invitar cada uno (RN-03). |
| Cancelar un viaje | `/conductor/viajes/:id/cancelar`, `/empresa/viajes/:id/cancelar` | `viajeService.cancelar` | El conductor solo cancela los suyos. |
| Viajes en curso | `/empresa/viajes/en-curso`, `/familia/viajes/en-curso`, `/sistema/viajes/en-curso` | `viajeService.enCurso` + `seguimientoService` para la familia | La familia ve solo la vista privada y dentro de su ventana. |
| Mandar un mensaje | `/empresa/mensajes`, `/conductor/mensajes`, `/familia/mensajes` | `mensajeService.mandar` | Los alcances permitidos (RN-55). |
| Responder y marcar leído | `/empresa/...` y `/familia/mensajes/:id/respuestas` y `/leido` | `mensajeService.responder` y `.marcarLeido` | Quién ve las respuestas (RN-54). |
| Mensajes rápidos | `/empresa/mensajes-rapidos`, `/conductor/mensajes-rapidos` | `mensajeRapidoService.listar` | El conductor solo los lee. |
| Registrar un pago de cuota | `/empresa/cuotas/pagos`, `/conductor/cuotas/pagos` | `cuotaService.registrarPago` | El conductor necesita el permiso de la empresa (C-12). |

## 8. Tiempo real (Socket.IO)

La conexión usa el mismo token de acceso (`auth: { token }`). El servidor controla a qué salas entra cada uno: el cliente pide, pero no decide.

| Evento | Sentido | Quién | Qué hace |
|---|---|---|---|
| `seguir_viaje` `{ viajeId }` | cliente → servidor | Empresa, conductor, sistema, familia | Entra a la sala del viaje. A la familia la deja entrar solo con la ventana abierta (RN-50). |
| `dejar_viaje` `{ viajeId }` | cliente → servidor | Todos | Sale de la sala. |
| `seguir_flota` | cliente → servidor | Empresa (su empresa), sistema (todas o una) | Posiciones de todos los viajes en curso (E-10, P-13). |
| `posicion` | servidor → cliente | Quien sigue el viaje o la flota | `{ viajeId, lat, lng, velocidad, rumbo, registradaEn }`. |
| `viaje_actualizado` | servidor → cliente | Quien sigue el viaje | Cambió algo (marca, destino, estado). La familia recibe solo lo de sus hijos. |
| `ventana` | servidor → cliente | Familia | `{ viajeId, abierta }`. Al cerrarse, el servidor la saca de la sala: no le llegan más posiciones (F-05). |
| `aviso` | servidor → cliente | El destinatario (sala `usuario:<id>`) | Un aviso nuevo para la bandeja, con la app abierta (N-09). |
| `hoy_actualizado` | servidor → cliente | Conductor | Cambió una ausencia o un domicilio del día (V-11, F-19). |

Detrás de cada viaje hay dos salas: la **completa** (empresa, conductor y sistema) y la de **seguimiento** (solo familias con la ventana abierta). A la de seguimiento solo le llega la posición del micro y lo de sus propios hijos (RN-26).

## 9. Tareas programadas

Viven en `src/tareas/`. Cada tarea solo llama a un método del servicio dueño; no tienen lógica propia. Todo lo que depende del día se calcula en la zona horaria de cada empresa (RNF-19).

| Tarea | Frecuencia | Método | Ficha |
|---|---|---|---|
| Viajes demorados | Cada minuto | `viajeService.avisarDemorados` | N-07, RN-52 |
| Recordatorios de cuotas | Cada 15 minutos (sale a la hora de cada empresa) | `recordatorioCuotaService.mandarPendientes` | C-06 |
| Cambio de día de cada empresa | Cada hora (actúa en las empresas donde ya es otro día) | `viajeService.cerrarViejos`, `membresiaService.revisarPrueba`, `membresiaService.cerrarMes` (el día 1), `membresiaService.revisarVencimientos` | RN-45, P-06, P-14 a P-16 |
| Borrado del histórico | Una vez por día | `historialService.borrarVencido` y `avisoService.borrarVencidos` | H-05, RN-70 |

"Llegando" (N-02) no es una tarea: lo calcula `ubicacionService` cada vez que llega un punto.

## 10. Resumen

| Público | Endpoints |
|---|---|
| `/publico` | 4 |
| `/auth` | 8 |
| `/cuenta` | 11 |
| `/mapas` | 2 |
| `/empresa` | 80 |
| `/conductor` | 15 |
| `/familia` | 26 |
| `/sistema` | 19 |
| `/salud` | 1 |
| **Total** | **166** |

## 11. Qué cambia respecto de la API actual

| Hoy | En el proyecto actualizado | Por qué |
|---|---|---|
| Rutas por recurso que responden distinto según el rol (`/api/recorridos` para la empresa y el conductor) | Un prefijo por público y una forma de respuesta por endpoint | Regla 1: no se mezclan |
| `/api/app/mis-hijos`, `/api/app/recorridos-del-dia`, `/api/app/viajes-en-curso` | `/familia/pasajeros`, `/conductor/hoy`, `/familia/viajes/en-curso` | Regla 6: no hay rutas "de la app" |
| `/api/admin/...` | `/sistema/...` | Glosario: administrador del sistema |
| `/api/camionetas` | `/empresa/vehiculos` | Glosario |
| `/api/suscripcion` y `/api/admin/suscripciones` | `/empresa/membresia` y `/sistema/membresias` | Glosario |
| Rol `empresa` y `padre`; `/api/padres` | Administrador; responsable y autorizado en `/empresa/familias` y `/familia/...` | D-29, F-14 |
| `POST /api/recorridos/asistente`, `/api/recorridos` con ABM de paradas y `/api/pasajeros/:id/recorridos` | Un solo asistente (`POST` y `PUT /empresa/recorridos`) y `/recorridos/calcular` | Había tres caminos para armar paradas y asignar pasajeros |
| `PUT /api/viajes/:id/pasajeros/:pasajeroId` y `POST /:id/llegada` | `POST /conductor/viajes/:id/eventos`, en lote y con `idCliente` | Confirmación con espera, cola sin señal, correcciones y varios destinos |
| `DELETE` para bajas | `POST /:id/dar-de-baja` o `/desactivar` | RN-71: toda baja es lógica |

## 12. Supuestos a validar

Completé algunos detalles que los documentos 1 a 6 no definían. Son fáciles de cambiar ahora:

| Tema | Supuesto |
|---|---|
| Rechazar un cambio de domicilio | La ficha E-14 solo habla de Aceptar. No agregué Rechazar: si la empresa no está de acuerdo, habla con la familia. Si querés el botón, se suma un endpoint. |
| Reactivar a alguien del equipo | Un conductor o administrador dado de baja vuelve con una invitación nueva, no con un botón de reactivar. |
| Deshacer el pago de la membresía | Lo agregué para corregir un error de carga, aunque no está en la ficha P-18. |
| Conductor y pagos | El conductor solo deshace pagos que registró él. |
| Fuera de la ventana | `/familia/viajes/:id` responde `404` fuera de la ventana de seguimiento, así no se filtra nada del viaje. |
| Borrador del asistente | Se guarda en el servidor, para poder seguirlo en otro dispositivo. |
