> **Este archivo es de la versión 1** (el código de la raíz). Para trabajar en MICROS 2.0 leé [proyecto-actualizado/codigo/AGENTS.md](proyecto-actualizado/codigo/AGENTS.md).

# micros_backend

API de la app de ubicación de micros escolares (Node 20+, Express 5, TypeScript, Prisma 7 con MySQL 8, Zod, date-fns, Socket.IO).

## Forma de trabajo

- Una rama por cambio, creada desde `main` (por ejemplo `feature/alta-de-micros`, `fix/validacion-paradas`).
- Nunca commitear directo a `main`: todo entra por PR.
- Un PR se mergea solo con el CI en verde (lint, typecheck, tests, tests de base y build).
- Todo cambio de comportamiento trae su test.
- Nombres de código en español: variables, funciones, archivos, rutas y modelos (`obtenerSalud`, `rutasSalud`, `manejadorErrores`). Las palabras propias de las librerías (`req`, `res`, `app`) quedan como están.

## Comandos

- `npm run dev`: servidor con recarga
- `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`
- `docker compose up -d`: MySQL 8 local en el puerto 3307 (contenedor `micros-mysql`)
- `npm run bd:migracion -- --name <nombre>`: crea una migración nueva a partir de cambios en `prisma/schema.prisma`
- `npm run bd:migrar`: aplica las migraciones pendientes (`prisma migrate deploy`)
- `npm run bd:sembrar`: carga los datos de ejemplo (`prisma/seed.ts`; no hace nada si ya están)
- `npm run bd:resetear`: borra la base, la recrea y la siembra. **Solo para desarrollo, nunca contra producción.**
- `npm run test:bd`: tests contra la base de `DATABASE_URL_TEST`. Aplica las migraciones pendientes; cada suite crea sus propias empresas y usuarios, y `tests/bd/semilla.test.ts` además resetea la base y la siembra. Nunca apuntar `DATABASE_URL_TEST` a una base con datos reales. Para correr todo menos el reset: `npx jest -c jest.bd.config.js --runInBand --testPathIgnorePatterns semilla`.

## Base de datos

- Esquema en `prisma/schema.prisma`. Modelos y campos en español en PascalCase/camelCase; en la base quedan en snake_case con `@@map`/`@map`.
- Ids `uuid` (`CHAR(36)`), salvo `ubicacion.id` que es `BIGINT` autoincremental.
- El cliente se genera en `src/generated/prisma` (no se versiona; `npm install` lo genera con `postinstall`). Se instancia con `crearClientePrisma` de `src/utils/baseDeDatos.ts`, que usa el adapter de MariaDB (Prisma 7 no trae driver propio).
- Las contraseñas se guardan con scrypt (`src/utils/contrasenas.ts`).
- `recorrido.dias_semana` guarda días ISO separados por coma: 1 = lunes … 7 = domingo.
- Usuarios de ejemplo del seed: `admin@micros.local` (admin del sistema), `empresa@ejemplo.local`, `conductor@ejemplo.local`, `padre1@ejemplo.local`, `padre2@ejemplo.local`. Contraseña: `CONTRASENA_SEMILLA` o `Micros2026!`.

## Reglas de negocio decididas

- **Suspender una empresa corta solo el acceso a esa empresa.** Un usuario con membresías en otras empresas activas sigue entrando (por ejemplo, un padre con hijos en otra empresa).
- **Los mensajes no se borran nunca** (`mensaje`, `mensaje_destinatario`).
- **Borrado a los 30 días** solo para `ubicacion`, `notificacion` y `viaje`. Al borrar un viaje se borran en cascada sus `ubicacion` y `viaje_pasajero`, y las `notificacion` que lo referencian quedan con `viaje_id` en null.
- **La suscripción cuenta los pasajeros activos al cierre del mes.** Ese número se guarda en `periodo_suscripcion.pasajeros_activos` y define la franja de precio y el monto del período (uno por empresa y mes, `periodo` con formato `AAAA-MM`).
- En `franja_precio`, `hasta_pasajeros` en null significa sin tope. En `ausencia`, `recorrido_id` en null significa que no viaja en ningún recorrido ese día. En `mensaje_rapido`, `empresa_id` en null significa mensaje general.

