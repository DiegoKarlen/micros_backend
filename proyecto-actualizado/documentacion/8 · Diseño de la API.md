# 8 · Diseño de la API

8 de diciembre de 2026 · Documento técnico. Sale de los documentos 1 a 7 y todavía no está programado.

## Para qué sirve

Define cómo se organiza la API propia (D-14) antes de programarla: módulos, controladores, servicios y cada endpoint. El objetivo es que no haya endpoints mezclados ni duplicados. Cada endpoint cita la funcionalidad (documento 3) o la regla (documento 5) que atiende, y las tablas son las del documento 7.

## Reglas de organización

Estas reglas son obligatorias. Un endpoint que no las cumple no entra.

1. **Un recurso, un controlador.** Cada recurso (pasajeros, recorridos, viajes…) vive en un solo controlador, en una sola ruta base. No hay dos endpoints que hagan lo mismo.
2. **La ruta dice el recurso, no el rol.** No hay rutas por rol (`/driver/...`, `/parent/...`). Los permisos de cada rol los decide el servicio con la matriz de permisos (A-11), y la respuesta trae solo lo que ese rol puede ver. Hay dos excepciones, con un motivo claro:
   - `/tracking`: la vista de la familia de un viaje en curso, que por privacidad tiene otra forma (RN-26).
   - `/admin`: lo que hace el administrador del sistema entre todas las empresas.
3. **Capas fijas.** Ruta → controlador → servicio → repositorio.
   - El **controlador** valida la entrada con Zod, llama a un servicio y arma la respuesta. No tiene reglas de negocio ni toca la base.
   - El **servicio** tiene las reglas de negocio y los permisos. Puede usar otros servicios.
   - El **repositorio** es el único que usa Prisma.
4. **Empresa activa.** La empresa con la que trabaja el usuario viaja en el token (A-04). Cada repositorio filtra por ella. Un dato de otra empresa responde 404 (RN-08).
5. **Acciones que no son altas ni cambios** se escriben como sub-ruta con verbo en infinitivo y `POST`: `/trips/:id/finish`, `/invitations/accept`.
6. **Sin señal.** Lo que manda el celular del conductor acepta lotes y un `clientId` por elemento. Repetir un envío no duplica nada (V-07, V-13).
7. **Los avisos no se piden.** Ningún endpoint "manda un aviso" suelto: los avisos salen de los servicios cuando pasa el hecho (una marca, un pago), a través del servicio de avisos.

## Convenciones

- **Base:** `/api/v1`. JSON en `camelCase`. Rutas en inglés (D-43), en plural y con guiones (`/quick-messages`). Los nombres salen del glosario del documento 7 (Nombres técnicos).
- **Autenticación:** `Authorization: Bearer <token de acceso>`. El token de acceso dura 15 minutos y se renueva con el de renovación (A-06).
- **Listas:** paginadas con `?page=1&pageSize=50` y filtros por query. Responden `{ data: [...], total }`.
- **Errores:** `{ error: { code, message, fields? } }`, con el mensaje listo para mostrar en lenguaje simple (UX-09). Códigos HTTP: 400 datos inválidos, 401 sin sesión, 403 sin permiso, 404 no existe o es de otra empresa, 409 conflicto con una regla (por ejemplo, un viaje ya en curso), 429 demasiados intentos. Sin empresa activa elegida responde 409 `COMPANY_REQUIRED`. Una empresa suspendida o dada de baja en la que la persona tiene vínculo responde 404 con el código `COMPANY_UNAVAILABLE`, para que la app diga que no está disponible (D-45, 16/12).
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
| 1 | Autenticación | `/auth` | AuthController | AuthService, SessionService, GoogleAppleAuthService |
| 2 | Mi cuenta | `/me` | AccountController | UserService, DeviceService, NotificationPreferenceService |
| 3 | Términos | `/terms` | TermsController | TermsService |
| 4 | Empresas | `/companies` | CompanyController | CompanyService |
| 5 | Miembros | `/members` | MemberController | MemberService |
| 6 | Invitaciones | `/invitations` | InvitationController | InvitationService |
| 7 | Vehículos | `/vehicles` | VehicleController | VehicleService |
| 8 | Destinos | `/destinations` | DestinationController | DestinationService |
| 9 | Pasajeros | `/passengers` | PassengerController | PassengerService, AbsenceService, WeeklyPlanService |
| 10 | Familias y domicilios | `/families`, `/addresses` | FamilyController, AddressController | FamilyService, AddressService |
| 11 | Recorridos | `/routes` | RouteController | RouteService, StopService, RouteAssignmentService, DayPlanService |
| 12 | Viajes | `/trips` | TripController | TripService, MarkService, LocationService |
| 13 | Seguimiento | `/tracking` | TrackingController | TrackingService |
| 14 | Avisos | `/notifications` | NotificationController | NotificationService, PushService |
| 15 | Mensajes | `/messages`, `/quick-messages` | MessageController, QuickMessageController | MessageService |
| 16 | Mensualidades | `/fees` | FeeController | FeeService, FeeReminderService |
| 17 | Membresía | `/membership` | MembershipController | MembershipService, PriceTierService |
| 18 | Registro de cambios | `/change-log` | ChangeLogController | ChangeLogService |
| 19 | Administración del sistema | `/admin` | AdminCompanyController, AdminMembershipController, AdminSystemController | CompanyService, MembershipService, PriceTierService, ParameterService, TermsService, PushService |
| 20 | Lugares | `/places` | PlaceController | PlaceService |

Hay además **servicios transversales**, sin controlador propio, que usan los demás:

| Servicio | Qué hace |
|---|---|
| PermissionService | Matriz de permisos: qué rol puede hacer qué sobre qué (A-11). |
| NotificationService | Crea el aviso, respeta las preferencias, lo manda en vivo y por push (N-09). |
| PushService | Habla con el servicio de push de Expo, guarda cada envío y limpia tokens inválidos (N-14). |
| ChangeLogService | Guarda cada baja y cambio importante (E-09, RN-71). |
| ParameterService | Lee los parámetros configurables, con caché (P-09). |
| TimeZoneService | "Hoy", horarios y vencimientos en la zona de cada empresa (RNF-19). |
| EmailService | Mails de recuperación de contraseña e invitaciones por mail (A-08). |
| ExportService | Exporta listados a Excel (C-05, H-07). |

## Endpoints por módulo

### 1. Autenticación · `/auth`

**AuthController** → AuthService, SessionService, GoogleAppleAuthService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| POST | `/auth/register` | Crea una cuenta con email y contraseña. Si viene un token de invitación, la acepta en el mismo paso. | Público | F-01, A-01 |
| POST | `/auth/login` | Entra con email y contraseña. Devuelve token de acceso, de renovación y empresas. | Público | A-05, A-07 |
| POST | `/auth/google` | Entra o crea la cuenta con Google. Misma cuenta si el email ya existe. | Público | A-17, RN-74 |
| POST | `/auth/apple` | Igual, con Apple (iPhone). | Público | A-17 |
| POST | `/auth/refresh` | Renueva la sesión. Si el token ya se usó, cierra todas las sesiones de esa familia. | Público | A-06 |
| POST | `/auth/logout` | Cierra la sesión actual y borra el token de push del dispositivo. | Todos | A-12 |
| POST | `/auth/logout-all` | Cierra todas las sesiones salvo la actual. | Todos | A-14 |
| POST | `/auth/forgot-password` | Manda el link de recuperación por mail. Responde igual exista o no el email. El link abre la app si está instalada (pendiente para la fase de la app, D-44). | Público | A-08 |
| POST | `/auth/reset-password` | Cambia la contraseña con el link. Cierra todas las sesiones (D-44). | Público | A-08 |
| POST | `/auth/active-company` | Cambia la empresa activa y devuelve un token nuevo. | Todos | A-04 |

### 2. Mi cuenta · `/me`

**AccountController** → UserService, DeviceService, NotificationPreferenceService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/me` | Mis datos, mis empresas (con sus roles y su zona horaria, RNF-19) y la empresa activa. | Todos | A-02, A-09 |
| PATCH | `/me` | Cambia nombre, apellido y teléfono. | Todos | A-09 |
| PUT | `/me/password` | Cambia la contraseña. Cierra las otras sesiones. | Todos | A-09 |
| DELETE | `/me` | Borrado lógico de la cuenta, con las restricciones de RN-07. | Todos | A-10 |
| POST | `/me/devices` | Registra o actualiza el token de push del celular. | Todos | A-12 |
| DELETE | `/me/devices/:token` | Quita un token de push. | Todos | A-12 |
| GET | `/me/notification-preferences` | Tipos de aviso prendidos y minutos de "llegando". | Todos | F-13 |
| PUT | `/me/notification-preferences` | Los cambia. | Todos | F-13 |

Dispositivos y preferencias (29/12): `POST /me/devices` recibe `pushToken` (hasta 255 letras) y `platform` (ANDROID, IOS o WEB) y lo deja atado a la sesión que pide: cerrar esa sesión lo borra (A-12). Si el token lo tenía otra cuenta (otra persona entró en el mismo celular), pasa a esta; si la sesión ya tenía otro token, el viejo se borra. Repetirlo solo actualiza `last_used_at`. `DELETE /me/devices/:token` quita un token propio; si no existe o es de otra persona, no hace nada (204). `GET /me/notification-preferences` devuelve `arrivingNoticeMinutes` (5 por defecto) y `types`, cada tipo de aviso con `true` (prendido) o `false`; sin elegir, todos prendidos (RN-53). `PUT` cambia solo lo que viene: `arrivingNoticeMinutes` de 1 a 30 y `types` con los tipos a prender o apagar. Son de la persona, no de una empresa.

### 3. Términos · `/terms`

**TermsController** → TermsService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/terms/current` | Versiones vigentes de términos, privacidad y consentimiento, y si el usuario ya las aceptó. | Público, Todos | A-15, F-02 |
| POST | `/terms/:id/accept` | Registra que el usuario aceptó esa versión. | Todos | F-02, RN-72 |

