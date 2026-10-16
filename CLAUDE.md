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

Rutas: `POST /api/auth/login`, `/renovar`, `/logout`, `/logout-todas`, `/recuperar-contrasena`, `/restablecer-contrasena`; `GET /api/perfil`; `POST /api/invitaciones`, `GET /api/invitaciones/:token`, `POST /api/invitaciones/aceptar`; `GET /api/pasajeros`, `GET /api/viajes`.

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
- **Filtro de padre** (`src/services/visibilidadService.ts`): quien en la empresa activa es solo padre ve únicamente sus pasajeros (`padre_pasajero`) y los viajes en los que van. Empresa, conductor y admin ven toda la empresa.
- **Membresía vigente** = `membresia.activa` y empresa con `estado = activa`. Una empresa suspendida o de baja corta solo esas membresías, al iniciar sesión y en cada request. Si no le queda ninguna y no es admin del sistema, no puede entrar (`403 SIN_EMPRESA_ACTIVA` en el login, `401 SIN_EMPRESA_ACTIVA` con la sesión abierta). `GET /api/perfil` lista solo las membresías vigentes.
- **Invitaciones**: el admin del sistema y el rol empresa invitan cualquier rol; el conductor solo padres. Vencen a los 7 días y se usan una vez; en `invitacion.token` se guarda el sha256. Al aceptar, si el email ya tiene usuario se le suma la membresía (o se reactiva); si no, se crea el usuario con nombre, apellido y contraseña.
- **Recuperación de contraseña**: siempre responde lo mismo, exista o no el email. Token de un solo uso que vence en 1 hora (sha256 en `recuperacion_contrasena`); un pedido nuevo anula los anteriores; máximo 3 pedidos por email cada 15 minutos. Al restablecer se cierran todas las sesiones.
- **Emails** (`src/services/correoService.ts`): Nodemailer por SMTP según `.env`. Sin `SMTP_HOST`, y siempre en tests, no se envían: quedan en el log y en una bandeja en memoria (`correosEnviados()` para los tests).
- **Errores**: `ErrorHttp(status, mensaje, codigo)` para los esperables. Los 5xx responden `{ error: 'Error interno del servidor', requestId }` y el detalle va al log (`src/utils/registro.ts`, una línea JSON). Cada respuesta lleva `x-request-id`.
- **Seguridad HTTP**: helmet; CORS abierto en desarrollo y limitado a `FRONTEND_URL` en producción; `JWT_SECRETO` obligatorio en producción.
- **Validación**: cada ruta valida body y params con Zod (`validar`); los errores son `400 DATOS_INVALIDOS` con el detalle por campo.
- **Tests de acceso** (`tests/bd/`): matriz de permisos por rol y ruta (`permisos.test.ts`, sumar cada ruta nueva ahí), aislamiento entre empresas, empresa suspendida, sesiones, invitaciones y recuperación.

## Estructura

- `src/app.ts` arma la app de Express (sin levantar el servidor, para poder testearla).
- `src/index.ts` levanta HTTP + Socket.IO.
- `src/controllers`, `src/routes`, `src/middleware`, `src/services`, `src/utils`.
- `prisma/`: esquema, migraciones y seed.
- `tests/` con Jest + Supertest; `tests/bd/` necesita MySQL y corre aparte con `npm run test:bd`; `e2e/` para pruebas de punta a punta.
- La configuración se lee y valida con Zod en `src/utils/configuracion.ts`; las variables están documentadas en `.env.example`.