## Acceso y multiempresa

Rutas de sesión: `POST /api/auth/login`, `/renovar`, `/logout`, `/logout-todas`, `/recuperar-contrasena`, `/restablecer-contrasena`; `GET /api/perfil`; `GET /api/invitaciones/:token` y `POST /api/invitaciones/aceptar` (públicas).

- **Sesión** (mismo esquema que MediGest, en `src/services/sesionService.ts`): token de acceso JWT de 15 minutos con `{ id, v }`, donde `v` es `usuario.token_version`; token de renovación aleatorio de 30 días, guardado solo como sha256 en `token_renovacion`, que rota en cada uso. Si un token ya rotado vuelve a aparecer después de 60 segundos (ventana para dos pestañas que renuevan a la vez) se toma como robado: se revocan todas las sesiones del usuario.
- **Revocar todo** = incrementar `token_version` y revocar los tokens de renovación (`revocarTodasLasSesiones`). Lo hacen el logout de todas las sesiones y el restablecimiento de contraseña.
- `401` con `codigo: TOKEN_VENCIDO` es el único que el cliente resuelve renovando; cualquier otro 401 lo manda al login.
- **Login**: email + contraseña (scrypt). Bloqueo en memoria a los 5 fallos por email o 30 por IP en 15 minutos (`429 LOGIN_BLOQUEADO`). Mismo mensaje para email inexistente y contraseña incorrecta.
- **Contraseña**: mínimo 8 caracteres (`src/utils/politicaContrasena.ts`).
- **Roles**: admin del sistema (`usuario.es_admin_sistema`) y, por membresía, `empresa`, `conductor` y `padre`. Un usuario puede tener membresías en varias empresas y más de un rol en la misma.
- **Middlewares** (`src/middleware/autenticacion.ts`), siempre en este orden:
  - `requireAuth`: valida el token y en cada request recarga el usuario con sus membresías vigentes.
  - `requireEmpresaScope`: resuelve la empresa activa desde el header `x-empresa-id`, o la única vigente si no viene el header (si tiene varias, `400 EMPRESA_REQUERIDA`). Una empresa sin membresía vigente es `403 EMPRESA_AJENA`. El admin del sistema puede entrar a cualquier empresa con el header.
  - `requireRol(...)`: alguno de esos roles en la empresa activa; el admin del sistema pasa siempre.
- **Toda consulta de datos filtra por la empresa activa** (`req.empresaActiva.id`), nunca por un id que mande el cliente en el body o la query.
- **Visibilidad** (`src/services/visibilidadService.ts`): admin del sistema y rol empresa ven toda la empresa; el conductor, sus recorridos, los pasajeros asignados a ellos y sus viajes; el padre, sus pasajeros (`padre_pasajero`) y los viajes en los que van. Quien es conductor y padre en la misma empresa ve la suma.
- **Membresía vigente** = `membresia.activa` y empresa con `estado = activa`. Una empresa suspendida o de baja corta solo esas membresías, al iniciar sesión y en cada request. Si no le queda ninguna y no es admin del sistema, no puede entrar (`403 SIN_EMPRESA_ACTIVA` en el login, `401 SIN_EMPRESA_ACTIVA` con la sesión abierta). `GET /api/perfil` lista solo las membresías vigentes.
- **Invitaciones**: el admin del sistema y el rol empresa invitan cualquier rol; el conductor solo padres. Vencen a los 7 días y se usan una vez; en `invitacion.token` se guarda el sha256. Llevan email, celular o los dos; al crearlas la respuesta trae el `link` (solo a quien invita, para mandarlo por WhatsApp) y `POST /api/invitaciones/:id/link` da uno nuevo (cambia el token y renueva la vigencia). Al aceptar, si el email ya tiene usuario se le suma la membresía (o se reactiva); si no, se crea el usuario con nombre, apellido y contraseña. Sin email en la invitación (`pideEmail` en `GET /:token`), quien acepta pone el suyo; si ese email ya tiene cuenta tiene que poner su contraseña (`401 CONTRASENA_INCORRECTA`). Un padre queda vinculado también con los hijos de sus otras invitaciones pendientes en la empresa (mismo celular, comparando solo dígitos, o mismo email), que quedan usadas. Una invitación de conductor con `camionetaId` lo deja como chofer habitual de esa camioneta (si no tenía) y conductor de sus recorridos sin conductor.
- **Recuperación de contraseña**: siempre responde lo mismo, exista o no el email. Token de un solo uso que vence en 1 hora (sha256 en `recuperacion_contrasena`); un pedido nuevo anula los anteriores; máximo 3 pedidos por email cada 15 minutos. Al restablecer se cierran todas las sesiones.
- **Emails** (`src/services/correoService.ts`): Nodemailer por SMTP según `.env`. Sin `SMTP_HOST`, y siempre en tests, no se envían: quedan en el log y en una bandeja en memoria (`correosEnviados()` para los tests).
- **Errores**: `ErrorHttp(status, mensaje, codigo)` para los esperables. Los 5xx responden `{ error: 'Error interno del servidor', requestId }` y el detalle va al log (`src/utils/registro.ts`, una línea JSON). Cada respuesta lleva `x-request-id`.
- **Seguridad HTTP**: helmet; CORS abierto en desarrollo y limitado a `FRONTEND_URL` en producción; `JWT_SECRETO` obligatorio en producción.
- **Validación**: cada ruta valida body y params con Zod (`validar`); los errores son `400 DATOS_INVALIDOS` con el detalle por campo.
- **Tests de acceso** (`tests/bd/`): matriz de permisos por rol y ruta (`permisos.test.ts`, sumar cada ruta nueva ahí), aislamiento entre empresas, empresa suspendida, sesiones, invitaciones y recuperación.

