# backend · Reglas propias

API de MICROS 2.0: Express 5, TypeScript y Zod. Leé primero `../AGENTS.md`.

## Estructura

```
src/
├── app.ts           arma la app de Express (sin escuchar en un puerto, para poder testearla)
├── index.ts         arranca: config, logger, Prisma, repositories, services, servidor, tareas programadas y apagado ordenado
├── jobs.ts          las tareas programadas del doc 8 y cuándo corre cada una
├── config/          variables de entorno validadas con Zod (loadConfig)
├── db/              cliente de Prisma (createPrismaClient)
├── generated/       cliente que genera Prisma (no se versiona)
├── lib/             piezas sin capa: AppError, logger, OpenAPI, apagado, contraseñas, fechas, programador de tareas
├── middleware/      requestId y log, errores, seguridad (helmet y CORS), rate limiting
├── routes/          una ruta base por recurso (doc 8), montadas en /api/v1 desde routes/index.ts
├── controllers/     validan con Zod y llaman al service
├── services/        reglas de negocio y permisos
├── repositories/    acceso a la base; los únicos que usan Prisma
└── realtime/        Socket.IO: autentica cada conexión y la suma a sus salas (doc 8, «Tiempo real»)
prisma/
├── schema.prisma    esquema de la base (sale del doc 7)
├── migrations/      migraciones SQL, en orden
└── seed.ts          datos de ejemplo para desarrollo
tests/               tests unitarios con Vitest + Supertest (sin base)
tests/integration/   tests contra MySQL real (api y repositories)
```

## Capas

Un pedido entra por la ruta y baja siempre en este orden: **route → controller → service → repository**.

| Capa       | Hace                                                                                              | No hace                                      |
| ---------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| route      | Asocia método y ruta con un controller. Suma middlewares (por ejemplo el rate limiting estricto). | Lógica                                       |
| controller | Valida la entrada con el esquema Zod de `@micros/shared`, llama al service y arma la respuesta.   | Reglas de negocio ni base                    |
| service    | Reglas de negocio y permisos. Tira `AppError` con un mensaje para el usuario.                     | Importar Prisma                              |
| repository | Consulta la base con Prisma, siempre filtrando por la empresa activa (`companyWhere`, RN-08).     | Reglas de negocio, ni el registro de cambios |

**Transacciones:** cuando una regla y sus escrituras tienen que ir juntas, el service abre la transacción y le pasa el `Tx` (opaco, de `repositories/transaction.ts`) a cada repository que usa: `repositories.transactions.run(async (tx) => …)`, o `members.withCompanyLock(scope, async (tx) => …)` cuando además hay que bloquear la fila de la empresa. Si el service tira un `AppError` adentro, no queda nada escrito. Los métodos de repository que pueden ir en una transacción reciben `tx?` como último parámetro.

**Servicios transversales** (doc 8): `ChangeLogService` guarda el registro de cambios (RN-71) y `ParameterService` lee los parámetros (P-09) con una caché de un minuto. Los parámetros que existen, con su unidad, su valor por defecto y su rango, están en `lib/parameters.ts` (`PARAMETERS`, la tabla del doc 5; el seed la usa). `set` revisa el rango, guarda y deja la fila en `change_log` en una transacción, y borra ese valor de la caché. Los services los usan; los repositories no escriben el registro de cambios.

Cada capa recibe la de abajo por parámetro (`createXService(repository)`, `createXController(service)`), así se testea con dobles sin base. `repositories/index.ts` y `services/index.ts` arman todas; `index.ts` les pasa el cliente único de Prisma.

## Reglas

- **Un recurso, un controller, una ruta base** (doc 8), bajo `/api/v1`. No hay rutas por rol (`/driver/...`, `/parent/...`): el service decide qué ve cada rol.
- **Cada controller es uno del mapa de módulos del doc 8**, con su nombre en kebab-case: `AdminCompanyController` → `admin-company.controller.ts`. La lista está en `doc8-controllers.json`, y `tests/architecture.test.ts` la compara con el doc 8 y con los archivos de `src/controllers/`. Un endpoint va en el controller de su módulo, aunque use el service de otro (por ejemplo, `POST /admin/companies/:id/enter` está en `AdminCompanyController` y usa `CompanyService`).
- **Qué importa cada capa** (lo revisa `tests/architecture.test.ts`): un controller importa solo services, esquemas de `@micros/shared`, los tipos de Express y `getAuth`/`getAccess` de `middleware/`; un repository nunca importa un service.
- **Archivos por capa:** `<resource>.routes.ts`, `<resource>.controller.ts`, `<resource>.service.ts`, `<resource>.repository.ts`.
- **Prisma solo en `repositories/`** (y en `db/`, que arma el cliente). ESLint (`no-restricted-imports`) falla si un controller, service, middleware o lib importa el cliente; `tests/architecture.test.ts` lo comprueba.
- **Cada repository recibe la empresa activa** (`CompanyScope`) y la usa en cada consulta con `companyWhere(scope, where)` y en cada alta con `companyData(scope, data)`. Las tablas que llegan a la empresa por su tabla madre filtran por la relación (`{ route: companyWhere(scope) }`). Un id de otra empresa responde 404 (RN-08).
- **La configuración se lee solo desde `config/`**, validada con Zod. Nada de `process.env` suelto en el resto del código. Una variable nueva va también en `.env.example`. En producción la API no arranca si falta un secreto o si quedó el valor de ejemplo.
- **Los esquemas de request y response** se importan de `@micros/shared`. Un esquema con `.meta({ id })` sale como componente en la documentación.
- **Errores:** se tira `new AppError(status, code, message, fields?)`. El manejador responde `{ error: { code, message, fields? } }` (doc 8). `message` es para el usuario: en español, simple y diciendo qué hacer (UX-09). Un `ZodError` sale solo como `400 VALIDATION_ERROR` con `fields`. Cualquier otro error responde 500 con un mensaje genérico y el `requestId`; el detalle queda en el log.
- **Logs:** con el logger (pino, JSON de una línea), nunca `console.log`. Cada pedido lleva un `requestId` (header `x-request-id`) y deja una línea con método, ruta, estado y tiempo. No se loguean bodies, queries, IP ni datos personales; los campos comunes (email, teléfono, contraseña, tokens…) se tapan solos.
- **Seguridad HTTP:** helmet, CORS cerrado a `FRONTEND_URL` fuera de desarrollo, tope del body (`BODY_LIMIT`) y rate limiting general. El limitador estricto (`rateLimiters.strict`) va en login, recuperar contraseña y endpoints públicos.
- **Documentación:** `/api/v1/docs` (y `/api/v1/docs/openapi.json`), solo fuera de producción. Sale de los `RouteDoc` de cada módulo.
- **Tests:** cada endpoint tiene tests de su caso feliz, de validación, de permisos por rol y de aislamiento entre empresas.