Términos y consentimiento (A-15, F-02, P-19, RN-72, D-55, 30/12): cada versión es un link al texto (`url`, hasta 255 letras), con su tipo (`TERMS`, `PRIVACY` o `CONSENT`) y su `version` (hasta 20 letras); no hay editor de textos. La vigente de cada tipo es la última publicada. Todos aceptan los términos y la privacidad; el consentimiento, solo la familia: quien es responsable o autorizado activo de un pasajero que no está dado de baja, en cualquier empresa. `GET /terms/current` es público: sin sesión devuelve las vigentes con `accepted: null`; con sesión, `required` dice si esa persona la tiene que aceptar y `accepted` si ya lo hizo. Aceptar una versión que ya no es la vigente responde 409 `TERMS_OUTDATED`; repetirlo no cambia la fecha. Mientras no acepte el consentimiento vigente, lo que la persona hace como familia (lo que ningún otro rol suyo le deja hacer: ver sus hijos, el seguimiento, los mensajes, los avisos) responde 403 `CONSENT_REQUIRED` («Aceptá el consentimiento para seguir.»), así la app muestra la pantalla de aceptar. Lo controla el servidor, no solo la app. Hasta que se publica la primera versión de un tipo, no se pide nada.

### 4. Empresas · `/companies`

**CompanyController** → CompanyService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| POST | `/companies` | Registra una empresa. El usuario queda como primer administrador y la empresa en prueba. | Todos | P-01, P-14, RN-01 |
| GET | `/companies/current` | Datos de la empresa activa. | AE, CO | E-01 |
| PATCH | `/companies/current` | Cambia nombre, contacto, país y zona horaria. | AE | E-01 |

País y zona horaria (21/12): el país se elige de la lista `countries` de `@micros/shared` (código ISO 3166-1 de dos letras, con su nombre en español), y la zona horaria tiene que ser una de ese país (`timeZonesOf`). Al registrar la empresa, si el país tiene una sola zona, la pantalla la completa sola (P-01). Al cambiarlos (E-01), la API revisa el par contando lo que la empresa ya tenía: si cambia el país, hay que mandar también una zona de ese país. Si no, responde 400 `VALIDATION_ERROR` en `timeZone`.

### 5. Miembros · `/members`

Administradores y conductores de la empresa (tabla `company_member`). Un solo controlador para los dos roles, con filtro por rol, para no duplicar "conductores" y "administradores".

**MemberController** → MemberService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/members?role=DRIVER` | Lista de administradores o conductores. Cada conductor trae sus recorridos (para ver cuáles quedan sin conductor antes de darlo de baja, RN-09); un administrador, ninguno. | AE | E-02 |
| GET | `/members/:id` | Un miembro, con sus recorridos asignados. | AE | E-02 |
| PATCH | `/members/:id` | Cambia datos del miembro en la empresa. | AE | E-02 |
| DELETE | `/members/:id` | Baja lógica del vínculo. Falla con 409 si tiene un viaje en curso; sus recorridos quedan sin conductor y se avisa. | AE | E-02, RN-09 |
| POST | `/members/drive-myself` | Suma el rol conductor al administrador que lo pide. | AE | E-02 |

### 6. Invitaciones · `/invitations`

**InvitationController** → InvitationService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| POST | `/invitations` | Crea una invitación: rol, nombre, celular y, para familias, el pasajero. Devuelve el link y el texto para WhatsApp. | AE, RE | A-01, E-06, F-15, RN-03 |
| GET | `/invitations?status=PENDING` | Invitaciones de la empresa: pendientes, aceptadas, vencidas o canceladas (D-46, 16/12), y `validDays`, cuántos días vale una invitación (parámetro `invitation_valid_days`, RN-02). | AE | E-08 |
| POST | `/invitations/:id/resend` | Genera un link nuevo para una pendiente o vencida. | AE, RE | E-08, E-12 |
| DELETE | `/invitations/:id` | Cancela una pendiente. | AE | E-08 |
| GET | `/invitations/by-token/:token` | Datos para mostrar antes de aceptar (empresa, rol, pasajero). | Público | A-16 |
| POST | `/invitations/accept` | Acepta con el token y vincula al usuario. | Todos | F-01, A-01 |

Al aceptar (D-46, 16/12): la invitación de familia vincula solo al pasajero que nombra; los hermanos se suman en el alta del pasajero (E-06). No se exige que el email de quien acepta sea el de la invitación. Un responsable que acepta una invitación de autorizado del mismo pasajero sigue como responsable. Un link usado, vencido o cancelado responde 409 con `INVITATION_USED`, `INVITATION_EXPIRED` o `INVITATION_CANCELED`; uno que no existe, 404. No se invita a la familia de un pasajero dado de baja (409 `PASSENGER_INACTIVE`). Si la invitación tiene email, también se manda por mail; si el mail falla, la invitación se crea igual.

### 7. Vehículos · `/vehicles`

**VehicleController** → VehicleService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/vehicles` | Lista, con filtro de activos. | AE | E-03 |
| POST | `/vehicles` | Crea un vehículo (también desde el asistente de recorrido). | AE | E-03 |
| GET | `/vehicles/:id` | Un vehículo. | AE | E-03 |
| PATCH | `/vehicles/:id` | Cambia matrícula, lugares o conductor habitual. | AE | E-03 |
| POST | `/vehicles/:id/deactivate` | Lo desactiva (no se borra). | AE | RN-33 |
| POST | `/vehicles/:id/activate` | Lo vuelve a activar. | AE | E-03 |

La matrícula se guarda en mayúsculas y no se repite en la empresa (409 `LICENSE_PLATE_TAKEN`); los lugares van de 1 a 99. El conductor habitual tiene que ser un conductor activo de la empresa (si no, 400 con el campo `regularDriverId`); `null` lo saca. Desactivar o activar algo que ya está así no cambia nada. Cada alta, cambio y baja queda en el registro de cambios (RN-71, 17/12).

### 8. Destinos · `/destinations`

**DestinationController** → DestinationService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/destinations?search=` | Destinos de la empresa, por nombre. | AE | R-14 |
| POST | `/destinations` | Crea un destino elegido en el mapa. | AE | R-14 |
| PATCH | `/destinations/:id` | Cambia nombre o ubicación. | AE | R-14 |
| POST | `/destinations/:id/deactivate` | Lo desactiva (no se borra). | AE | RN-33 |
| POST | `/destinations/:id/activate` | Lo vuelve a activar. | AE | R-14 |

No hay catálogo de escuelas (D-17): el lugar se busca con `GET /places` (módulo 20) y el destino se crea con `POST /destinations` cuando se elige. Para cambiar la ubicación se mandan juntos dirección, `lat` y `lng`; los puntos se guardan con 6 decimales. Se puede desactivar un destino o un vehículo que está en uso: quien lo usa lo sigue teniendo y la web avisa antes (18/12). Cada alta, cambio y baja queda en el registro de cambios (RN-71, 17/12).

### 9. Pasajeros · `/passengers`

**PassengerController** → PassengerService, AbsenceService, WeeklyPlanService.

Para la familia, `GET /passengers` devuelve solo sus hijos ("Mis hijos"). No hay otra ruta para eso.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/passengers` | Lista con filtros (estado, destino, recorrido). La familia ve solo los suyos, con su estado del día. | AE, RE, AU | E-12, F-03 |
| POST | `/passengers` | Alta: nombre, destino, ida y vuelta, y responsable. Crea o reutiliza la familia y la invitación. | AE | E-04, E-06 |
| GET | `/passengers/:id` | Ficha del pasajero. A la empresa le trae sus recorridos, con su lugar y sus fechas. El autorizado no recibe domicilios ni cuotas. | AE, RE, AU | E-15, RN-25 |
| PATCH | `/passengers/:id` | Cambia nombre, destino por defecto, ida y vuelta. | AE | E-15 |
| PUT | `/passengers/:id/document` | Carga o cambia el documento. Si ya existe en la empresa, 409 y aviso de posible duplicado. | AE, RE | F-16, E-13, RN-20 |
| DELETE | `/passengers/:id` | Baja lógica. Sale de sus recorridos. | AE | E-16, RN-14 |
| POST | `/passengers/:id/activate` | Reactiva al mismo pasajero, con su documento, familia e historial (D-46, 16/12). | AE | E-19, RN-10 |
| GET | `/passengers/:id/family-members` | Responsables y autorizados del pasajero. | AE, RE | F-14, E-07 |
| DELETE | `/passengers/:id/family-members/:userId` | Quita a un autorizado (o a un responsable, si lo hace la empresa). | AE, RE | F-14 |
| GET | `/passengers/:id/weekly-plan` | Plan semanal. | AE, RE | R-09 |
| PUT | `/passengers/:id/weekly-plan` | Lo carga o reemplaza entero. | AE, RE | R-09, F-16, E-13 |
| GET | `/passengers/:id/addresses-by-date` | Cambios de domicilio por fecha, desde hoy. | AE, RE, CO | F-19 |
| POST | `/passengers/:id/addresses-by-date` | Crea un cambio para uno o varios días y sentido, con un domicilio ya cargado. Avisa a la empresa y al conductor. | RE | F-19, RN-27 |
| DELETE | `/passengers/:id/addresses-by-date/:changeId` | Lo cancela, hasta que empieza el viaje de ese día. | RE | F-19 |
| GET | `/passengers/:id/absences` | Ausencias desde hoy. | AE, RE, AU, CO | F-11, V-11 |
| POST | `/passengers/:id/absences` | Crea una ausencia (hoy, mañana o rango; ida, vuelta o ambos). La familia o la empresa (R-11). | AE, RE | F-11, R-11, N-08 |
| PATCH | `/passengers/:id/absences/:absenceId` | Acorta un rango. | AE, RE | F-11 |
| DELETE | `/passengers/:id/absences/:absenceId` | La cancela ("Sí viaja"), hasta la parada anterior a la suya. | AE, RE | F-11, RN-46 |
| GET | `/passengers/:id/attendance?from=&to=` | Viajes, "no está" y ausencias del período. | AE | H-03 |

