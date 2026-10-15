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
- `npm run test:bd`: resetea la base de `DATABASE_URL_TEST`, la siembra y verifica el seed. Nunca apuntar `DATABASE_URL_TEST` a una base con datos reales.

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

## Estructura

- `src/app.ts` arma la app de Express (sin levantar el servidor, para poder testearla).
- `src/index.ts` levanta HTTP + Socket.IO.
- `src/controllers`, `src/routes`, `src/middleware`, `src/services`, `src/utils`.
- `prisma/`: esquema, migraciones y seed.
- `tests/` con Jest + Supertest; `tests/bd/` necesita MySQL y corre aparte con `npm run test:bd`; `e2e/` para pruebas de punta a punta.
- La configuración se lee y valida con Zod en `src/utils/configuracion.ts`; las variables están documentadas en `.env.example`.