## Administración

Todas las rutas validan con Zod y buscan siempre dentro de la empresa activa: un id de otra empresa responde 404 (nunca 403), y una referencia de otra empresa en el body (destino, camioneta, conductor, parada, padre) responde 400 o 404.

- **Admin del sistema** (`/api/admin`, solo `es_admin_sistema`):
  - `/empresas`: ABM; el alta crea la empresa e invita a su responsable (rol empresa); `/suspender`, `/reactivar`, `/baja`; `/responsables` reenvía la invitación. Cada empresa tiene `identificacionFiscal` (la del país: RUT, CUIT, RFC, NIT…; mayúsculas, única por país), `pais` (ISO 3166-1 alfa-2, por defecto `UY`) y `zonaHoraria` (IANA, por defecto `America/Montevideo`).
  - `/franjas`: ABM de franjas de precio con vigencia. Dos franjas cuyas vigencias se cruzan no pueden cubrir la misma cantidad de pasajeros (`409 FRANJA_SUPERPUESTA`): para cambiar precios se le pone fin de vigencia a la franja actual y se crea la nueva. Una franja usada en un periodo no se borra.
  - `/suscripciones?periodo=AAAA-MM`: por empresa, pasajeros activos al momento, franja vigente hoy y monto, más el registro del periodo si existe. `POST /suscripciones/:empresaId/:periodo/pagar` lo marca pagado; si no estaba registrado, lo registra con los pasajeros y la franja de ese momento.