## Sesión y autenticación

- **Rutas con sesión:** se protegen con `requireAuth(services.sessions)` (`src/middleware/auth.ts`). En el controller, `getAuth(res)` da `{ userId, sessionId, activeCompanyId }`. Nunca se toma el usuario ni la empresa de lo que manda el cliente.
- **Token de acceso:** JWT HS256 de 15 minutos con `sub` (usuario), `sid` (la sesión, `session.token_family`) y `cid` (empresa activa, A-04). `requireAuth` además revisa que la sesión siga abierta y la cuenta activa: cerrar una sesión corta su token al instante. `401 TOKEN_EXPIRED` es el único error que el cliente resuelve renovando.
- **Token de renovación:** aleatorio, 30 días, guardado solo como sha256 en `session`. Rota en cada uso: cada renovación cierra su fila y crea otra en la misma `token_family`. Si vuelve un token ya rotado después de 60 segundos, se cierran todas las sesiones del usuario (`401 TOKEN_REUSED`, A-06).
- **Contraseñas:** scrypt (`src/lib/password.ts`), mínimo 8 caracteres (`passwordSchema` de `@micros/shared`).
- **Bloqueo de login (A-07):** cada intento queda en `login_attempt`. Con 5 fallos del mismo email o 30 de la misma IP en 15 minutos, el login responde `429 LOGIN_BLOCKED` con `Retry-After`. El mismo `401 INVALID_CREDENTIALS` para un email que no existe y para una contraseña incorrecta.
- **Rate limiting estricto** en registro, login, recuperar y restablecer contraseña.
- **Mails:** `lib/mailer.ts` (nodemailer). Sin `SMTP_HOST` quedan en memoria; en desarrollo el texto sale en el log. En los tests se usa `MemoryMailer` y se lee `outbox`.
- **Hora:** los services reciben un `clock`. En los tests, `testClock()` permite adelantar el tiempo para probar vencimientos.
- **Tests unitarios de services:** `testServices()` arma los services reales sobre repositories en memoria (`tests/helpers/memory-repositories.ts`). Un repository nuevo suma su versión en memoria ahí. Los de integración prueban los repositories reales contra MySQL.

## Empresa activa y permisos

- **Empresa activa (A-04):** viaja en el token (`cid`). Al abrir o renovar la sesión, `permissions.resolveActiveCompany` deja la última elegida (`user.active_company_id`) si sigue vigente; si no, la única que tenga; con varias, ninguna hasta que elija con `POST /auth/active-company` (`AuthService.selectActiveCompany`), que da tokens nuevos en la misma sesión. Vigente = un rol activo o un pasajero activo como familia, en una empresa en prueba o activa (RN-05).
- **Matriz de permisos (A-11):** un solo archivo, `src/lib/permissions.ts`. Cada acción dice su alcance (`company` o `platform`) y qué roles la pueden hacer. La ruta la declara con `authorize(services.permissions, 'member.update')` (`src/middleware/authorize.ts`), que deja el `Access` en `res.locals`; el controller lo toma con `getAccess(res)` y se lo pasa al service. El service saca la empresa con `companyScopeOf(access)`, nunca del cliente.
- **Respuestas:** sin empresa activa, `409 COMPANY_REQUIRED`; sin vínculo con la empresa del token, `404 NOT_FOUND` (RN-08, nunca 403); con vínculo pero con la empresa suspendida o de baja, `404 COMPANY_UNAVAILABLE`, para que la app diga que no está disponible; con vínculo pero sin el rol, `403 FORBIDDEN`. Los roles se revisan en cada pedido: quitar un rol corta el acceso enseguida.
- **Administrador del sistema (P-12):** entra a cualquier empresa, en cualquier estado, con `POST /admin/companies/:id/enter`, y ahí cuenta como su administrador (`access.asSystemAdmin`). Cada entrada queda en `change_log` con la acción `ENTER`. Lo que hace se reconoce porque el usuario es administrador del sistema, sin un campo aparte (D-45).
- **Acción nueva:** se suma a `PERMISSIONS` y a la tabla de `tests/permissions.test.ts`, que prueba todos los roles contra cada endpoint y compara con la columna «Quién» del doc 8.
- **Registro de cambios (RN-71):** las altas, cambios y bajas de empresas y miembros escriben su fila con `ChangeLogService.record(entry, tx)`, dentro de la misma transacción que el cambio.
- **Ninguna empresa sin administrador (RN-07, D-44):** `MemberService.update` trabaja dentro de `members.withCompanyLock` (`SELECT … FOR UPDATE` sobre la empresa): aplica el cambio y, si la deja sin administradores activos, lo deshace con `409 LAST_ADMIN`. Si el miembro deja de ser conductor activo, `members.unassignDriver` saca sus recorridos y vehículos (RN-09, D-45).