Ausencias (22/12): `POST /passengers/:id/absences` recibe `startDate`, `endDate` (sin ella, solo ese día) y `direction` (OUTBOUND, RETURN o BOTH), desde hoy en la zona de la empresa; la familia la guarda como `FAMILY` y la empresa como `COMPANY` (R-11). El autorizado y el conductor del chico (solo de sus recorridos) las ven con `GET`, pero no las cambian. `PATCH` acorta: una fecha hasta anterior a la que tiene, desde hoy y no antes de la fecha desde. `DELETE` («Sí viaja») la cancela; si ya había empezado, los días que pasaron quedan para la asistencia (H-03) y termina ayer. Una que ya terminó responde 404. Cada alta, cambio y cancelación queda en el registro de cambios (`absence`, con su `passengerId`). Con el viaje de hoy en curso (RN-46, D-50, 22/12), la ausencia lo deja «No viaja» y «Sí viaja» lo vuelve a «Pendiente», mientras el micro no hizo la parada anterior a la suya, donde sube (su casa en la ida, su destino en la vuelta): un destino está hecho con «Llegué a» en la ida o «Salí de» en la vuelta, y una casa cuando el conductor marcó a alguien ahí. Si es la primera parada, desde que salió el viaje. Lo que el conductor ya marcó no cambia. Si una de solo hoy llega tarde en todos sus sentidos, 409 `ABSENCE_TOO_LATE` y no se guarda (cancelar, lo mismo); un rango se guarda y la respuesta trae `notice`, que dice que hoy lo resuelve el conductor en la parada. Cancelar una no saca al chico si otra ausencia de hoy lo sigue dejando afuera. El aviso al conductor (N-08, 29/12): al crearla y al cancelarla, el conductor de cada recorrido activo del chico en esos sentidos recibe «Ana no viaja hoy» o «Ana sí viaja hoy» (o «mañana», «el 18/12», «del 18/12 al 20/12»; al cancelar una que ya empezó, lo que queda desde hoy), con el nombre del recorrido. Acortar no avisa.

Domicilio para una fecha (23/12): `POST /passengers/:id/addresses-by-date` recibe `startDate`, `endDate` (sin ella, solo ese día), `direction` (OUTBOUND, RETURN o BOTH) y `addressId`, que tiene que ser un domicilio activo y aceptado de la familia del pasajero (si no, 400 en `addressId`). Lo hace solo el responsable, desde hoy en la zona de la empresa, y se aplica directo (RN-27). Guarda una fila por día y sentido, y responde todas en `changes`; una nueva reemplaza la que había para ese día y sentido. Lo atiende `WeeklyPlanService`. Hoy vale solo en un sentido cuyo viaje todavía no empezó: si es solo de hoy y en todos sus sentidos ya empezó, 409 `ADDRESS_BY_DATE_TOO_LATE`; si no, se saltean esos y la respuesta trae `notice`. `GET` lista las filas desde hoy, por fecha y con la ida primero; las ven la empresa, el responsable y el conductor de un recorrido del chico. `DELETE` cancela una fila, con el mismo 409 si el viaje de ese día y sentido ya empezó; una de un día que ya pasó responde 404. Cada alta y cancelación queda en el registro de cambios (`address_by_date`, con su `passengerId`). El aviso a la empresa y al conductor va con el módulo de avisos.

Asistencia (23/12): `GET /passengers/:id/attendance` pide `from` y `to` (días AAAA-MM-DD, los dos incluidos; `to` no antes que `from`). Devuelve `trips`: cada viaje del período en el que iba el pasajero, por fecha y hora de inicio, con su recorrido, sentido, el estado del viaje (`tripStatus`) y el del pasajero en él (`status`: BOARDED, DROPPED_OFF, NO_SHOW, NOT_RIDING o PENDING); `absences`: sus ausencias no canceladas que tocan el período (una cancelada que ya había empezado sigue, hasta el día antes de cancelarla); y `totals`: `boarded` (subió o bajó), `noShow`, `notRiding` y `unmarked` (quedó sin marcar). Solo el administrador de la empresa; un pasajero de otra empresa, 404 (RN-08). Los viajes de más de `data_retention_days` días ya no están (RN-70).

Alta (D-47, 18/12): se manda el contacto de un responsable (familia nueva: crea la familia y su invitación) o `familyId` (un hermano). En un hermano, los responsables activos de la familia quedan vinculados sin otra invitación; si todavía ninguno aceptó, se crea una invitación con el contacto de la última sin aceptar ni cancelar, aunque haya vencido. Los autorizados no se suman solos. El documento se guarda sin puntos, guiones ni espacios; si ya lo tiene otro pasajero de la empresa, también uno dado de baja, responde 409 `DOCUMENT_TAKEN`. El autorizado no recibe documento, domicilios ni familia. Un pasajero dado de baja no se cambia (409 `PASSENGER_INACTIVE`): primero se reactiva. Al reactivarlo queda Listo para asignar si ya lo estaba y tiene documento y domicilio; si no, Esperando a la familia; no vuelve solo a sus recorridos. El responsable quita autorizados; a otro responsable, solo la empresa. El plan semanal usa domicilios ya aceptados de la familia; sin `destinationId` vale el destino del pasajero. «Igual todos los días» se manda como las mismas filas en cada día.

### 10. Familias y domicilios · `/families`, `/addresses`

**FamilyController** → FamilyService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/families/:id` | Familia con sus pasajeros, responsables y domicilios. | AE, RE | F-16 |
| POST | `/families/:id/confirm-details` | Último paso del asistente: confirma los datos. Pasa los pasajeros a "Listo para asignar" y avisa a la empresa. | RE, AE | F-16, N-18 |

La familia ve solo a sus pasajeros (RN-26). El pasajero pasa a "Listo para asignar" al confirmar, no antes; si falta el documento de alguno o un domicilio aceptado, 409 `DETAILS_INCOMPLETE` con lo que falta (D-47, 18/12).

**AddressController** → AddressService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/families/:id/addresses` | Domicilios de la familia. | AE, RE | E-05 |
| POST | `/families/:id/addresses` | Agrega un domicilio. | AE, RE | F-16, E-13 |
| PATCH | `/addresses/:id` | Cambia un domicilio. Si lo cambia la familia con un pasajero ya asignado, crea un cambio pendiente y no lo aplica. | AE, RE | E-14, RN-23 |
| DELETE | `/addresses/:id` | Lo desactiva, si ningún plan lo usa. | AE, RE | E-05 |
| GET | `/addresses/pending-changes` | Cambios esperando que la empresa los acepte. | AE | E-14 |
| POST | `/addresses/pending-changes/:id/accept` | Lo acepta y recalcula la parada desde el próximo viaje. | AE | E-14 |
| POST | `/addresses/pending-changes/:id/reject` | Lo rechaza y avisa a la familia. | AE | E-14 |

Aprobación (RN-23, D-47, 18/12): si la familia tiene un pasajero en un recorrido, el domicilio que agrega o la ubicación que cambia quedan pendientes hasta que la empresa los acepta; mientras tanto vale el anterior. El nombre corto cambia enseguida. Lo que carga la empresa se aplica directo y cierra el cambio que la familia tenía pendiente. Si la familia vuelve a cambiar el mismo domicilio, reemplaza el cambio pendiente. No se puede quitar un domicilio en uso (409 `ADDRESS_IN_USE`) ni el último de una familia con un pasajero Listo para asignar (409 `LAST_ADDRESS`).

### 11. Recorridos · `/routes`

**RouteController** → RouteService, StopService, RouteAssignmentService, DayPlanService.