- **Empresa** (rol empresa; el admin del sistema entra con el header `x-empresa-id`):
  - `/api/camionetas` y `/api/destinos`: ABM. Lo que ya se usó (en recorridos o viajes) no se borra: `409 EN_USO`, se desactiva. La camioneta tiene `conductorHabitualId` (el chofer de siempre, un conductor activo de la empresa; vuelve como `conductorHabitual`).
  - `POST /api/recorridos/asistente` (`asistenteRecorridoController`): arma en una transacción la ida y la vuelta de un grupo: destino (`{ id }` o uno nuevo con ubicación), camioneta (`{ id }` o nueva), conductor (`habitual` de la camioneta, `yo` —le suma el rol conductor a quien lo arma—, `existente` o `invitar` con su contacto), días, `horaIda`, `horaLlegada`, `horaVuelta` (null: sin vuelta), `paradas` (las casas en el orden de la ida, con su hora estimada en cada sentido) y `chicos` (nombre, apellido, índice de su parada, `viaja` ambas/ida/vuelta y el contacto de su padre). La ida lleva las casas y el destino al final; la vuelta, el destino y las casas al revés; cada sentido solo con las casas de los que viajan en él. Crea los pasajeros asignados y las invitaciones (un link por persona: los hermanos comparten el de su padre) y responde `{ recorridos, invitaciones }` con los links. Si la camioneta no tenía chofer habitual, queda el conductor elegido.
  - `/api/recorridos`: ABM. Al crearlo se agrega el destino como parada 1. Paradas en `/api/recorridos/:id/paradas` (alta al final, edición, `PUT /orden` con todas las paradas en el orden nuevo, borrado que renumera). No se borra una parada con pasajeros asignados ni un recorrido con viajes.
  - **Casa del chico** (`casaService.ts`): el pasajero tiene `casa` (dirección y punto) y, opcional, `casaVuelta` (en la vuelta se lo deja en otro lado). Las paradas salen de ahí: al sumarlo a un recorrido (`recorridoIds` al crear o `PUT /api/pasajeros/:id/recorridos { recorridoIds }`, que fija la lista: entra a los nuevos y sale de los que faltan; el conductor solo toca los suyos) va a la parada de su casa en ese sentido; si ya hay una a menos de 30 m (hermanos) la comparte, si no se crea en el hueco que agrega menos camino (antes del destino en la ida, después en la vuelta). Sin casa: `400 CASA_REQUERIDA`. Si cambia la casa, sus paradas se mueven (si estaba solo, se mueve la misma parada; si la compartía, pasa a otra). Una parada que queda vacía se borra si nunca se usó en un viaje. La ficha trae `familiaPendiente` (invitaciones de padre sin aceptar, con `nombre`).
  - `/api/pasajeros`: ABM; `DELETE` es baja lógica (`activo = false`, deja de contar para la suscripción y cierra sus asignaciones). Padres en `/:id/padres` (vínculo `padre_pasajero` con un usuario que tenga rol padre en la empresa) y recorridos en `/:id/recorridos` (asignación a una parada de ese recorrido).
  - `/api/conductores` y `/api/padres`: listado y `PATCH /:usuarioId { activa }` de la membresía. El alta de conductores, padres y responsables es siempre por invitación (`POST /api/invitaciones`), que también se lista (`GET`, pendientes) y se cancela (`DELETE /:id`). Una invitación de padre puede llevar `pasajeroId` y `parentesco`: al aceptarla queda vinculado.
  - `/api/suscripcion`: su suscripción al momento e historial de periodos.
- **Conductor**: ve sus recorridos (`GET /api/recorridos`), da de alta pasajeros solo asignándolos a una parada de uno de sus recorridos, los asigna a sus recorridos, e invita padres solo con el `pasajeroId` de uno de sus pasajeros. Ve los padres de sus pasajeros.
- **Geocodificación** (`src/services/geocodificacionService.ts`): dos proveedores según `GEOCODIFICACION_PROVEEDOR`: `google` (Geocoding de Google, `GOOGLE_MAPS_API_KEY`) o `nominatim` (OpenStreetMap, gratis, `NOMINATIM_URL`, una búsqueda por segundo en fila, se identifica con user-agent); `auto` (por defecto) usa Google si hay clave. Prioriza el país de la empresa (sin limitarse a él). En tests no sale a internet (devuelve null). Destinos y paradas aceptan `lat`/`lng`; si no vienen se geocodifica la dirección, y si tampoco se puede, `400 UBICACION_REQUERIDA`. `GET /api/geocodificacion?direccion=` la usa la web para buscar. **Sugerencias de lugares** (`sugerirLugares`, `GET /api/geocodificacion/sugerencias?texto=&lat=&lng=`, empresa y conductor): busca por nombre o dirección mientras se escribe y devuelve hasta 6 `{ nombre, direccion, lat, lng, tipo: 'escuela' | 'club' | null }`. Con clave, Google Places API (New) (búsqueda por texto, sesgada al país y a `lat`/`lng`); sin clave, Nominatim en el país de la empresa (bueno con direcciones con altura) más Photon (`PHOTON_URL`, OpenStreetMap, por nombre y con algo de tolerancia a errores), sin repetir lugares a menos de 100 m. Si falla, lista vacía.
- Horas como `"HH:MM"`, fechas como `"AAAA-MM-DD"` y días de la semana como array `[1..7]` en la API; los esquemas comunes están en `src/utils/esquemas.ts`.
- **Tests**: cada ruta nueva va en la matriz de `tests/bd/permisos.test.ts` y, si toca datos de la empresa, en `tests/bd/aislamientoAdministracion.test.ts`. `tests/bd/secuenciador.js` corre primero `semilla.test.ts` (que resetea la base), así el resto encuentra las franjas del seed.