## Invitaciones

- **Quién invita a quién (RN-03, A-11):** `INVITABLE_ROLES` en `src/lib/permissions.ts`. El administrador invita cualquier rol; el responsable, solo a otro responsable o a un autorizado de un pasajero del que es responsable activo (si no, 404). El responsable reenvía solo las que mandó él; listar y cancelar son del administrador.
- **Token (RN-02):** aleatorio; en `invitation.token_hash` va solo su sha256. El link (`INVITATION_URL?token=…`) y el texto para WhatsApp se devuelven solo a quien invita, al crear y al reenviar. Vence a los `invitation_valid_days` días (parámetro, 7 por defecto). Reenviar cambia el token: el link anterior deja de servir. Con email, además se manda por mail; si el mail falla, la invitación igual se crea.
- **Estado:** no se guarda, sale de las fechas (`statusOf`): `ACCEPTED` (used_at), `CANCELED` (canceled_at), `EXPIRED` (expires_at pasado) o `PENDING`.
- **Aceptar (F-01):** `POST /invitations/accept` con sesión, o `POST /auth/register` con `invitationToken` para quien no tiene cuenta (la cuenta y el vínculo se crean en la misma transacción). `InvitationService.redeem` marca la invitación usada con un `updateMany` condicionado (dos pedidos a la vez la usan una sola vez), suma el rol en `company_member` o el vínculo en `family_member` (o los reactiva; un responsable no pasa a autorizado), deja la empresa como activa y escribe dos filas en `change_log`. Un link usado, vencido o cancelado responde 409 con su código; uno que no existe, 404.

## Tareas programadas

- **Doc 8, «Tareas programadas»:** no son endpoints, las corre el servidor solo. `src/jobs.ts` dice cuándo corre cada una (`dailyAt('03:00', JOBS_TIME_ZONE)`); la regla está en un service, como siempre. `lib/scheduler.ts` las corre a su hora, deja en el log cada corrida (`job finished` o `job failed`) y al apagar no arranca ninguna más.
- **Se pueden correr dos veces** (o en dos servidores a la vez) sin problema: la segunda no encuentra nada que hacer. Con `JOBS_ENABLED=false` un servidor no las corre.
- **Retención (`dataRetentionJob`, H-05, RN-70):** cada noche `RetentionService` borra los viajes (con sus paradas, pasajeros, marcas y ubicaciones, en cascada) y los avisos (con sus push) de más de `data_retention_days` días (90 por defecto; un valor inválido o 0 usa 90), más las sesiones y links de recuperar contraseña vencidos y los intentos de login de más de un día. Lee el parámetro en cada corrida. `RetentionRepository` trabaja sobre toda la base, sin empresa (lo usa solo esta tarea) y borra de a 1000 filas. Lo mismo `MembershipRepository.findTrialsEndingBy` y las franjas, que son de la plataforma.
- **Cierre de viajes viejos (`closeStaleTripsJob`, RN-45):** cada hora `TripService.closeStale` pide a `trips.findInProgressBefore` (toda la base, como la retención) los viajes en curso de antes de mañana en UTC, y cierra como `AUTO_CLOSED` los de una fecha anterior al día de su empresa en su zona. `trips.autoClose` solo cambia uno que sigue en curso, así dos servidores no lo cierran dos veces.
- **Fin de la prueba (`endTrialsJob`, P-14, D-42):** cada hora `MembershipService.endTrials` pasa a activa cada empresa en prueba cuyo `trial_ends_on` (el primer día sin prueba) ya llegó en su zona horaria, y en la misma transacción le crea su primer `membership_period`: empieza y vence (se paga por adelantado) el primer día de vencimiento desde `trial_ends_on`, termina el día antes del vencimiento siguiente y lleva la franja vigente ese día para sus pasajeros activos (`activated_at` y no dados de baja); si no llega a ninguna (por ejemplo, sin pasajeros), la más baja vigente. Si no hay ninguna franja vigente, la empresa igual sale de la prueba y el error queda en el log. El paso a activa queda en `change_log` sin usuario (autor «Sistema»).
- **Viaje demorado (`delayedTripsJob`, N-07, RN-52, D-53):** cada minuto `DelayedTripService.check` pide a `routes.activeDepartures` (toda la base) los recorridos activos de las empresas en prueba o activas. Para los que se hacen hoy en la zona de su empresa y ya pasaron `delayed_trip_minutes` (15) de su hora, sin pasar la hora siguiente, sin un viaje de hoy (`trips.list`) y sin aviso (`notifications.sentForRoute`, que busca `routeId` y `date` en `data`), avisa a las familias de quienes viajan ese día (`DayPlanService.ridersOn`, sin los que no viajan) y a los administradores.
- **Cierre del mes (`monthlyCloseJob`, P-06, D-57):** cada hora `MembershipService.closeMonths` pide a `membership.billedCompanies` (toda la base) las empresas con algún período. Con la empresa bloqueada (`companies.lockStatus`), `membership.closeEnded` deja `UNPAID` los períodos en curso que terminaron; a una activa le abre el siguiente (`createPeriod`, que no duplica) cuando llega su vencimiento. Si estuvo suspendida o de baja, el siguiente arranca en el vencimiento que sigue al día en que volvió (`membership.activeSince`, del registro de cambios).
- **Vencimientos (`membershipDueJob`, P-15, P-16):** cada hora `MembershipService.checkDues`. Pasados `membership_grace_days` desde el vencimiento sin pagar más viejo (`membership.billing`), suspende la empresa activa con `NONPAYMENT` en una transacción con la empresa bloqueada, deja la fila en `change_log` sin usuario y corta el tiempo real. Los recordatorios salen desde las 09:00 de la empresa, uno por vencimiento y tipo: `notifications.sentWith` busca `reminder` y `dueOn` en `data`.
- **Recordatorios de cuota (`feeRemindersJob`, C-06):** cada 15 minutos `FeeService.sendReminders`; ver «Mensualidades».
- **Tarea nueva:** su regla va en un service con tests unitarios, el borrado o cambio en un repository con su test contra MySQL, y la tarea en `createJobs`.