El asistente (R-04) no tiene endpoints propios: crea un recorrido en borrador y lo va completando con los mismos endpoints que se usan para editar.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/routes` | Lista con filtros (estado, destino, conductor, día). | AE, CO | R-17 |
| POST | `/routes` | Crea un borrador. Con `roundTrip: true` crea los dos sentidos enlazados. | AE | R-04, R-05 |
| GET | `/routes/:id` | Recorrido completo: destinos, paradas con sus pasajeros, días, horario, vehículo y conductor. | AE, CO | R-03 |
| PATCH | `/routes/:id` | Cambia nombre, días, horario, vehículo, conductor y paso del asistente. | AE | R-06, R-07 |
| PUT | `/routes/:id/destinations` | Reemplaza la lista ordenada de destinos, con sus horarios. | AE | R-12 |
| GET | `/routes/:id/passengers` | Pasajeros asignados, con fechas desde y hasta. | AE | R-08 |
| POST | `/routes/:id/passengers` | Asigna pasajeros (solo "Listos para asignar"). Crea o reutiliza su parada con menos desvío. | AE | R-02, R-08, RN-22, RN-31 |
| PATCH | `/routes/:id/passengers/:passengerId` | Cambia sus fechas desde y hasta. | AE | R-08 |
| DELETE | `/routes/:id/passengers/:passengerId` | Lo saca del recorrido. Borra la parada si queda vacía y nunca se usó. | AE | RN-32 |
| PUT | `/routes/:id/stops/order` | Guarda el orden nuevo y recalcula las horas. | AE | R-01 |
| POST | `/routes/:id/stops` | Crea una parada a mano. | AE | R-16 |
| PATCH | `/routes/:id/stops/:stopId` | Cambia nombre, ubicación u hora estimada. | AE | R-06, R-16 |
| DELETE | `/routes/:id/stops/:stopId` | Borra una parada vacía. | AE | RN-32 |
| GET | `/routes/:id/day?date=` | Cómo queda el recorrido ese día: paradas y destinos del plan, ausencias y ocupación por tramo. | AE, CO | R-15, R-10 |
| POST | `/routes/:id/confirm` | Pasa un borrador a activo, después de revisar. | AE | R-04 |
| POST | `/routes/:id/activate` | Vuelve a activar. | AE | R-17 |
| POST | `/routes/:id/deactivate` | Lo desactiva. | AE | R-17 |
| DELETE | `/routes/:id` | Borra un borrador o un recorrido sin viajes. Con viajes, 409. | AE | RN-32 |

Borrador (D-48, 18/12): `POST /routes` crea el borrador con nombre opcional; arranca de lunes a viernes, a las 7:00 la ida y a las 12:00 la vuelta. Con `roundTrip`, mientras los dos sentidos son borrador, lo que se cambia en la ida (destinos, días, vehículo, conductor, pasajeros y orden) se copia en la vuelta, que queda en orden inverso y solo con quienes viajan en ella. Lo que se cambia en la vuelta no toca la ida. Confirmar o borrar la ida en borrador vale para los dos; después cada uno se edita por separado. Para confirmar hacen falta destinos, pasajeros, vehículo y conductor; si falta algo, 409 `ROUTE_INCOMPLETE` con lo que falta.

Paradas (RN-31, D-48, 18/12): en la ida van primero las casas y al final los destinos; en la vuelta, al revés. Un pasajero viaja en el recorrido los días en que su plan va a uno de sus destinos; sin plan para un día, valen su primer domicilio aceptado y su destino. Tiene una parada por cada domicilio que usa en esos días. Las paradas se acomodan solas al cambiar el plan, el destino, los días o un domicilio, al aceptar un cambio (E-14) y al dar de baja al pasajero. El lugar con menos desvío se elige con la distancia en línea recta. Una parada que la empresa mueve o crea a mano queda fija. Si no se puede asignar a alguno, 409 `PASSENGER_NOT_ASSIGNABLE` con el motivo de cada uno y no se asigna ninguno.

Horas (R-01, R-06, D-48, 18/12): la hora de cada parada y destino sale del tiempo por las calles, en el orden del recorrido; si el servicio de mapas falla o no está configurado, se estima en línea recta a 20 km/h. Al cambiar el orden o una parada se recalculan todas, también las ajustadas a mano. El proveedor se elige por configuración: Google Routes u OSRM. Sin proveedor (solo línea recta) la API arranca en desarrollo y en pruebas, pero no en producción. Cuál de los dos se usa está pendiente y hay que decidirlo antes de salir con clientes. También queda pendiente, para resolverlo junto con el proveedor: si la empresa pone a mano una hora más tarde en una parada, correr las horas de las paradas y destinos que siguen, para que ninguna quede antes que la anterior (21/12).

Ocupación (R-10): `GET /routes/:id` trae la del día con más pasajeros; `GET /routes/:id/day` la de cada tramo de esa fecha, sin contar a los que tienen una ausencia. El conductor ve solo sus recorridos. Un recorrido con viajes o mensajes no se borra (409 `ROUTE_IN_USE`).

### 12. Viajes · `/trips`

**TripController** → TripService, MarkService, LocationService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/trips/today` | Recorridos de hoy del conductor, con "Iniciar" o "Seguir" y cuántos no viajan. | CO | V-01, V-11 |
| POST | `/trips` | Inicia un viaje (`routeId`, `clientId`). Copia paradas y pasajeros del día. 409 si ya hay uno en curso. | CO | V-02, V-03, RN-40, RN-41 |
| GET | `/trips/:id` | Viaje completo para el conductor: paradas, pasajeros y estados. | CO, AE | V-04 |
| POST | `/trips/:id/marks` | Lote de marcas (`tripPassengerId`, `status`, `clientId`, `capturedAt`, `correctsMarkId?`). Valida RN-47 y dispara los avisos. | CO | V-05, V-06, V-07, V-13 |
| POST | `/trips/:id/stops/:tripStopId/arrive` | "Llegué a [destino]": marca bajados a los de ese destino. | CO | V-08, RN-43 |
| POST | `/trips/:id/stops/:tripStopId/depart` | "Salí de [destino]": abre el seguimiento de esas familias. 409 si falta marcar a alguien. | CO | V-18, RN-47 |
| POST | `/trips/:id/locations` | Lote de puntos del GPS. Los atrasados se aceptan aunque el viaje esté terminado. | CO | V-12, V-13, RN-44 |
| GET | `/trips/:id/pending` | Lo que quedó sin marcar, para la confirmación de terminar. | CO | V-09 |
| POST | `/trips/:id/finish` | Termina el viaje. | CO, AE | V-09, RN-44 |
| POST | `/trips/:id/cancel` | Cancela, con motivo opcional, y avisa a las familias. | CO, AE | V-10 |
| GET | `/trips` | Historial con filtros (fechas, recorrido, destino, conductor). El conductor ve solo los suyos. | AE, CO | V-16, H-07 |
| GET | `/trips/export` | El historial filtrado, en Excel. | AE | H-07 |
| GET | `/trips/:id/locations` | Camino recorrido, kilómetros y duración. | AE | H-01 |
| GET | `/trips/in-progress` | Flota en vivo de la empresa. | AE | E-10 |

Excel del historial (H-07, 22/12): `GET /trips/export` recibe los mismos filtros que `GET /trips` (`from`, `to`, `routeId`, `destinationId`, `driverId`), sin páginas, y baja todo lo filtrado en un `.xlsx` (exceljs, `ExportService`): una hoja «Viajes» con una fila por viaje, del más nuevo al más viejo, con fecha, recorrido, sentido, estado, hora de salida y de fin en la zona de la empresa, conductor, vehículo y cuántos subieron, no estaban, no viajaban y quedaron sin marcar. El archivo se llama `viajes-<desde>-a-<hasta>.xlsx` (sin fechas, con el día en que se bajó). El mismo armado de planillas (`lib/spreadsheet.ts`) sirve después para C-05.

Inicio (21/12): `GET /trips/today` lista los recorridos activos del conductor que salen hoy en la zona horaria de la empresa, por hora de salida, con cuántos van, cuántos no viajan y, si hay uno en curso, su `tripId` («Seguir viaje»). Solo el conductor del recorrido inicia su viaje, aunque además sea administrador; si no, 404. Al iniciar se copian las paradas del día con su nombre, dirección y hora estimada, y los pasajeros dentro de sus fechas, cada uno con su parada y su destino; el que tiene una ausencia queda `NOT_RIDING`. Responde 409 `NOT_TODAY` si el recorrido no sale hoy, `ROUTE_NOT_ACTIVE` si no está activo, `ROUTE_INCOMPLETE` si no tiene vehículo y `TRIP_IN_PROGRESS` si ya hay uno en curso. El `clientId` lo arma el celular: el mismo pedido repetido devuelve el mismo viaje con 200; un `clientId` que ya usó otro viaje responde 409 `CLIENT_ID_TAKEN`. Los avisos del inicio (N-01) salen con el módulo de avisos.

Marcas (21/12): `POST /trips/:id/marks` aplica las marcas en el orden en que se hicieron (`capturedAt`), aunque lleguen mezcladas de la cola; una más vieja que la última de ese pasajero queda guardada pero no cambia su estado. Un `clientId` ya guardado no se guarda de nuevo. Las que no valen no frenan el lote: vuelven en `rejected` con su código (`WRONG_MARK`, `ALREADY_ARRIVED`, `ALREADY_DEPARTED`, `NOT_ON_BOARD`, `MARK_NOT_FOUND`, `PASSENGER_NOT_IN_TRIP`). Según RN-47: en la ida, Subió o No está hasta «Llegué a»; en la vuelta, Subió o No está hasta «Salí de» y después Bajó, solo para quien subió. Quien tenía una ausencia también se puede marcar en su parada, por ejemplo como Subió si aparece (RN-46; confirmado por Diego, 21/12). `correctsMarkId` es una marca ya guardada del mismo pasajero. «Llegué a» y «Salí de» aceptan `capturedAt` (la hora de la cola) y repetirlos no cambia nada; los dos son solo del conductor del viaje. Terminar y cancelar también se pueden repetir; pasar de terminado a cancelado, o al revés, responde 409 `TRIP_CLOSED`, igual que marcar en un viaje cerrado. Al terminar o cancelar, el recorrido queda libre para otro viaje.

GPS (21/12): `POST /trips/:id/locations` recibe de 1 a 500 puntos (`lat`, `lng`, `capturedAt` y, si los tiene, `accuracyM`, `speed` en km/h y `heading` en grados) y responde cuántos guardó. Solo los manda el conductor del viaje. Un punto con el mismo `capturedAt` que otro ya guardado no se guarda de nuevo, así la cola sin señal se puede reenviar entera (V-13). Un viaje terminado acepta los puntos tomados hasta que terminó; los de después no se guardan. Uno cancelado responde 409 `TRIP_CLOSED` (RN-44). `GET /trips/:id/locations` devuelve el camino en orden, los kilómetros (sumando la línea recta entre punto y punto, con un decimal) y la duración en minutos, desde que empezó hasta que terminó o hasta ahora si sigue (H-01).

Historial (21/12): `GET /trips` filtra por `from` y `to` (la fecha del viaje en la zona de la empresa, las dos incluidas), `routeId`, `destinationId` (los viajes que pasaron por ese destino) y `driverId`, de 50 en 50 (`page`, `pageSize`). Ordena del más nuevo al más viejo: por fecha y, en el mismo día, por hora de inicio. Cada viaje trae recorrido, sentido, estado, inicio y fin, conductor, vehículo y cuántos pasajeros subieron (también los que ya bajaron), no estaban, no viajaban o quedaron sin marcar. El conductor ve solo los que hizo él: para él, `driverId` no cambia nada (V-16).

Cierre solo (21/12): `closeStaleTripsJob` corre cada hora y cierra como `AUTO_CLOSED` los viajes que siguen en curso de una fecha anterior al día de hoy de su empresa, en su zona horaria (RN-45). La hora de cierre es la de la tarea. El recorrido queda libre para otro viaje, el viaje no acepta más marcas (409 `TRIP_CLOSED`) y, como uno terminado, acepta los puntos del GPS atrasados de la cola. Se puede correr dos veces: la segunda no encuentra nada.