## App del celular

- `POST /api/dispositivos { plataforma, tokenPush }`: registra el token de push del celular (tabla `dispositivo`). El token es único: si otro usuario lo tenía (cerró sesión y entró otro en el mismo celular), pasa al usuario actual. `DELETE /api/dispositivos { tokenPush }` lo borra, solo si es del usuario (la app lo llama al cerrar sesión).
- `GET /api/app/mis-hijos` (padre): sus hijos activos en la empresa activa, cada uno con sus recorridos activos y **solo su parada** (dirección, orden, hora y coordenadas), destino, conductor y camioneta. Nunca manda las paradas ni los datos de otros chicos.
- `GET /api/app/recorridos-del-dia?fecha=AAAA-MM-DD` (conductor): sus recorridos activos que se hacen ese día (por defecto hoy en la zona horaria de la empresa), con las paradas en orden y los pasajeros de cada una (con sus padres y si están ausentes ese día).
- `recorridos-del-dia` trae además `viaje` (el en curso de ese día o el último), así la app sabe si mostrar "Iniciar viaje" o "Seguir viaje".
- **Varios países**: "hoy" sale de `hoyEnZona(ahora, empresaActiva.zonaHoraria)` (`src/utils/fechas.ts`): recorridos del día, iniciar viaje, ausencias e historial usan la zona de la empresa (`requireEmpresaScope` la deja en `req.empresaActiva` con el país). `ZONA_HORARIA` (por defecto Montevideo) queda para tareas globales. La moneda es siempre USD (franjas y suscripciones).

## Viaje en vivo

- **Conductor** (`/api/viajes`, rol conductor; siempre su viaje y de la empresa activa, si no 404):
  - `POST /` `{ recorridoId }`: inicia el viaje de hoy de un recorrido suyo, activo y que se hace hoy (`409 RECORRIDO_NO_ES_HOY`). Copia conductor y camioneta y arma `viaje_pasajero` con los pasajeros activos en su parada, con `no_viaja` los que tienen ausencia ese día. Como mucho un viaje en curso por recorrido (`409 VIAJE_EN_CURSO`; bloquea la fila del recorrido para que dos pedidos a la vez no creen dos).
  - `POST /:id/llegada` (una vez; el viaje sigue en curso), `/terminar` y `/cancelar`. Un viaje cerrado responde `409 VIAJE_TERMINADO`.
  - `PUT /:id/pasajeros/:pasajeroId { estado: subio | no_estaba | bajo }`, con `marcado_en`.
  - `POST /:id/ubicaciones { puntos: [{ lat, lng, velocidad?, rumbo?, registradaEn }] }` (1 a 500): se guardan en `ubicacion`; la más nueva queda en memoria y sale por Socket.IO. Un viaje finalizado acepta los puntos atrasados de la cola de la app (no los reenvía); uno cancelado, no.
- **Ver** (`src/services/viajesService.ts`): `GET /api/viajes/:id` es completo para la empresa y el conductor; un padre lo ve solo si va un hijo suyo, con las paradas **sin dirección**, salvo las suyas (orden, coordenadas, `propia` y, en las suyas, `direccion`) y solo sus hijos. Cada casa trae `atendida` y `atendidaEn` (ningún chico de ahí sigue esperando que lo marquen: en la ida, que suba; en la vuelta, que baje; la hora es la última marca), así el padre ve que el micro ya pasó por paradas ajenas sin saber quién sube ahí. Trae `posicion` (de memoria o, si el servidor se reinició, la última guardada).
  - `GET /api/viajes/en-curso` (empresa) y `GET /api/admin/viajes-en-curso` (admin, todas las empresas): resumen con pasajeros por estado y posición.
  - `GET /api/app/viajes-en-curso` (padre): los viajes en curso de sus hijos, con la vista de padre.