## Registro de cambios (E-09)

**Cada fila que toca a un pasajero lleva su `passengerId`** (el pasajero, su plan semanal, sus responsables y autorizados y sus invitaciones): así la empresa ve el historial completo del chico con `?passengerId=`. Un domicilio es de toda la familia: deja una fila por cada hermano activo. Un cambio que no toca a un pasajero lo deja nulo.

**Lo que hace el sistema solo** (una tarea programada) se guarda con `userId: null`: la API lo devuelve con `user: null` y `author: 'Sistema'` (`SYSTEM_AUTHOR`). Lo que hace una persona lleva `author` con su nombre y apellido.

`GET /change-log` (solo el administrador de la empresa) lista las filas de `change_log` de la empresa activa, de la más nueva a la más vieja, con quién la hizo (`user.isSystemAdmin` marca al administrador del sistema, D-45), el nombre y apellido del pasajero (`passengerName`, aunque esté dado de baja; nulo sin `passengerId`, sale en la misma consulta), el nombre de la familia (`familyName`: el `entityId` de `family`, o el `familyId` que guarda un `fee_payment` en su `after` o su `before`) y el del miembro del equipo (`memberName`, de `company_member`, aunque esté dado de baja), y el antes y el después. Los dos nombres salen de `changeLog.namesOf`, una consulta por tabla para toda la página (`familyIdOf` y `memberIdOf` en el service). Filtra por `entity`, `entityId` (con `entity`), `passengerId` y por `from` y `to`, que son días de la empresa en su zona horaria, los dos incluidos (`zonedDateTime` en `lib/dates.ts`).

## Vehículos y destinos (E-03, R-14)

- **Bajas lógicas (RN-33):** un vehículo o un destino nunca se borra: `POST /:id/deactivate` y `/activate` cambian `active`. Si ya estaba así, no hace nada ni deja fila en el registro de cambios. Cada alta, cambio y baja queda en `change_log` (`entity` `vehicle` o `destination`; activar es `UPDATE`).
- **Matrícula:** se normaliza en `licensePlateSchema` (mayúsculas, un espacio entre partes). La repetida en la empresa la rechaza el índice único y el repository devuelve `'PLATE_TAKEN'` (409 `LICENSE_PLATE_TAKEN`).
- **Conductor habitual:** tiene que ser un conductor activo de la empresa con la cuenta activa (`vehicles.isActiveDriver`).
- **Lugares (D-17):** no hay catálogo. `GET /places` (`PlaceService`) los busca para un destino o para un domicilio. `lib/places.ts` define `PlaceFinder` y sus proveedores: Google Places (New) o OpenStreetMap (Nominatim, de a un pedido por segundo, más Photon), elegidos con `PLACES_PROVIDER` (`auto`: Google si hay `GOOGLE_MAPS_API_KEY`). Las respuestas se juntan sin repetir lugares a menos de 100 m, hasta 6; un proveedor que falla queda en el log y no corta la búsqueda. `index.ts` arma el proveedor con el `fetch` real; los tests usan `MemoryPlaceFinder` (`testServices().places`) y nunca salen a internet.

## Pasajeros, familias y domicilios (E-04 a E-06, E-12 a E-16, E-19, F-14, F-16)

- **Quién ve a quién (RN-25, RN-26):** `services/family-access.ts`. El administrador llega a toda la empresa; un responsable, a sus hijos que no estén dados de baja y, de la familia, solo a ellos; un autorizado ve al pasajero, sin documento, domicilios ni familia. Lo que no es suyo responde 404. La matriz deja pasar el rol y este archivo decide sobre cada pasajero: quien es responsable de uno y autorizado de otro no mezcla permisos.
- **Alta (E-04, E-06):** con `guardian` crea la familia y su invitación (`InvitationService.issue`, en la misma transacción; el mail sale cuando terminó). Con `familyId` es un hermano: los responsables de la familia quedan vinculados sin otra invitación; si nadie aceptó todavía, se invita al contacto de la última invitación abierta.
- **Documento (RN-20):** se normaliza en `documentNumberSchema`. El repetido en la empresa lo rechaza el índice único y el repository devuelve `'DOCUMENT_TAKEN'` (409).
- **Estado (E-12):** pasa a `READY` al confirmar los datos (`FamilyService.confirmDetails`), con documento y un domicilio aceptado. Ahí se guarda `activated_at`, que es lo que cuenta para la franja (RN-10).
- **Baja y reactivación (E-16, E-19):** la baja cierra sus recorridos y lo saca de sus paradas (`route-stops`); el vínculo con la familia queda, pero no lo ve. Al volver queda `READY` si ya lo estaba y la familia tiene un domicilio aceptado; si no, `WAITING_FOR_FAMILY`, sin contar para la franja.
- **Domicilios (E-14, RN-23):** si la familia tiene un pasajero en un recorrido vigente, lo que ella agrega o mueve crea un `address_change` pendiente. Un domicilio nuevo queda `PENDING`; uno que ya estaba sigue con su ubicación hasta que la empresa acepta. Un pedido nuevo cierra el anterior, así la empresa nunca acepta algo distinto de lo que vio. Lo que carga la empresa se aplica directo.