Flota en vivo (21/12): `GET /trips/in-progress` devuelve los viajes en curso de la empresa, del más nuevo al más viejo, con lo mismo que el historial (recorrido, conductor, vehículo y cuántos pasajeros quedaron en cada estado) más `position`: el último punto del GPS por hora de toma, o `null` si todavía no llegó ninguno (E-10). Desde el 30/12 los cambios llegan en vivo por la sala `company:{id}` (ver «Tiempo real»): `trip:location` mueve el micro, y con `trip:started` o `trip:finished` la web vuelve a pedir la lista.

### 13. Seguimiento · `/tracking`

Vista de la familia. Solo devuelve lo que la familia puede ver: el micro, su parada, su destino, la línea de tiempo con las paradas ajenas agrupadas y cuánto falta. Fuera de la ventana de seguimiento no devuelve ubicación.

**TrackingController** → TrackingService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/tracking/passengers/:id` | Estado del día del pasajero y, si está en su ventana, el viaje: frase, ubicación del micro, cuánto falta, línea de tiempo, conductor y vehículo. | RE, AU | F-04 a F-10, RN-26, RN-50 |

Seguimiento (21/12): `GET /tracking/passengers/:id` es solo de la familia (responsable o autorizado) y de sus hijos; otro pasajero responde 404. Toma el viaje de hoy del pasajero (el que está en curso o, si no hay, el último) y devuelve: `phrase`, la frase grande (F-04); `inWindow`, si está en la ventana de seguimiento (RN-50: en la ida, mientras está por subir o arriba; en la vuelta, desde «Salí de» su destino hasta que baja; con hermanos en el mismo viaje, hasta el último); `position`, el último punto del GPS, solo dentro de la ventana; conductor con nombre y celular, y matrícula (F-09); y `timeline`: la salida, su parada y su destino con hora estimada y real, y las paradas de otros pasajeros agrupadas como `OTHER_STOPS` con cuántas son y cuántas ya pasó, sin nombres ni direcciones (F-08, RN-26). La «señal vieja» (F-10) la resuelve la app con `position.capturedAt`. Sin viaje hoy, `trip` es `null`. Cuándo es el próximo viaje va aparte.

Cuánto falta (21/12): dentro de la ventana y con posición, la vista trae `remaining` {meters, minutes, to} y la frase suma «llega en unos N minutos» mientras el micro va a buscar al chico (F-07). Se cuenta por las calles (`RouteDistances`, con línea recta si no hay proveedor), desde el micro hasta su parada (ida, antes de subir; y vuelta) o hasta su destino (ida, arriba), pasando por las paradas que siguen a la última que hizo el micro y todavía tienen algo que hacer: alguien que sube o baja, o un destino sin hacer. Para no pedirle al proveedor con cada punto del GPS, la cuenta de cada chico se reusa 30 segundos mientras esas paradas sean las mismas.

### 14. Avisos · `/notifications`

**NotificationController** → NotificationService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/notifications` | Bandeja, más nuevos primero. | Todos | F-12 |
| GET | `/notifications/unread-count` | Cantidad de no leídos. | Todos | F-12 |
| POST | `/notifications/:id/read` | Marca uno como leído. | Todos | F-12 |
| POST | `/notifications/read-all` | Marca todos como leídos. | Todos | F-12 |

Bandeja (29/12): los avisos son de la persona en la empresa activa; los de otra empresa no se ven y marcarlos responde 404. `GET /notifications` devuelve `{ data, nextBefore }`: de a `limit` (20 por defecto, de 1 a 50), del más nuevo al más viejo; con `before=<nextBefore>` sigue la página siguiente, y `nextBefore` es null cuando no hay más. `unread-count` devuelve `{ count }` sin contar los retirados por una corrección (N-16). Marcar uno ya leído no cambia cuándo se leyó.

Envío (29/12): `NotificationService.notify` deja un aviso por persona (sin repetir) en la bandeja, salvo a quien apagó ese tipo (RN-53), y `PushService` lo manda a cada celular suyo. Cada intento queda en `push_delivery` con lo que contestó el servicio (`ACCEPTED` o `FAILED` con el error); si dice que el celular ya no existe, el token se borra (N-14). Si el servicio no responde, cada intento queda `FAILED` y el aviso sigue en la bandeja. Un aviso que falla queda en el log y nunca hace fallar la acción que lo mandó. El servicio de push es el de Expo (D-52, 30/12), que llega a Android y a iOS con el token que da la app: se manda de a 100 mensajes; si Expo dice que el celular ya no está registrado (`DeviceNotRegistered`), el token se borra, y en `push_delivery` queda el código de error de Expo, no su texto. Un pedido a Expo que falla deja sus envíos `FAILED` («El servicio de push no respondió.») y los demás siguen. Con `PUSH_PROVIDER=none` no se manda push y los avisos quedan solo en la bandeja. El access token de Expo es opcional (`EXPO_ACCESS_TOKEN`, solo si en Expo se prende la seguridad extra del push). Los recibos de Expo (que pueden avisar más tarde que un celular ya no está) todavía no se consultan.

Avisos del viaje (29/12): los manda `TripNotices` después de la transacción de cada acción, uno por pasajero, a sus responsables y autorizados activos. El título es la frase de pantalla; el cuerpo, el nombre del recorrido; `data` lleva `tripId` y `passengerId`. Iniciar la ida avisa «Salió el micro» a las familias de los que viajan, no a los que no viajan (N-01); en la vuelta no se avisa al iniciar. Cada marca avisa con el último estado del pasajero en el lote: «Ana subió» (N-03), «Ana no estaba en la parada» (N-04) o «Ana bajó en [domicilio]» (N-05). La misma marca repetida, o una más vieja que llega tarde de la cola, no avisa (V-07). Una marca que corrige otra de la que la familia ya tuvo aviso retira ese aviso (y la corrección anterior) con `withdrawn_at` y avisa «Corrección: Ana no estaba en la parada» o «Corrección: Ana sí subió» (N-16). «Llegué a» avisa «Ana llegó a [destino]» solo a los que bajaron ahí (N-06); «Salí de», «Salió de [destino] con Ana» a los que subieron ahí (N-15). Repetir «Llegué a» o «Salí de» no vuelve a avisar.

«Está llegando» (N-02, RN-51, 29/12): con cada lote de posiciones de un viaje en curso, se mira la última posición contra la casa de cada pasajero que espera el micro: en la ida, los que están por subir; en la vuelta, los que van arriba desde «Salí de» su destino. Los minutos se estiman en línea recta a la velocidad del GPS, sin pedirle nada al proveedor de calles. A cada responsable o autorizado le llega una vez por pasajero y viaje, cuando la estimación llega a sus minutos (`arrivingNoticeMinutes`, 5 por defecto): «Está llegando, en unos 8 minutos» (o «en un minuto o menos»), con el nombre del pasajero y el recorrido en el cuerpo. Si no se puede estimar (sin velocidad, o a menos de 5 km/h), sale «Está llegando» cuando el micro está a menos de `arriving_fallback_meters` (200 m). Si algo falla, las posiciones igual se guardan.

«Viaje demorado» (N-07, RN-52, D-53, 30/12): `delayedTripsJob` mira cada minuto los recorridos activos de las empresas en prueba o activas que se hacen hoy (en la zona de la empresa). Si el viaje de hoy no empezó `delayed_trip_minutes` minutos después de la hora de salida (parámetro, 15 por defecto), manda «El viaje de [recorrido] viene demorado» («Todavía no salió. Tenía que salir a las 07:00.») a las familias (responsables y autorizados) de los chicos que viajan ese día, sin los que no viajan, y a los administradores de la empresa. Sale una vez por recorrido y día (el aviso lleva `routeId` y `date` en `data`), y solo durante la hora siguiente: si el servidor arranca más tarde, ya no se manda. Si nadie viaja ese día, no se avisa. Decidido con Diego (D-53): todavía no hay forma de marcar un día sin servicio (un feriado); hasta que exista, un recorrido que no sale ese día también avisa.

### 15. Mensajes · `/messages`, `/quick-messages`

**MessageController** → MessageService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/messages` | Mis mensajes, mandados y recibidos. | Todos | N-10 |
| POST | `/messages` | Manda un mensaje con alcance: todas, recorrido, destino, familia o a la empresa (desde la familia). Valida RN-55. | AE, CO, RE | N-10, N-11, N-17, F-18, V-19 |
| GET | `/messages/:id` | Un mensaje con sus respuestas y, para el autor, quiénes lo leyeron. | Todos | N-13, N-19 |
| POST | `/messages/:id/reply` | Responde. La respuesta la ve solo el autor. | RE, AE | N-13, RN-54 |
| POST | `/messages/:id/read` | Marca como leído. | Todos | N-19 |

No hay endpoint para borrar mensajes (N-20).

Mensajes (29/12):

- **Alcance** (`scope`, RN-55): `ALL` (todas las familias), `ROUTE` con `routeId`, `DESTINATION` con `destinationId` y `FAMILY` con `passengerId` son de la empresa; el conductor manda solo `ROUTE`, a sus recorridos (uno ajeno responde 404). `COMPANY` con `passengerId` es de un responsable, sobre un hijo suyo (F-18), y les llega a los administradores activos. Otro alcance responde 403.
- **A quién le llega:** a los responsables y autorizados activos de los pasajeros activos, salvo `FAMILY`, que es solo para los responsables (N-11). En un recorrido, los que tienen una asignación vigente hoy; en un destino, los que van ahí según su ficha o algún día de su plan semanal (N-17). Quien lo manda no lo recibe. Si no le llega a nadie, 409 `NO_RECIPIENTS`.
- **Aviso** (tipo `MESSAGE`): «Mensaje de Nombre Apellido», o «Respuesta de…», con el texto (cortado a 500 letras) y `data.messageId`. El texto lleva de 1 a 1000 letras.
- **Respuestas** (N-13, RN-54): contesta quien recibió el mensaje, y la respuesta le llega solo a quien lo escribió, con el mismo alcance y `replyToId`. Quien la recibe la puede contestar a su vez. En `GET /messages/:id`, quien lo mandó ve todas las respuestas y `recipients` con `readAt` (N-19); quien lo recibió ve solo las suyas y `recipients` nulo.
- **Lista:** los mandados y recibidos, del más nuevo al más viejo, con `before` y `limit` (1 a 50, 20 por defecto), como la bandeja. Cada uno trae `sent`, `readAt` (si lo recibí) y `recipientCount` y `readCount` (si lo mandé).

**QuickMessageController** → MessageService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/quick-messages` | Frases generales y de la empresa. | AE, CO | N-12 |
| POST | `/quick-messages` | Agrega una frase de la empresa. | AE | N-12 |
| PATCH | `/quick-messages/:id` | La cambia o la ordena. | AE | N-12 |
| DELETE | `/quick-messages/:id` | La desactiva. | AE | N-12 |