- **Ausencias** (`/api/ausencias`, rol padre, solo sus hijos): `POST { pasajeroId, fecha, recorridoId?, motivo? }` desde hoy, para un recorrido del chico o para todos (`recorridoId` null); no se duplica (`409 AUSENCIA_EXISTENTE`). Si el viaje ya está en curso, el chico pendiente pasa a `no_viaja`. `GET` lista las de hoy en adelante; `DELETE /:id` solo si todavía no empezó un viaje de ese día en el que va (`409 VIAJE_INICIADO`).
- **Socket.IO** (`src/tiempoReal/`): se conecta con `auth: { token }` (el token de acceso; sin token válido, error `NO_AUTENTICADO`). Eventos con callback `{ ok, error?, posicion? }`: `unirse { viajeId }` (quien puede ver el viaje), `unirseEmpresa { empresaId }` (rol empresa de esa empresa o admin; el admin sin `empresaId` entra a la de todas) y `salir { viajeId }`. El servidor emite `posicion { viajeId, lat, lng, velocidad, rumbo, registradaEn }` y `viaje { viajeId, ...cambio }` (estado, llegada o pasajero marcado; el cliente vuelve a pedir el detalle) a la sala del viaje, a la de su empresa y a la del admin.
- **Simulación**: `npm run simular -- [--recorrido=Ida] [--velocidad=40] [--desde=2000] [--intervalo=5] [--sin-terminar] [--marca-el-conductor]` entra como `conductor@ejemplo.local` e inicia (o sigue) un viaje del día; arranca `--desde` metros antes de la primera parada (por defecto 2000, para ver los avisos de "llegando"; 0 arranca en la parada) y recorre sus paradas por la API (`scripts/simularViaje.ts`). Los recorridos del seed van de lunes a viernes. Con `--marca-el-conductor` el conductor usa la app (inicia, marca, avisa la llegada y termina) y el simulador solo mueve el micro: espera a que inicie el viaje y, en cada parada, a que marque a los chicos (en la app, `EXPO_PUBLIC_GPS_SIMULADO=true` para que no mande su GPS).

## Avisos y mensajes

- **Avisos** (`src/services/avisosService.ts`): cada uno queda en `notificacion` (historial), sale por Socket.IO a la sala del usuario (`usuario:<id>`, evento `aviso`) y como push a sus celulares (`src/services/pushService.ts`, API de Expo de a 100; un token `DeviceNotRegistered` se borra; en tests quedan en `pushEnviados()`). Un tipo apagado en `preferencia_aviso` no se manda (sin fila = activo). El push no frena la respuesta; un aviso que falla no hace fallar la acción.
  - Al padre: `viaje_iniciado` (los que viajan, uno por padre con todos sus hijos), `llegando` (ida: chicos pendientes; vuelta: los que van arriba; estima minutos con la distancia en línea recta y la velocidad del GPS, o 20 km/h; avisa una vez por padre y chico cuando faltan sus `minutos_anticipacion`, 5 por defecto, o a menos de 200 m; marca `aviso_llegando_en`), `subio` / `no_estaba` / `bajo` (al marcar; repetir el mismo estado no repite el aviso) y `llego_destino` (ida: los que van arriba).
  - Al conductor: `ausencia`, cuando un padre avisa que el chico no viaja (por recorrido afectado con conductor).
  - `GET /api/avisos?antes=&limite=` (los del usuario, con `noLeidos`), `POST /api/avisos/leidos { ids? }`, `GET/PUT /api/avisos/preferencias`. Son del usuario: no usan `x-empresa-id`.