- **Ausencias (F-11, R-11):** `AbsenceService`. Desde hoy en la zona de la empresa; `source` sale de quién la carga (la empresa, `COMPANY`; la familia, `FAMILY`). El conductor las ve solo de los chicos de sus recorridos. Cancelar una que ya empezó no la borra: termina ayer, para que la asistencia (H-03) siga mostrando esos días. El día del viaje las lee `routes.exceptionsOn` (RN-41). Con el viaje de hoy en curso (RN-46, D-50), `stillOpen` dice si todavía se llega a tiempo: hasta que el micro hace la parada anterior a la suya (donde sube); ahí cambia su estado en el viaje, con el viaje bloqueado.
- **Domicilio para una fecha (F-19, RN-27):** `WeeklyPlanService.createByDate` guarda una fila de `address_by_date` por día y sentido, y reemplaza la que había. Hoy, solo en un sentido cuyo viaje no empezó (`trips.findForPassenger`). El día del viaje la lee `routes.exceptionsOn`, como las ausencias.
- **Asistencia (H-03):** `AbsenceService.attendance` junta los viajes del período en los que iba el pasajero (`trips.attendanceOf`, uno por `trip_passenger`) y sus ausencias que tocan el período (`absences.listBetween`), y cuenta cada estado. Solo el administrador.

## Recorridos (R-01 a R-17)

- **Cuatro services (doc 8, módulo 11):** `RouteService` (asistente, datos, estado), `StopService` (orden y paradas a mano), `RouteAssignmentService` (pasajeros y fechas) y `DayPlanService` (cómo queda un día). Comparten `route-editor.ts`: `find` (el conductor solo ve los suyos), `detail` y `edit`, que bloquea el recorrido, aplica el cambio, acomoda las paradas, deja una fila en el registro y devuelve el recorrido completo.
- **Las paradas salen de los domicilios (R-02, RN-31):** `route-stops.ts`. Todo service que cambie algo de lo que dependen (recorrido, plan semanal, pasajero, domicilio, destino) trabaja dentro de `routeStops.keepingTimes(scope, work)` y, en la transacción, llama a `routeStops.arrange(scope, routeIds, tx)`. `arrange` se puede repetir: si ya están bien, no toca nada. Una parada `manual` queda donde la empresa la puso.
- **Las cuentas** (quién viaja cada día, dónde va una parada, cuántos hay en cada tramo) son puras y están en `lib/route-plan.ts`.
- **Ida y vuelta (R-05):** dos recorridos enlazados por `paired_route_id`. Mientras los dos son borrador, `edit` copia en la vuelta lo que cambia en la ida y la deja en orden inverso. Al revés, no. Las paradas a mano son de un solo sentido.
- **Horas por las calles (R-06):** `lib/route-distances.ts` define `RouteDistances`, con Google Routes u OSRM según `ROUTES_PROVIDER` (`auto`: Google si hay `GOOGLE_MAPS_API_KEY`; si no, OSRM si hay `OSRM_URL`). Si falla, o no hay ninguno, se estima en línea recta a 20 km/h. En producción la API no arranca sin un proveedor de calles (D-48; cuál, está pendiente). Se le pregunta después de la transacción, para no tener la base bloqueada; si el camino cambió mientras tanto, esas horas se descartan. Los tests usan `MemoryRouteDistances` (`testServices().distances`).
- **Transacciones:** van en `READ COMMITTED`, para que quien esperó un bloqueo lea lo que dejó el otro.

## Viajes (V-01 a V-19)

- **`TripService`** (doc 8, módulo 12): `today` lista los recorridos activos del conductor que salen hoy en la zona de la empresa (`routeEditor.todayIn`), y `start` inicia el viaje. Los dos usan `DayPlanService.getDay`, así el viaje copia exactamente lo que la empresa ve en «Ver un día»: paradas, destinos, horas y quién no viaja (RN-41). Lo que cambie después en el recorrido no toca el viaje.
- **Uno en curso por recorrido (V-03, RN-40):** lo asegura el índice único de `trip.in_progress_route_id` (vale el id del recorrido mientras está en curso, y nulo después). `trips.create` devuelve `'TAKEN'` si choca con él o con `client_id`; el service busca entonces el viaje por `clientId`: si es el mismo pedido repetido, lo devuelve (200); si no, 409.
- **Solo el conductor del recorrido** inicia su viaje, aunque además sea administrador. La empresa ve cualquier viaje; el conductor, solo los suyos (404 para el resto).
- **`MarkService`** (marcas, «Llegué a», «Salí de») y terminar o cancelar trabajan con el viaje bloqueado (`trips.lock`, `SELECT … FOR UPDATE`) y en curso (`lockInProgress` en `trip-access.ts`); si no, 409 `TRIP_CLOSED`. Qué marca vale según sentido y lugar (RN-47) está en `refusalOf`.
- **La cola sin señal (V-13):** las marcas se aplican por `capturedAt`; una más vieja que la última del pasajero queda en el historial sin cambiar su estado. Un `clientId` repetido no se guarda dos veces. Las que no valen vuelven en `rejected` y no frenan el resto del lote. Repetir «Llegué a», «Salí de», terminar o cancelar no cambia nada.
- **`LocationService`** guarda los puntos del GPS (`locations.save`, con `skipDuplicates` sobre el índice único `trip_id, captured_at`: la cola se puede reenviar entera) y arma el camino con sus kilómetros (`distanceMeters` de `lib/places.ts`, punto a punto). Uno terminado acepta los puntos tomados hasta `finishedAt`; uno cancelado, 409 (RN-44).
- **Excel (H-07):** `ExportService.trips` pide el historial a `TripService.list` de a `EXPORT_PAGE_SIZE` hasta tenerlo todo y lo arma con `lib/spreadsheet.ts` (exceljs), que sirve para cualquier planilla de una hoja (C-05). El controller manda el archivo con `res.attachment`.
- **Avisos del viaje (N-01, N-03 a N-06, N-15, N-16):** `services/trip-notices.ts` arma el texto y a quién va; `TripService.start` y `MarkService` lo llaman después de su transacción. Una marca que corrige otra de la que la familia ya tuvo aviso retira ese aviso (`notifications.withdraw`) y manda la corrección. `AbsenceService` le avisa al conductor al crear o cancelar una ausencia (N-08, `daysText`). `LocationService.save` llama a `ArrivingNotices.check` con la última posición (N-02): línea recta a la velocidad del GPS (`minutesAway`), una vez por persona (se mira en `notification`). «Viaje demorado» (N-07, D-53) lo manda `DelayedTripService.check`: ver «Tareas programadas».