Mensajes rápidos (N-12, 29/12): las frases generales (`company_id` nulo) las deja una migración y ninguna empresa las cambia. `GET` trae primero las generales y después las de la empresa, cada grupo por `sortOrder` (a igual lugar, la más vieja primero), con `general` para saber cuáles son. Una frase nueva va al final de las de la empresa. `PATCH` cambia `text` (1 a 200 letras) o `sortOrder` (1 a 999). Una general o de otra empresa responde 404. Desactivar no la borra (RN-71). Cada alta, cambio y baja queda en `change_log` (`quick_message`).

### 16. Mensualidades · `/fees`

Todo el módulo responde 404 si la empresa lo tiene apagado (C-01), salvo la configuración.

**FeeController** → FeeService, FeeReminderService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/fees/settings` | Configuración del módulo. | AE | C-01 |
| PUT | `/fees/settings` | Prende o apaga, día por defecto, recordatorios, texto y permiso del conductor. | AE | C-01, C-06, C-07, C-12 |
| GET | `/fees/families` | Listado con estado calculado (al día, por vencer, vencida) y "debe desde", filtros y resumen del mes. | AE, CO* | C-03, C-05, C-11 |
| GET | `/fees/families/export` | El listado filtrado, en Excel. | AE | C-05 |
| GET | `/fees/families/:familyId` | Estado, vencimiento e historial de una familia. El responsable ve solo la suya. | AE, CO*, RE | C-09, C-10 |
| PATCH | `/fees/families/:familyId` | Día de vencimiento propio de la familia. | AE | C-02 |
| POST | `/fees/families/:familyId/payments` | Registra un mes pagado. Corta los recordatorios y avisa a la familia. | AE, CO* | C-04, C-08 |
| DELETE | `/fees/payments/:paymentId` | Deshace un pago. | AE, CO* | C-04 |

\* Según el permiso que la empresa le dio al conductor (C-12).

Configuración (23/12): `GET /fees/settings` devuelve `enabled`, `dueDay`, `reminderDaysBefore`, `remindOnDueDay`, `repeatEveryDays`, `reminderTime` (HH:MM, en la zona de la empresa), `reminderText` y `driverPermission` (NONE, VIEW o VIEW_AND_RECORD). Una empresa que nunca lo configuró recibe el módulo apagado y los valores de base: vence el día 10, avisa 3 días antes y el día del vencimiento, repite cada 3 días a las 09:00 y el conductor no ve nada. `PUT /fees/settings` recibe todos los campos: `dueDay` del 1 al 28 (así existe en todos los meses), `reminderDaysBefore` de 0 a 15 (0: ninguno antes), `repeatEveryDays` de 0 a 30 (0: no se repite) y `reminderText` de hasta 500 letras. Prende o apaga el módulo (`company.fees_enabled`) y guarda `fee_settings`; apagarlo no borra nada. Cada cambio deja una fila en `change_log` (`fee_settings`, con el antes y el después); guardar lo mismo no deja ninguna. Solo el administrador de la empresa. La primera vez que se prende queda guardado el día (`fee_settings.enabled_on`): lo anterior no se debe (D-51).

Cuota de una familia (29/12, D-51): `GET /fees/families/:familyId` devuelve `family`, `passengers` (sus chicos activos; el responsable ve solo los suyos), `dueDay` (el que vale), `customDueDay` (el propio, o null), `status` (UP_TO_DATE, DUE_SOON u OVERDUE), `owedSince` (el mes más viejo vencido sin pagar, o null), `next` (`month` y `dueDate`: el mes que marca «Registrar pago») y `payments`, del más nuevo al más viejo, con `month`, `paidOn`, `note`, `recordedBy`, `createdAt` y `undoneAt`. Se paga por mes adelantado: la cuota de un mes vence su día de vencimiento de ese mes; está por vencer desde `reminderDaysBefore` días antes hasta ese día, y vencida desde el siguiente. Se debe desde el mes del primer chico activo, o desde el primer vencimiento a partir de `enabled_on` si es más tarde. Sin chicos activos, `status`, `owedSince` y `next` son null. `PATCH` recibe `dueDay` (1 a 28, o null para volver al de la empresa) y deja una fila en `change_log` (`family`). `POST …/payments` recibe `note` opcional (hasta 255 letras) y marca `next.month` con la fecha de hoy en la zona de la empresa; sin chicos activos, 409 `FEE_NOT_STARTED`. Responde 201 con la cuota. `DELETE /fees/payments/:paymentId` lo deshace (`undone_at`) y responde la cuota; repetirlo no cambia nada. Cada pago y cada deshacer deja su fila en `change_log` (`fee_payment`, CREATE y DEACTIVATE). El conductor llega solo a las familias con un chico en sus recorridos: con `driverPermission` NONE, 403; con VIEW, solo ve; con VIEW_AND_RECORD, además registra y deshace los pagos que registró él (403 para los de otro). Una familia de otra empresa, o que no es del responsable, 404.

Recordatorios (C-06, C-07, C-08, RN-63, D-54, 30/12): `feeRemindersJob` corre cada 15 minutos y, en cada empresa en prueba o activa con el módulo prendido, desde la hora `reminderTime` (en su zona) hasta la medianoche, mira cada familia con chicos activos. Le toca recordatorio el día `reminderDaysBefore` días antes del vencimiento (0: ninguno antes; entre ese día y el vencimiento no se repite), el día del vencimiento si `remindOnDueDay`, y mientras siga vencida, cada `repeatEveryDays` días desde el vencimiento más viejo que debe (0: no se repite). Si ya pagó por adelantado el mes que vence, no le llega el de «vence». Le llega uno solo por día aunque deba varios meses: no se manda si ese responsable ya tiene un aviso de cuota (`FEE`) desde la medianoche. Si el servidor estuvo apagado a la hora elegida, los de ese día salen apenas vuelve; los de un día que ya pasó, no. El texto es el que redacta la empresa (`reminderText`), y el título dice «Cuota del micro · vence el 10/01» o «Cuota del micro · vencida desde el 10/12». Les llega solo a los responsables, nunca a los autorizados (RN-63), y respeta a quien apagó ese tipo (RN-53). Al registrar un pago de una familia vencida que la deja sin deber nada, sus responsables reciben «Quedaste al día con la cuota» («La empresa registró tu pago. ¡Gracias!») y los recordatorios se cortan solos (C-08); si debía dos meses y paga uno, no sale. Si se deshace el pago, los recordatorios vuelven solos.

Listado (29/12): `GET /fees/families` devuelve `month` (el de hoy en la zona de la empresa), `summary` (`upToDate`, `dueSoon` y `overdue`: cuántas familias hay en cada estado, C-11) y `families`: las que tienen algún chico activo, por nombre, cada una como en `GET /fees/families/:familyId` pero sin `payments`. Filtra por `status` y por `routeId` (las familias con un chico en ese recorrido). El resumen cuenta con el filtro de recorrido y sin el de estado, así cada número dice cuántas muestra al tocarlo. El conductor, con `driverPermission` VIEW o VIEW_AND_RECORD, ve solo las familias con un chico en sus recorridos; con NONE, 403. `GET /fees/families/export` baja la misma lista, con los mismos filtros, en Excel (`cuotas-AAAA-MM-DD.xlsx`): familia, chicos, estado, debe desde, próximo vencimiento y día de vencimiento. Solo el administrador.

### 17. Membresía · `/membership`

Lo que ve la empresa de su membresía con el sistema.

**MembershipController** → MembershipService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/membership/plan` | "Tu plan": pasajeros activos, franja, monto, días de prueba, vencimiento y estado. | AE | P-17, P-14 |
| GET | `/membership/months` | Historial: cada mes pagado o no, con pasajeros, franja y monto. | AE | P-07 |

«Tu plan» (P-17, RN-10, 30/12): `GET /membership/plan` trae el estado de la empresa, los pasajeros activos de hoy, la franja y el monto del período en curso (en la prueba, la franja que le tocaría hoy; si no llega a ninguna, la más baja), `trialEndsOn` y `trialDaysLeft` (solo en la prueba), `nextDueOn` (el vencimiento del mes más viejo sin pagar o, si está al día, el del período siguiente; en la prueba, el primero; de vuelta de una suspensión, sin mes en curso, el próximo vencimiento desde hoy, D-57), `overdue` (un mes sin pagar con el vencimiento ya pasado) y `currentMonth`. Al activar un pasajero (confirmar los datos de la familia o reactivarlo) se cuentan los activos en la misma transacción: si pasan los del período en curso, se le suben; si además pasan el tope de su franja, toma la franja que los cubre y su monto, queda la fila en el registro de cambios (autor «Sistema») y los administradores reciben el aviso `MEMBERSHIP` «Subiste de franja» con el monto nuevo. Un período ya pagado no se toca (D-57): si pasa el tope de su franja, la franja nueva se cobra desde el mes siguiente, que arranca con los activos de ese día, y el aviso lo dice («Este mes ya está pagado; desde el próximo pagás…»). Sale un aviso por período y franja. El aviso fijo de membresía vencida (P-16) se muestra desde que `nextDueOn` llega (hoy o antes); `overdue` es recién desde el día siguiente, como en el listado (P-03). **Servicio:** `MembershipService`.