- **Mensajes** (`/api/mensajes`, no se borran nunca): `POST /a-la-empresa { texto, pasajeroId? }` (padre, "Avisar a la empresa" en la app): les escribe a los responsables de la empresa (si dice de qué hijo, se agrega el nombre); contestan con las respuestas de siempre. Un padre también puede invitar a otro familiar de su hijo (`POST /api/invitaciones` con `rol: padre` y el `pasajeroId` de su hijo). `POST { recorridoId?, texto?, mensajeRapidoId? }` a los padres (con membresía de padre activa) de los chicos activos del recorrido; el conductor solo a sus recorridos y con recorrido obligatorio (`400 RECORRIDO_REQUERIDO`); la empresa, sin recorrido, a todos los padres de la empresa. Sin destinatarios, `400 SIN_DESTINATARIOS`. `POST /:id/respuestas { texto }`: un destinatario le contesta solo al autor. `POST /:id/leido`. `GET /` los mandados y recibidos en la empresa activa (de los mandados, destinatarios y leídos).
- **Mensajes rápidos** (`/api/mensajes-rapidos`): los generales (`empresa_id` null, del seed) más los de la empresa; la empresa crea, edita y borra solo los suyos (los mensajes ya mandados con uno borrado quedan sin la referencia).
- **Limpieza** (`src/services/limpiezaService.ts`): al arrancar el servidor y cada 6 horas (o `npm run limpiar`) borra `ubicacion`, `notificacion` y `viaje` de más de 30 días, y cierra los viajes que quedaron en curso de días anteriores.

## Cuenta, suscripción e historial

- **Perfil** (`/api/perfil`, cualquier usuario con sesión): `PUT /` nombre, apellido y teléfono (el email no cambia); `PUT /contrasena { contrasenaActual, contrasenaNueva }` (`400 CONTRASENA_INCORRECTA`), cierra todas las sesiones y devuelve `{ tokenAcceso, tokenRenovacion }` nuevos para este dispositivo.
- **Borrar la cuenta** (`DELETE /api/perfil { contrasena }`, lo exige Google Play): el usuario queda anónimo (`Usuario eliminado`, email `eliminado-<id>@micros.invalid`), inactivo y sin membresías activas, vínculos con hijos, dispositivos, sesiones, preferencias ni avisos; sus recorridos quedan sin conductor. No se borran datos de la empresa, viajes ni mensajes. No se puede: admin del sistema (`409 ADMIN_SISTEMA`), único responsable activo de una empresa activa (`409 UNICO_RESPONSABLE`) o con un viaje en curso (`409 VIAJE_EN_CURSO`).
- **Cierre mensual** (`cerrarPeriodo` en `suscripcionService`): registra en `periodo_suscripcion` a cada empresa que no está de baja, que ya existía ese mes y que todavía no tiene el periodo, con los pasajeros activos al cierre, la franja vigente el último día del mes y el monto. Lo ya registrado no se toca; una empresa sin franja que la cubra se informa. Corre solo (`src/services/tareasService.ts`: al arrancar y cada 6 horas cierra el mes anterior, junto con la limpieza) y el admin puede forzarlo: `POST /api/admin/suscripciones/:periodo/cerrar` (solo meses terminados, `400 PERIODO_ABIERTO`).
- **Historial** (`GET /api/viajes/historial?desde&hasta&recorridoId&pagina`, empresa y conductor con su visibilidad): por defecto los últimos 30 días (los viajes se borran a los 30), 50 por página, con duración y pasajeros que subieron, no estaban, no viajaron o quedaron sin marcar. `GET /api/viajes/historial/exportar` (mismos filtros): CSV para Excel (UTF-8 con BOM, `;`), una fila por pasajero de cada viaje, horas en la zona de la empresa. El detalle de un viaje es `GET /api/viajes/:id`.

## Estructura

- `src/app.ts` arma la app de Express (sin levantar el servidor, para poder testearla).
- `src/servidor.ts` arma HTTP + Socket.IO (los tests lo levantan en un puerto libre) y `src/index.ts` lo pone a escuchar.
- `src/controllers`, `src/routes`, `src/middleware`, `src/services`, `src/utils`.
- `prisma/`: esquema, migraciones y seed.
- `tests/` con Jest + Supertest; `tests/bd/` necesita MySQL y corre aparte con `npm run test:bd`; `e2e/` para pruebas de punta a punta.
- La configuración se lee y valida con Zod en `src/utils/configuracion.ts`; las variables están documentadas en `.env.example`.