## Dispositivos y preferencias de avisos (A-12, F-13)

- **`DeviceService`** guarda el token de push atado a la sesión (`session.device_id`): `sessions.revokeFamily` lo borra al cerrar sesión, solo si sigue siendo de esa persona. El token es único: si lo registra otra cuenta, pasa a ella. Un token nuevo para la misma sesión borra el viejo.
- **`NotificationPreferenceService`**: sin fila en `notification_preference`, el tipo está prendido; los minutos de «llegando» están en `user.arriving_notice_minutes`. Son de la persona: no usan la empresa activa.

## Avisos (F-12, N-09, N-14)

- **`NotificationService.notify(scope, notice)`** es lo que usan los demás services para avisar: filtra a quien apagó el tipo (`notificationPreferences.disabledFor`, RN-53), guarda un aviso por persona y se lo pasa a `PushService`. Cada aviso guardado sale además en vivo a su sala (`notification:new`). `withdraw` retira avisos de la bandeja (N-16) y manda `notification:withdrawn` con los ids a cada persona. Nunca tira: un error queda en el log (`notification failed`). Se llama después de la transacción de la acción.
- **`lib/push.ts`** define `PushSender` y `expoPush`, el servicio de push de Expo (D-52): `createPushSender` lo arma según `PUSH_PROVIDER` (`none`: ninguno, los avisos quedan solo en la bandeja), con `EXPO_PUSH_URL` y el `EXPO_ACCESS_TOKEN` opcional. Manda de a 100; `DeviceNotRegistered` vuelve como `invalidToken`, y un pedido que falla deja los suyos `FAILED` y sigue con el resto. Los tests de los services usan `MemoryPushSender` (`testServices().push`): `sent`, `answers` por token y `down`; los de Expo, un fetch falso (`tests/expo-push.test.ts`).
- **`PushService`** deja cada intento en `push_delivery` y borra los tokens con `invalidToken` (N-14). `listDeliveries` los muestra al administrador del sistema con `notifications.deliveries` (toda la base, sin el token); los de un celular borrado se van con él.

## Mensualidades (C-01 a C-12)

- **`FeeService`** (doc 8, módulo 16). La configuración (C-01) es `company.fees_enabled` más la fila de `fee_settings`; sin fila, vale `DEFAULT_FEE_SETTINGS`. `fees.saveSettings` cambia las dos en la misma transacción y el service deja la fila de `change_log` (`fee_settings`), salvo que no cambie nada.
- **Estado de una familia (C-03, D-51):** la cuenta es pura, en `lib/fees.ts` (`feeStateOf`): se paga por mes adelantado y se debe desde el mes del primer chico activo o desde el primer vencimiento a partir de `fee_settings.enabled_on` (la primera vez que se prendió), el más tarde. No se guarda: sale de los pagos sin deshacer.
- **Pagos (C-04):** `recordPayment` y `undoPayment` bloquean la familia (`fees.lockFamily`, `SELECT … FOR UPDATE`), así dos pagos a la vez no marcan el mismo mes. Deshacer marca `undone_at` con un `updateMany` condicionado: repetirlo no deja otra fila en el registro.
- **Listado y Excel (C-05, C-11):** `fees.familyFees` trae las familias con algún chico activo (por recorrido o por conductor, con sus pagos sin deshacer) y el service calcula el estado de cada una con la misma cuenta que la cuota; el resumen se cuenta antes del filtro de estado. El Excel usa `lib/spreadsheet.ts`, como el de viajes.
- **Recordatorios (C-06 a C-08, D-54):** `FeeService.sendReminders` (lo corre `feeRemindersJob` cada 15 minutos) pide a `fees.enabledCompanies` (toda la base) las empresas con el módulo prendido y, desde su `reminderTime` hasta la medianoche, manda a los responsables de cada familia a la que le toca hoy (`remindsToday` en `lib/fees.ts`, pura). Uno por día: `notifications.sentSince` mira si ya tiene un aviso `FEE` desde la medianoche. `recordPayment` avisa «Quedaste al día» después de la transacción, solo si la familia estaba vencida y quedó sin deber nada.
- **Quién llega (C-09, C-12):** `reach` en el service. El conductor, según `driverPermission`, solo a las familias con un chico en sus recorridos; el responsable, a la suya con `familyAccess` (solo ve a sus hijos). Con el módulo apagado, 404 para todos.

## Mensajes rápidos (N-12, V-19)

- **`QuickMessageService`** (doc 8, módulo 15). Las generales (`company_id` nulo) vienen de la migración `general_quick_messages`; los repositories en memoria tienen las mismas. `quickMessages.find` solo encuentra las activas de la empresa: una general responde 404. Cada alta, cambio y baja deja su fila en `change_log`; un `PATCH` vacío no deja ninguna.

## Mensajes (N-10 a N-20)