Cierre del mes y vencimientos (P-06, P-15, P-16, RN-10, RN-13, RN-14, D-57, 30/12). Los corren `monthlyCloseJob` y `membershipDueJob` (ver «Tareas programadas»):

- **Cierre (P-06):** el período que terminó y no se pagó pasa a `UNPAID`. A una empresa activa se le abre el siguiente en su día de vencimiento, en su zona horaria, con la franja de sus pasajeros activos ese día (los dados de baja ya no cuentan, RN-14; si no llega a ninguna, la más baja vigente). Si no hay ninguna franja vigente, no lo abre, queda en el log y lo intenta en la corrida siguiente.
- **Suspendida o de baja no suma meses (D-57):** mientras está suspendida (a mano o por falta de pago) o de baja no se le abren períodos. Cuando vuelve a activa (al pagar lo que debe o a mano), el mes siguiente arranca en su próximo vencimiento desde ese día; no paga los meses que estuvo suspendida. El día en que volvió sale del registro de cambios.
- **Recordatorios (P-15):** a los administradores de la empresa, aviso `MEMBERSHIP`, desde las 09:00 de su zona y uno por vencimiento: 3 días antes («Tu membresía vence el DD/MM»), el día del vencimiento si no está pagado («Hoy vence tu membresía», con el monto y el día en que se suspende) y el último día de gracia («Mañana se suspende tu empresa»; con 0 o 1 días de gracia no sale). Los 3 días y las 09:00 son como el recordatorio de cuota (D-57).
- **Suspensión (P-16, RN-13):** pasados `membership_grace_days` días (5 por defecto) desde el vencimiento sin pagar más viejo, la empresa activa queda `SUSPENDED` con `suspension_reason = NONPAYMENT`. Queda en el registro de cambios con el autor «Sistema», se corta el tiempo real de su gente y los administradores reciben «Tu empresa quedó suspendida». Al registrar el pago se reactiva (P-18). Una suspendida a mano, de baja o en prueba no recibe recordatorios ni se suspende.

Historial (P-07, 30/12): `GET /membership/months` trae los meses de la empresa activa con lo mismo que `GET /admin/memberships`.

### 18. Registro de cambios · `/change-log`

**ChangeLogController** → ChangeLogService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/change-log` | Bajas y cambios de la empresa, con filtro por entidad, pasajero y fechas. Lo que hace el sistema solo figura con el autor «Sistema». Cada fila trae el nombre de su pasajero (`passengerName`), de su familia en el vencimiento y los pagos de la cuota (`familyName`) y del miembro del equipo en sus altas, cambios y bajas (`memberName`), aunque estén dados de baja. | AE | E-09 |

### 19. Administración del sistema · `/admin`

Solo para el administrador del sistema. Para ver o cambiar los datos de una empresa (sus familias, recorridos y demás), entra a esa empresa (P-12) y usa los mismos endpoints de los módulos 4 a 18. Así P-10 y P-11 no necesitan endpoints propios ni hay listados duplicados.

**AdminCompanyController** → CompanyService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/admin/companies` | Todas las empresas, con estado, membresía, pasajeros y conductores. | AS | P-03 |
| GET | `/admin/companies/:id` | Una empresa. | AS | P-03 |
| PATCH | `/admin/companies/:id/status` | Cambia el estado (activa, suspendida, de baja). | AS | P-02 |
| POST | `/admin/companies/:id/enter` | Devuelve un token con esa empresa activa, marcado como del administrador. | AS | P-12, P-10, P-11 |
| GET | `/admin/trips-in-progress` | Todos los viajes en curso de todas las empresas. | AS | P-13 |

Viajes en curso (P-13, 30/12): `GET /admin/trips-in-progress` trae los viajes en curso de todas las empresas, ordenados por nombre de empresa y, dentro de cada una, del más nuevo al más viejo, con lo mismo que `GET /trips/in-progress` (progreso y última posición, o null) más `company` (`id` y `name`). `companyId` filtra por una empresa. Incluye los de una empresa suspendida que el conductor todavía está terminando. **Servicio:** `TripService`.

Estado (P-02, RN-05, D-56, 30/12): `PATCH /admin/companies/:id/status` recibe `{ status }`: `SUSPENDED`, `INACTIVE` (de baja) o `ACTIVE`, que reactiva una suspendida o de baja y la deja en prueba si su prueba todavía no terminó en su día. La prueba no se elige. Tiene efecto inmediato: con el mismo token, nadie entra (404 `COMPANY_UNAVAILABLE`) y se corta el tiempo real de quienes trabajan en ella o son familia de sus pasajeros. Quien tiene otra empresa activa sigue entrando a esa. Suspender guarda `suspended_at` y `suspension_reason` `MANUAL` (también si estaba suspendida por falta de pago: desde ahí ya no se reactiva sola al pagar). El conductor con un viaje en curso de esa empresa lo puede ver, marcar, avisar «Llegué a» y «Salí de», mandar su ubicación, terminarlo o cancelarlo, también renovando el token, pero no iniciar otro ni nada más. Cada cambio queda en el registro de cambios con el estado y el motivo de antes y de después; repetir el mismo estado no deja fila. La empresa vuelve con `suspensionReason` en su ficha.

Listado de empresas (P-03, 30/12): cada empresa con sus datos, `activePassengers` (los que cuentan para la franja, RN-10), `drivers` (conductores activos con la cuenta activa) y `membership`: `OVERDUE` si tiene un período sin pagar cuyo vencimiento ya pasó en su zona horaria (el día del vencimiento todavía está a tiempo), con `overdueSince`, el vencimiento más viejo sin pagar; si no, `UP_TO_DATE`. Ordenadas por nombre, sin páginas. Filtros: `status` y `membership`. `GET /admin/companies/:id` trae lo mismo de una.

**AdminMembershipController** → MembershipService, PriceTierService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/admin/price-tiers` | Franjas vigentes e históricas. | AS | P-05 |
| POST | `/admin/price-tiers` | Crea una franja. 409 si se superpone. | AS | P-05, RN-11 |
| POST | `/admin/price-tiers/:id/close` | Cierra la vigencia de una franja. | AS | RN-11 |
| GET | `/admin/memberships?month=&status=` | Meses de membresía de todas las empresas. | AS | P-07 |
| POST | `/admin/memberships/:id/payments` | Registra el pago de un mes (manual). Reactiva la empresa si estaba suspendida. | AS | P-18, P-16 |

Meses y pagos (P-07, P-18, P-16, RN-12, D-56, 30/12): `GET /admin/memberships` trae los meses (períodos) de todas las empresas, del más nuevo al más viejo y, el mismo día, por nombre; `month` (AAAA-MM) filtra por el mes en que empieza y `status` por `IN_PROGRESS` (en curso, todavía sin pagar), `UNPAID` (terminó sin pagar) o `PAID`. Cada uno trae la empresa, sus fechas (`startsOn`, `endsOn`, `dueOn`), los pasajeros, la franja, el monto y el pago (`method`, `paidOn`, `reference` y quién lo registró), o null. No hay saldo. `POST /admin/memberships/:id/payments` recibe `paidOn` (hoy en la zona de la empresa si no viene; un día que no llegó responde 400) y `reference` (hasta 120 letras): marca el mes pagado, guarda el pago `MANUAL` y deja la fila en el registro de cambios. Un mes ya pagado responde 409 `MEMBERSHIP_ALREADY_PAID`, también con dos pedidos a la vez. Si la empresa estaba suspendida por falta de pago y ya no debe ningún mes vencido (sin pagar, con vencimiento hoy o antes), se reactiva en el momento, con su fila en el registro de cambios; suspendida a mano, sigue suspendida. **Servicio:** `MembershipService`.

Franjas (P-05, RN-11, 30/12): una franja va de `minPassengers` a `maxPassengers` (null: sin tope), con `priceUsd` (hasta dos decimales, se devuelve como texto, «120.00») y `validFrom`. Se crea sin fin; no se puede cruzar con otra que cubra alguna de esas cantidades desde ese día (409 `PRICE_TIER_OVERLAP`). Para cambiar un precio se cierra la actual con `validTo` (el último día en que vale, no antes de `validFrom`; una cerrada responde 409 `PRICE_TIER_CLOSED`) y se crea otra desde el día siguiente. No se cambian ni se borran. La lista trae todas, por cantidad de pasajeros y, en cada una, la más nueva primero. **Servicio:** `PriceTierService`.

**AdminSystemController** → ParameterService, TermsService, PushService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/admin/parameters` | Parámetros con valor actual y por defecto. | AS | P-09 |
| PUT | `/admin/parameters/:key` | Cambia un parámetro. | AS | P-09 |
| GET | `/admin/terms` | Versiones publicadas. | AS | P-19 |
| POST | `/admin/terms` | Publica una versión nueva. | AS | P-19 |
| GET | `/admin/terms/:id/acceptances` | Quién aceptó esa versión y cuándo. | AS | P-19 |
| GET | `/admin/push-deliveries?status=FAILED` | Envíos de push fallidos. | AS | N-14 |

Envíos de push (N-14, 30/12): `GET /admin/push-deliveries` trae los envíos de todas las empresas, del más nuevo al más viejo, con `status` (`SENT`, `ACCEPTED` o `FAILED`), `error` (lo que contestó el servicio; vacío si salió bien), `createdAt`, `platform`, la empresa, la persona y el aviso (`id`, `type`, `title`). Nunca trae el token del celular. `status=FAILED` deja solo los fallidos; `page` y `pageSize` (hasta 100, 50 por defecto) paginan y `total` cuenta todos los del filtro. Un envío a un token que el servicio marcó inválido se borra con el celular (en cascada): los fallidos que quedan son los que hay que revisar. **Servicio:** `PushService`.