- **`MessageService`** (doc 8, módulo 15) decide quién manda a quién (RN-55) y a quién le llega: `messages.families` busca las familias activas de los pasajeros activos, por recorrido (asignación vigente ese día), destino (ficha o plan semanal) o pasajero (`guardiansOnly` para N-11), y `messages.admins` a los administradores (F-18). Cada mensaje sale como aviso `MESSAGE` por `NotificationService.notify`. Una respuesta es otro `message` con `reply_to_id`, que le llega solo al autor (RN-54).

## Seguimiento de la familia (F-04 a F-10)

- **`TrackingService`** (doc 8, módulo 13) arma la vista de la familia con funciones puras: `inWindow` (RN-50), `phraseOf` (F-04) y `timelineOf` (F-08). La familia nunca recibe un `Trip` entero: solo su parada y su destino con nombre y dirección, y las paradas ajenas agrupadas (`OTHER_STOPS`, RN-26).
- **La posición sale solo dentro de la ventana**, contando a todos los hijos de quien pide que van en ese viaje (`familyMembers.activeLinks`): fuera de ella, `position` es `null` aunque haya puntos.
- **Cuánto falta (F-07):** `remainingRoute` arma el camino que falta (desde la última parada que hizo el micro, solo las que tienen algo que hacer) y se lo pide a `RouteDistances`. La cuenta de cada chico se reusa `REMAINING_CACHE_MS` (30 s) mientras las paradas por hacer sean las mismas.

## Tiempo real (doc 8, «Tiempo real»)

- **Los services no conocen Socket.IO.** Mandan por `Realtime` (`lib/realtime.ts`): `toUsers`, `toCompany` y `disconnectUser`. Empieza mudo; `realtime/socket-server.ts` lo conecta al servidor de sockets al arrancar (`index.ts`). En los tests, `testServices().realtime` anota en `sent` lo que se manda y en `disconnected` a quién se corta.
- **`LiveTripService`** decide qué evento va a qué sala: la flota a `company:{id}` y lo de la familia a cada `user:{id}`, solo de sus hijos y con la posición solo dentro de su ventana (`inWindow` de `TrackingService`). Lo llaman `TripService` (inicio y cierre, también el automático), `MarkService` (solo si algo cambió) y `LocationService` (solo si se guardó algún punto). Nunca hace fallar la acción: el error queda en el log.
- **Autenticación del socket:** `sessions.authenticate` con el token del handshake; la sala de la empresa, con `permissions.authorize(auth, 'trip.fleet')`. Corta al vencer el token. Quien cambia roles o cierra sesiones llama a `realtime.disconnectUser`.
- **Un solo servidor** por ahora: con varios, se suma el adapter de Redis en `attachSocketServer`.
- `tests/socket-server.test.ts` levanta el servidor de verdad en un puerto libre de la máquina y se conecta con `socket.io-client`.

## Términos y consentimiento (A-15, F-02, P-19, D-55)

- **`TermsService`** (doc 8, módulos 3 y 19). Las versiones son de la plataforma, sin empresa (`TermsRepository`): cada una es un link al texto, y la vigente de cada tipo es la última publicada. Publicar deja su fila en `change_log` con `companyId: null`.
- **Quién acepta qué:** todos, los términos y la privacidad; el consentimiento, solo la familia (`terms.isFamily`: responsable o autorizado activo de un pasajero que no está dado de baja).
- **El bloqueo es del servidor:** `PermissionService.authorize`, después de la matriz, pide el consentimiento vigente (`terms.currentConsent`) cuando la acción solo la deja un rol de familia (ningún otro rol de la persona alcanza). Sin aceptarlo, 403 `CONSENT_REQUIRED`. Sin versión publicada, no pide nada: por eso los tests que no publican una no lo ven.

## Administración del sistema (P-02, P-03, P-05)

- **Estado (`CompanyService.setStatusForSystemAdmin`, P-02):** bloquea la empresa (`companies.lockStatus`), decide el estado nuevo (`nextStatus`) y lo guarda con su `change_log`. Si queda suspendida o de baja, corta el tiempo real de `companies.userIds`. `company.suspension_reason` dice si fue a mano o por falta de pago (D-56).
- **Terminar el viaje en una empresa suspendida:** `companyAccess.accessIn` trae `drivingTrip` (el conductor tiene un viaje suyo en curso). `PermissionService` le deja solo `FINISHING_TRIP_ACTIONS`, como conductor; lo demás responde 404 `COMPANY_UNAVAILABLE`.
- **Viajes en curso (`TripService.fleetForSystemAdmin`, P-13):** `trips.companiesInProgress` (toda la base) da las empresas con algún viaje en curso, y para cada una se arma su flota con el mismo `fleetOf` de `GET /trips/in-progress`.
- **Listado de empresas:** `CompanyService.listForSystemAdmin` usa `companies.overviews`, que trabaja sobre todas las empresas (sin empresa activa): los conteos salen de `_count` y el vencimiento sin pagar más viejo de `membership_period`. Si está vencida se decide en el service, con el día de cada empresa en su zona.
- **Meses y pagos (`MembershipService`, P-07, P-18):** `membership.months` trae los meses con su empresa, franja y último pago, sin empresa activa (o de una, para `GET /membership/months`). `recordPayment` lee el mes, bloquea la empresa (`companies.lockStatus`) y marca el pago con un `updateMany` condicionado (dos pagos a la vez: entra uno). Si la empresa estaba suspendida por falta de pago y `membership.owes` dice que no debe nada, la reactiva en la misma transacción.
- **«Tu plan» y subir de franja (P-17, RN-10):** `MembershipService.plan` arma «Tu plan» con `membership.months` y la franja de hoy. `FamilyService.confirmDetails` y `PassengerService` (al reactivar uno listo) llaman a `membershipTiers.recount(scope, tx)` en su transacción: bloquea el período en curso (`lockCurrentPeriod`), cuenta los activos y lo sube con `raisePeriod`. Un período pagado no cambia (D-57): `recount` solo devuelve el cambio con `nextMonth`, para avisar que la franja nueva va desde el mes siguiente. Después de la transacción, `announceUpgrade` avisa a los administradores (`messages.admins`), una vez por período y franja (`notifications.sentWith`).
- **Franjas (`PriceTierService`):** `PriceTierRepository` trabaja sin empresa, como la retención. El alta mira si se cruza con otra y la crea en una transacción `Serializable`: si dos altas que se cruzan van a la vez, MySQL deshace una (P2034) y se reintenta, y ahí ve la otra. Los tests contra MySQL usan franjas de 0 pasajeros desde el año 2200, y antes cierran en 2199 las abiertas de los demás tests.

## Cómo crear un endpoint nuevo

Con `GET /api/v1/health` de ejemplo (RNF-16):

1. **Esquema en `shared/`.** `shared/src/health.ts` define `healthResponseSchema` con Zod y `.meta({ id: 'HealthResponse' })`, y se exporta en `shared/src/index.ts`. Si el endpoint recibe un body, su esquema va ahí también.
2. **Repository.** `src/repositories/health.repository.ts` define la interfaz (`HealthRepository`) y `createHealthRepository(prisma)`. Se suma en `src/repositories/index.ts`. Si la tabla es de una empresa, cada método recibe el `CompanyScope` y usa `companyWhere`.
3. **Service.** `src/services/health.service.ts`: `createHealthService(repository)` con la regla (base caída → `degraded`). Se suma en `src/services/index.ts`.
4. **Controller.** `src/controllers/health.controller.ts`: llama al service, valida la respuesta con el esquema compartido y elige el estado HTTP (200 o 503). Para un body: `const input = schema.parse(req.body)`; si no es válido, el manejador responde 400.
5. **Ruta y documentación.** `src/routes/health.routes.ts` exporta `createHealthRouter(service)` y `healthDocs` (método, ruta, resumen y respuestas). En `src/routes/index.ts` se monta con `router.use('/health', …)` y se suma `healthDocs` a `routeDocs`.
6. **Tests.** Unitarios del service con un repository falso (`tests/health.service.test.ts`) y del endpoint con `testApp()` y services falsos (`tests/app.test.ts`). De integración contra MySQL: el endpoint en `tests/integration/api.test.ts` y cada método del repository, con lo que devuelve la base, en `tests/integration/repositories.test.ts`. El nombre de cada test lleva el código del requerimiento (`[RNF-16] …`). Antes de subirlo, `node ../scripts/mutation-changed.mjs origin/main` (desde `backend/`) tiene que dar 80 % o más: cada mutante que sobrevive es un test que falta o un assert flojo (ver «Qué es un test válido» en `../AGENTS.md`).

## Base de datos

Prisma 7 con MySQL 8 y el adapter de MariaDB. La base local es la de `../database` (`docker compose up -d`, puerto 3308).

- **Nombres del glosario D-43** (doc 7, «Nombres técnicos»): modelos en PascalCase y campos en camelCase, guardados en snake_case con `@@map` y `@map`.
- **Fechas:** con hora, `DateTime` en UTC terminado en `At` (`createdAt`); sin hora, `@db.Date` terminado en `On` o `date`, `startDate`, `endDate`.
- **Toda tabla con datos de una empresa llega a `companyId`**, directo o por su tabla madre (RN-08). El test `tests/schema.test.ts` falla si no.
- **Bajas lógicas** (RN-71): no se borran filas de lo que la empresa da de alta; se marca `active`, `status` o `deactivatedAt`. Solo el histórico se borra a los 90 días (RN-70).
- **Un cambio de esquema va siempre con su migración**, en el mismo PR: se edita `schema.prisma` y se corre `pnpm db:migrate:dev --name <cambio>`. El CI falla si el esquema y las migraciones no coinciden.
- **Nunca editar una migración ya mergeada.** Para corregirla se crea otra migración.
- **Nunca correr `db:reset` contra una base con datos reales.** Los tests de integración usan `DATABASE_URL_TEST`, que se borra y se recrea en cada corrida; su nombre tiene que terminar en `_test`.

## Comandos

```bash
pnpm dev                  # servidor con recarga (tsx watch), en http://localhost:3000/api/v1
                          # documentación: http://localhost:3000/api/v1/docs
pnpm test                 # tests unitarios (Vitest)
pnpm test:integration     # tests contra MySQL (DATABASE_URL_TEST)
pnpm test:coverage:all    # unitarios + integración con la cobertura combinada (mínimo 90 % de líneas y ramas)
pnpm test:mutation        # mutation testing completo de services y lib (Stryker; reporte en reports/mutation/)
pnpm typecheck
pnpm db:generate          # genera el cliente de Prisma (también lo hace pnpm install)
pnpm db:migrate:dev       # crea una migración a partir de los cambios de schema.prisma y la aplica
pnpm db:migrate           # aplica las migraciones pendientes (prisma migrate deploy)
pnpm db:check             # falla si schema.prisma tiene cambios sin migración
pnpm db:seed              # carga los datos de ejemplo (no duplica nada si ya están)
pnpm db:reset             # borra la base, la recrea y la siembra. Solo desarrollo
```

Variables: copiar `.env.example` a `.env`. `DATABASE_URL` es la base de desarrollo, `DATABASE_URL_TEST` la de los tests y `SEED_PASSWORD` la contraseña de los usuarios de ejemplo (`admin@micros.local`, `empresa@ejemplo.local`, `conductor1@ejemplo.local`, `conductor2@ejemplo.local`, `familia1@ejemplo.local` a `familia4@ejemplo.local`).