Parámetros (P-09, D-56, 30/12): solo existen los de la tabla del doc 5 (una clave que no está ahí responde 404), todos números enteros con su unidad (`seconds`, `minutes`, `meters` o `days`) y su rango: intervalo del GPS de 1 a 60 segundos, minutos de «llegando» de 1 a 30, distancia de «llegando» de 50 a 2000 m, «viaje demorado» de 1 a 59 minutos, radio de «Llegué a» de 10 a 500 m, retención de 1 a 365 días, prueba de 0 a 365 días, días hasta suspender de 0 a 60, vigencia de una invitación de 1 a 60 días y espera de una marca de 0 a 30 segundos. `GET /admin/parameters` los trae en ese orden con `value`, `defaultValue`, `min`, `max` y quién lo cambió por última vez (`updatedBy` y `updatedAt`, null si nunca se cambió); si no está cargado o lo guardado no es un número, `value` es el de por defecto. `PUT /admin/parameters/:key` recibe `{ value }`: fuera del rango responde 400 `VALIDATION_ERROR` («Tiene que ser un número entero entre 0 y 60.») y no cambia nada. Cada cambio queda en el registro de cambios (`parameter`, sin empresa, con la clave y el valor en `before` y `after`) y vale enseguida en ese servidor; en otro, en menos de un minuto. **Servicio:** `ParameterService`.

Versiones (P-19, D-55, 30/12): `POST /admin/terms` publica `{ type, version, url }` y queda en el registro de cambios (`terms_version`, sin empresa). `GET /admin/terms` las lista de la más nueva a la más vieja, con quién la publicó y cuántos la aceptaron; `GET /admin/terms/:id/acceptances`, quién la aceptó y cuándo, del más nuevo al más viejo. **Servicio:** `TermsService`.

### 20. Lugares · `/places`

**PlaceController** → PlaceService.

| Método | Ruta | Qué hace | Quién | Ref. |
|---|---|---|---|---|
| GET | `/places?search=&lat=&lng=` | Lugares por nombre o dirección para elegir en el mapa. | AE, RE | R-14, F-16, D-17 |

Busca en un proveedor de mapas, en el país de la empresa y, con `lat` y `lng`, cerca de ese punto. Sirve para elegir un destino o un domicilio (18/12). Devuelve hasta 6 lugares `{ name, addressLine, lat, lng }`, sin repetir lugares a menos de 100 m; buscar no guarda nada. El proveedor se elige por configuración (`PLACES_PROVIDER`): Google Places si hay clave, si no OpenStreetMap (Nominatim y Photon, gratis). Si el proveedor falla, la lista sale vacía.

### Salud

| Método | Ruta | Qué hace | Quién |
|---|---|---|---|
| GET | `/health` | Responde si la API y la base están bien. Para el monitoreo (RNF-16). | Público |

## Tiempo real (Socket.IO)

Una sola conexión por usuario, autenticada con el token de acceso. El servidor la suma solo a las salas que le corresponden; el cliente no elige salas.

| Sala | Quién entra | Eventos que recibe |
|---|---|---|
| `user:{id}` | Cada usuario | `notification:new`, `notification:withdrawn`, `message:new` |
| `company:{id}` | AE | `trip:started`, `trip:finished`, `trip:location` (flota en vivo, E-10) |
| `trip:{id}:driver` | El conductor del viaje | `passenger:absence` (cambios de último momento, V-11), `passenger:day-address` |

Corrección (30/12): no hay sala `tracking:{tripId}:{passengerId}`. Lo de la familia va a su sala `user:{id}`, y el servidor decide con cada punto del GPS quién está en su ventana (RN-50). Así la ventana se abre y se cierra sola, sin que la app entre ni salga de salas, y fuera de ella no le llega nada.

| Sala | Quién entra | Eventos que recibe |
|---|---|---|
| `user:{id}` | Cada familiar | `tracking:location` (solo dentro de su ventana) y `tracking:status`, solo de sus hijos (RN-26, RN-50) |

Tiempo real (30/12):

- **Conexión:** Socket.IO en `/api/v1/socket`, con `auth: { token }` (el token de acceso). Sin token, o con uno vencido o de una sesión cerrada, no conecta: `connect_error` trae `data: { code, message }` con los mismos códigos que la API (`UNAUTHENTICATED`, `TOKEN_EXPIRED`, `SESSION_INVALID`).
- **Salas:** la del usuario siempre; la de la empresa activa del token, si puede ver la flota (`trip.fleet`, el administrador o el administrador del sistema que entró). Al cambiar de empresa, la app se vuelve a conectar.
- **Cortes:** cuando vence el token, el servidor corta y la app se reconecta con el nuevo. También corta todos los sockets del usuario cuando cambian sus roles (`PATCH /members/:id`) o se cierra una sesión: `logout`, `logout-all`, cambiar o restablecer la contraseña, borrar la cuenta y un token de renovación robado.
- **Eventos:**
  - `trip:started` y `trip:finished` llevan `{ tripId, status }`: la flota vuelve a pedir `GET /trips/in-progress`.
  - `trip:location` lleva el último punto del viaje (`tripId`, `lat`, `lng`, `speed`, `heading`, `capturedAt`). Los puntos atrasados de la cola no mueven el micro para atrás, y los de un viaje cerrado no salen.
  - `tracking:location` lleva lo mismo más `passengerIds`, los hijos de esa persona en el viaje. Le llega mientras alguno siga en su ventana.
  - `tracking:status` lleva `{ tripId, passengerIds }` cuando el viaje empieza, cuando hay una marca, «Llegué a» o «Salí de» que cambia algo, y cuando se cierra. La app vuelve a pedir `GET /tracking/passengers/:id`; no se calcula la vista para cada familia en cada marca porque «cuánto falta» usa el servicio de mapas.
  - `notification:new` lleva el aviso nuevo de esa persona, igual que en `GET /notifications`: la app lo suma arriba de la bandeja y al contador sin volver a pedirla. Sale de cada aviso guardado, también de los que no van por push (F-12).
  - `notification:withdrawn` lleva `{ ids }`: los avisos de esa persona que salieron de la bandeja, por ejemplo cuando el conductor corrige una marca (N-16).
  - Los esquemas están en `shared/src/realtime.ts`.
- **Si falla el envío,** la acción del conductor sigue igual y el error queda en el log.
- **Decisión técnica (30/12): un solo servidor por ahora.** Las salas viven en la memoria del servidor (el adapter de Socket.IO en memoria). Para correr más de uno hace falta el adapter de Redis, que se suma en `realtime/socket-server.ts` sin tocar nada más; elegir el Redis (y su costo) queda para cuando haga falta.

**Ida y vuelta de las posiciones.** El celular del conductor no usa el socket para mandar: marcas y ubicaciones van al servidor por HTTP en lotes, para que no se pierdan sin señal. El servidor las reenvía al instante por socket a quien corresponde: la familia, dentro de su ventana, y la empresa. El celular de la familia no pide la posición: le llega sola. Solo al abrir la pantalla del viaje la pide una vez, para mostrar dónde está el micro en ese momento.

## Tareas programadas

No son endpoints: las corre el servidor solo.

| Tarea | Cuándo | Qué hace | Ref. |
|---|---|---|---|
| Viaje demorado (`delayedTripsJob`) | Cada minuto | Avisa los viajes que no empezaron X minutos después de su hora. | N-07, RN-52 |
| Cierre de viajes viejos (`closeStaleTripsJob`) | Cada hora | Cierra los viajes que quedaron en curso de días anteriores. | RN-45 |
| Fin de la prueba (`endTrialsJob`) | Cada hora | Pasa a activa la empresa cuya prueba terminó y le crea su primer período de membresía, que vence el primer día (D-42). Sin pasajeros, paga la franja más baja. Queda en el registro de cambios con el autor «Sistema». Desde ahí sigue el pago o la suspensión de cualquier empresa. | P-14, D-42 |
| Cierre mensual (`monthlyCloseJob`) | Cada hora | En el día de vencimiento de cada empresa, en su zona horaria: deja sin pagar el período que terminó y le abre el siguiente con la franja de sus activos. Suspendida o de baja no suma meses (D-57). | P-06, RN-10, RN-14, D-57 |
| Vencimiento y suspensión (`membershipDueJob`) | Cada hora | Recordatorios de membresía (3 días antes, el día y el último día de gracia, desde las 09:00 de la empresa) y suspensión automática a los días de gracia. | P-15, P-16, RN-13, D-57 |
| Recordatorios de cuotas (`feeRemindersJob`) | Cada 15 minutos | Manda los recordatorios a la hora configurada de cada empresa. | C-06 |
| Retención (`dataRetentionJob`) | Cada noche | Borra el histórico de más de 90 días y limpia tablas técnicas. | H-05, RN-70 |
| Limpieza de push (`pushTokenCleanupJob`) | Cada noche | Borra los tokens marcados como inválidos. | N-14 |

## Control: funcionalidades sin endpoint propio

Estas funcionalidades no necesitan un endpoint propio. Se resuelven así:

| Funcionalidad | Cómo se resuelve |
|---|---|
| A-03, A-11 | PermissionService, en todos los endpoints. |
| A-13, A-15, A-16 | Pantallas de la app; usan `/terms/current` e `/invitations/by-token/:token`. |
| E-17, E-18 | Pantallas; usan los mismos endpoints que la web. |
| N-01 a N-08, N-15, N-16, N-18 | NotificationService, disparado por los servicios de viajes, pasajeros y domicilios. |
| N-09, N-14 | NotificationService y PushService. |
| P-04 | TimeZoneService. |
| P-10, P-11 | Entrar a la empresa (P-12) y usar sus endpoints. |
| R-13, R-15 | DayPlanService, usado por `/routes/:id/day` y al iniciar un viaje. |
| V-14, V-15, V-17 | Pantallas de la app; V-15 usa `/trips/:id`. |
| H-05 | Tarea programada de retención. |
| H-06 | PermissionService y TrackingService. |
